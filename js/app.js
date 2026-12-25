// Godchild experience controller for Pamasko ni ninong Ry (hindi yung isa).
// Supports:
//   - Randomly shuffled subset (5 from the 20-question pool) saved per code
//   - Multiple-choice AND typed keyword/phrase matching questions
//   - Follow-up bonus questions that add extra % directly to the Grand Prize slice
//   - Real full multi-turn wheel spin with a win banner before moving to claim

import { ANSWER_SALT, EVENT_CONFIG, QUIZ_QUESTIONS, PRIZE_TIERS } from "../config.js";
import {
  IS_PREVIEW_MODE,
  normalizeCode,
  getCodeRecord,
  claimCodeStart,
  saveQuizAnswer,
  recordSpinResult,
  submitPayoutDetails,
  getGrandPrizeWinners,
  recordGrandPrizeWinner
} from "./store.js";
import { AguinaldoWheel } from "./wheel.js";
import { SoundEngine, Snowfall, launchConfetti } from "./effects.js";

const ACTIVE_CODE_KEY = "aguinaldo_active_code_v2";
const OPTION_LETTERS = ["A", "B", "C", "D"];
const QUESTION_MAP = new Map(QUIZ_QUESTIONS.map((q) => [q.id, q]));

const sound = new SoundEngine();
const snowfall = new Snowfall(document.getElementById("snow-canvas"));
const confettiCanvas = document.getElementById("confetti-canvas");

let currentRecord = null;
let pendingCode = null;
let wheelInstance = null;
let quizLocked = false;
let followupLocked = false;
let activeQuestion = null;
let pendingMainResult = null; // Holds { question, selectedIndex, isCorrect } during follow-up bonus

// ============================================================================
// Pure Helpers (Shuffling & Typed-Keyword Matching)
// ============================================================================

function pickShuffledQuestionIds(pool, count) {
  const arr = pool.map((q) => q.id);
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr.slice(0, Math.min(count, arr.length));
}

function normalizeAnswerText(raw) {
  return String(raw || "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function containsKeyword(normalizedInput, words, keyword) {
  const kw = normalizeAnswerText(keyword);
  if (!kw) return false;
  if (kw.includes(" ")) {
    // Multi-word phrase check with word boundaries
    return ` ${normalizedInput} `.includes(` ${kw} `);
  }
  // Single word exact token check prevents "bit" matching "it" or "try" matching "ry"
  return words.has(kw);
}

// Minimal pure-JS SHA-256 fallback for plain HTTP LAN testing (when crypto.subtle is unavailable).
function sha256Fallback(ascii) {
  function rightRotate(value, amount) {
    return (value >>> amount) | (value << (32 - amount));
  }
  const utf8 = unescape(encodeURIComponent(ascii));
  const mathPow = Math.pow;
  const maxWord = mathPow(2, 32);
  let i;
  let j;
  let result = "";
  const words = [];
  const asciiBitLength = utf8.length * 8;
  const hash = [];
  const k = [];
  let primeCounter = 0;
  const isComposite = {};
  for (let candidate = 2; primeCounter < 64; candidate += 1) {
    if (!isComposite[candidate]) {
      for (i = 0; i < 313; i += candidate) {
        isComposite[i] = candidate;
      }
      hash[primeCounter] = (mathPow(candidate, 0.5) * maxWord) | 0;
      k[primeCounter] = (mathPow(candidate, 1 / 3) * maxWord) | 0;
      primeCounter += 1;
    }
  }
  let msg = utf8 + "\x80";
  while ((msg.length % 64) - 56) msg += "\x00";
  for (i = 0; i < msg.length; i += 1) {
    j = msg.charCodeAt(i);
    if (j >> 8) return "";
    words[i >> 2] |= j << (((3 - i) % 4) * 8);
  }
  words[words.length] = (asciiBitLength / maxWord) | 0;
  words[words.length] = asciiBitLength;
  for (j = 0; j < words.length;) {
    const w = words.slice(j, (j += 16));
    const oldHash = hash.slice(0);
    for (i = 0; i < 64; i += 1) {
      const w15 = w[i - 15];
      const w2 = w[i - 2];
      const a = hash[0];
      const e = hash[4];
      const temp1 =
        hash[7] +
        (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25)) +
        ((e & hash[5]) ^ (~e & hash[6])) +
        k[i] +
        (w[i] =
          i < 16
            ? w[i]
            : (w[i - 16] +
                (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3)) +
                w[i - 7] +
                (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))) |
              0);
      const temp2 =
        (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22)) +
        ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));
      hash.unshift((temp1 + temp2) | 0);
      hash[4] = (hash[4] + temp1) | 0;
      hash.length = 8;
    }
    for (i = 0; i < 8; i += 1) {
      hash[i] = (hash[i] + oldHash[i]) | 0;
    }
  }
  for (i = 0; i < 8; i += 1) {
    for (j = 3; j + 1; j -= 1) {
      const b = (hash[i] >> (j * 8)) & 255;
      result += (b < 16 ? "0" : "") + b.toString(16);
    }
  }
  return result;
}

async function sha256Hex(text) {
  if (window.crypto && window.crypto.subtle) {
    const data = new TextEncoder().encode(text);
    const buf = await window.crypto.subtle.digest("SHA-256", data);
    return Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  return sha256Fallback(text);
}

function buildNgrams(normalizedInput, maxLen = 3) {
  const tokens = normalizedInput.split(" ").filter(Boolean);
  const grams = new Set();
  for (let i = 0; i < tokens.length; i += 1) {
    for (let len = 1; len <= maxLen && i + len <= tokens.length; len += 1) {
      grams.add(tokens.slice(i, i + len).join(" "));
    }
  }
  return grams;
}

async function verifyChoiceAnswer(hashKey, selectedIndex, question) {
  if (question.answerHash) {
    const digest = await sha256Hex(`${ANSWER_SALT}:${hashKey}:choice:${selectedIndex}`);
    return digest === question.answerHash;
  }
  return selectedIndex === question.correctIndex;
}

export async function matchTypedAnswer(hashKey, userInput, question) {
  const norm = normalizeAnswerText(userInput);
  if (!norm) return false;

  if (Array.isArray(question.acceptedHashes)) {
    const grams = buildNgrams(norm, 3);
    const hashedGrams = new Set(
      await Promise.all(
        Array.from(grams).map((g) => sha256Hex(`${ANSWER_SALT}:${hashKey}:text:${g}`))
      )
    );
    return question.acceptedHashes.some((entry) => {
      if (Array.isArray(entry)) {
        return entry.length > 0 && entry.every((h) => hashedGrams.has(h));
      }
      return hashedGrams.has(entry);
    });
  }

  // Fallback for legacy unhashed question format
  if (!Array.isArray(question.acceptedKeywords)) return false;
  const words = new Set(norm.split(" "));
  return question.acceptedKeywords.some((entry) => {
    if (Array.isArray(entry)) {
      return entry.length > 0 && entry.every((part) => containsKeyword(norm, words, part));
    }
    return containsKeyword(norm, words, entry);
  });
}

function getRunQuestions(record) {
  if (record && Array.isArray(record.questionIds) && record.questionIds.length > 0) {
    const mapped = record.questionIds.map((id) => QUESTION_MAP.get(id)).filter(Boolean);
    if (mapped.length > 0) return mapped;
  }
  const perRun = Number(EVENT_CONFIG.questionsPerRun) || 5;
  return QUIZ_QUESTIONS.slice(0, perRun);
}

// ============================================================================
// DOM References
// ============================================================================

const els = {
  brandTitle: document.getElementById("brand-title"),
  brandYear: document.getElementById("brand-year"),
  senderKicker: document.getElementById("sender-kicker"),
  headingEntry: document.getElementById("heading-entry"),
  entrySubtitle: document.getElementById("entry-subtitle"),
  footerCopy: document.getElementById("footer-copy"),
  previewBanner: document.getElementById("preview-banner"),
  appLoading: document.getElementById("app-loading"),

  btnToggleSnow: document.getElementById("btn-toggle-snow"),
  snowLabel: document.getElementById("snow-label"),
  btnToggleSound: document.getElementById("btn-toggle-sound"),
  soundLabel: document.getElementById("sound-label"),
  iconSoundOn: document.getElementById("icon-sound-on"),
  iconSoundOff: document.getElementById("icon-sound-off"),

  views: {
    entry: document.getElementById("view-entry"),
    quiz: document.getElementById("view-quiz"),
    wheel: document.getElementById("view-wheel"),
    receipt: document.getElementById("view-receipt")
  },

  // Step 1
  formCode: document.getElementById("form-code"),
  inputCode: document.getElementById("input-code"),
  codeError: document.getElementById("code-error"),
  btnCheckCode: document.getElementById("btn-check-code"),
  namePanel: document.getElementById("name-panel"),
  validatedCodeLabel: document.getElementById("validated-code-label"),
  formName: document.getElementById("form-name"),
  inputName: document.getElementById("input-name"),
  nameError: document.getElementById("name-error"),
  btnStartQuiz: document.getElementById("btn-start-quiz"),
  btnChangeCode: document.getElementById("btn-change-code"),

  // Step 2
  quizProgressLabel: document.getElementById("quiz-progress-label"),
  quizScoreLive: document.getElementById("quiz-score-live"),
  quizProgressBar: document.getElementById("quiz-progress-bar"),
  quizProgressFill: document.getElementById("quiz-progress-fill"),
  quizQuestionText: document.getElementById("quiz-question-text"),
  quizOptions: document.getElementById("quiz-options"),
  quizTextForm: document.getElementById("quiz-text-form"),
  quizTextInput: document.getElementById("quiz-text-input"),
  btnQuizTextSubmit: document.getElementById("btn-quiz-text-submit"),
  quizFeedback: document.getElementById("quiz-feedback"),
  quizError: document.getElementById("quiz-error"),

  // Follow-up bonus
  followupPanel: document.getElementById("followup-panel"),
  followupKicker: document.getElementById("followup-kicker"),
  followupQuestionText: document.getElementById("followup-question-text"),
  followupOptions: document.getElementById("followup-options"),
  followupTextForm: document.getElementById("followup-text-form"),
  followupTextInput: document.getElementById("followup-text-input"),
  btnFollowupTextSubmit: document.getElementById("btn-followup-text-submit"),
  btnFollowupSkip: document.getElementById("btn-followup-skip"),
  followupFeedback: document.getElementById("followup-feedback"),

  quizNextWrap: document.getElementById("quiz-next-wrap"),
  btnQuizNext: document.getElementById("btn-quiz-next"),

  // Step 3
  wheelGreeting: document.getElementById("wheel-greeting"),
  wheelScorePct: document.getElementById("wheel-score-pct"),
  wheelScoreDetail: document.getElementById("wheel-score-detail"),
  grandChanceLabel: document.getElementById("grand-chance-label"),
  grandChanceValue: document.getElementById("grand-chance-value"),
  wheelBonusNote: document.getElementById("wheel-bonus-note"),
  grandWinnerNote: document.getElementById("grand-winner-note"),
  wheelCanvas: document.getElementById("wheel-canvas"),
  chanceLegend: document.getElementById("chance-legend"),
  grandWinnersBox: document.getElementById("grand-winners-box"),
  grandWinnersHeading: document.getElementById("grand-winners-heading"),
  grandWinnersList: document.getElementById("grand-winners-list"),
  wheelError: document.getElementById("wheel-error"),
  btnSpin: document.getElementById("btn-spin"),
  btnOpenWinDialog: document.getElementById("btn-open-win-dialog"),

  // Direct Win Dialog
  winDialog: document.getElementById("win-dialog"),
  btnCloseDialog: document.getElementById("btn-close-dialog"),
  claimPrizeAmount: document.getElementById("claim-prize-amount"),
  claimPrizeNote: document.getElementById("claim-prize-note"),
  formClaim: document.getElementById("form-claim"),
  inputWalletNumber: document.getElementById("input-wallet-number"),
  inputWalletName: document.getElementById("input-wallet-name"),
  inputThankNote: document.getElementById("input-thank-note"),
  claimError: document.getElementById("claim-error"),
  btnSubmitClaim: document.getElementById("btn-submit-claim"),

  // Step 5
  receiptName: document.getElementById("receipt-name"),
  receiptCode: document.getElementById("receipt-code"),
  receiptScore: document.getElementById("receipt-score"),
  receiptPrize: document.getElementById("receipt-prize"),
  receiptWallet: document.getElementById("receipt-wallet"),
  receiptAccountName: document.getElementById("receipt-account-name"),
  receiptStatusTag: document.getElementById("receipt-status-tag"),
  receiptNoteBox: document.getElementById("receipt-note-box"),
  receiptNoteText: document.getElementById("receipt-note-text"),
  btnUseAnother: document.getElementById("btn-use-another")
};

function showError(el, message) {
  if (!el) return;
  if (!message) {
    el.textContent = "";
    el.hidden = true;
  } else {
    el.textContent = message;
    el.hidden = false;
  }
}

function formatErr(err) {
  if (!err) return "unknown";
  return err.code || err.message || String(err);
}

function showView(name) {
  els.appLoading.hidden = true;
  Object.entries(els.views).forEach(([key, section]) => {
    section.classList.toggle("is-active", key === name);
  });
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function applyConfigCopy() {
  const title = EVENT_CONFIG.pageTitle || "Pamasko ni ninong Ry (hindi yung isa)";
  document.title = title;
  els.brandTitle.textContent = "Pamasko ni ninong Ry";
  els.brandYear.textContent = `Pasko ${EVENT_CONFIG.year || 2026}`;
  els.headingEntry.textContent = title;
  els.senderKicker.textContent = "Merry Christmas, Inaanak!";
  if (EVENT_CONFIG.subtitle) {
    els.entrySubtitle.textContent = EVENT_CONFIG.subtitle;
  }
  els.footerCopy.textContent = `Merry Christmas ${EVENT_CONFIG.year || 2026} mula kay ${EVENT_CONFIG.senderTitle || "Ninong Ry (hindi yung isa)"}`;
  els.previewBanner.hidden = !IS_PREVIEW_MODE;
}

function updateSnowButton() {
  const paused = snowfall.paused;
  els.btnToggleSnow.setAttribute("aria-pressed", paused ? "true" : "false");
  els.btnToggleSnow.setAttribute("aria-label", paused ? "Resume falling snow" : "Pause falling snow");
  els.snowLabel.textContent = paused ? "Snow: Off" : "Snow: On";
}

function updateSoundButton() {
  const muted = sound.muted;
  els.btnToggleSound.setAttribute("aria-pressed", muted ? "true" : "false");
  els.btnToggleSound.setAttribute("aria-label", muted ? "Unmute sound effects" : "Mute sound effects");
  els.soundLabel.textContent = muted ? "Sound: Off" : "Sound: On";
  els.iconSoundOn.hidden = muted;
  els.iconSoundOff.hidden = !muted;
}

function formatWeight(num) {
  return Number.isInteger(num) ? `${num}%` : `${num.toFixed(1)}%`;
}

// ============================================================================
// Route record state to the exact screen
// ============================================================================

function routeFromRecord(record) {
  currentRecord = record;
  sessionStorage.setItem(ACTIVE_CODE_KEY, record.code);

  if (record.status === "claimed") {
    renderReceipt(record);
    showView("receipt");
    return;
  }
  if (record.status === "spun") {
    showView("wheel");
    renderWheel(record, { alreadySpun: true }).then(() => {
      openWinDialog(record);
    });
    return;
  }
  if (record.status === "quiz_done") {
    showView("wheel");
    renderWheel(record, { alreadySpun: false });
    return;
  }
  if (record.status === "in_progress") {
    const runQuestions = getRunQuestions(record);
    if (record.currentQuestionIndex >= runQuestions.length) {
      renderWheel({
        ...record,
        scorePercent: Math.round((record.scoreCount / Math.max(1, runQuestions.length)) * 100)
      });
      showView("wheel");
      return;
    }
    renderQuiz(record);
    showView("quiz");
    return;
  }

  pendingCode = record.code;
  els.validatedCodeLabel.textContent = record.code;
  els.namePanel.hidden = false;
  showView("entry");
}

// ============================================================================
// Step 1: Code & Name Entry
// ============================================================================

async function handleCheckCode(event) {
  event.preventDefault();
  showError(els.codeError, "");
  showError(els.nameError, "");

  const code = normalizeCode(els.inputCode.value);
  if (!code) {
    showError(els.codeError, "Type your secret code first!");
    els.inputCode.focus();
    return;
  }

  els.btnCheckCode.disabled = true;
  els.btnCheckCode.textContent = "Checking...";

  try {
    const record = await getCodeRecord(code);
    if (!record) {
      showError(
        els.codeError,
        "Oops, di mahanap yung code na yan. Double-check or chat Ninong Ry!"
      );
      els.namePanel.hidden = true;
      pendingCode = null;
      return;
    }

    if (record.status === "unused") {
      pendingCode = record.code;
      els.inputCode.value = record.code;
      els.inputCode.disabled = true;
      els.btnCheckCode.hidden = true;
      els.validatedCodeLabel.textContent = record.code;
      els.namePanel.hidden = false;
      els.inputName.focus();
      return;
    }

    routeFromRecord(record);
  } catch (err) {
    console.error("Error checking code:", err);
    showError(els.codeError, "Connection hiccup. Try again in a bit!");
  } finally {
    els.btnCheckCode.disabled = false;
    els.btnCheckCode.textContent = "Check Code";
  }
}

function resetEntryForm() {
  pendingCode = null;
  currentRecord = null;
  sessionStorage.removeItem(ACTIVE_CODE_KEY);
  els.inputCode.disabled = false;
  els.inputCode.value = "";
  els.inputName.value = "";
  els.quizTextInput.value = "";
  els.followupTextInput.value = "";
  els.inputWalletNumber.value = "";
  els.inputWalletName.value = "";
  els.inputThankNote.value = "";
  els.btnCheckCode.hidden = false;
  els.namePanel.hidden = true;
  showError(els.codeError, "");
  showError(els.nameError, "");
  showView("entry");
  els.inputCode.focus();
}

async function handleStartQuiz(event) {
  event.preventDefault();
  showError(els.nameError, "");

  const name = els.inputName.value.trim();
  if (!name) {
    showError(els.nameError, "Lagay mo muna name or nickname mo!");
    els.inputName.focus();
    return;
  }

  els.btnStartQuiz.disabled = true;
  els.btnStartQuiz.textContent = "Starting...";

  try {
    // Check record first to align picked question count with totalQuestions in Firestore
    const existing = await getCodeRecord(pendingCode);
    const count = existing?.totalQuestions || Number(EVENT_CONFIG.questionsPerRun) || 5;
    const shuffledIds = pickShuffledQuestionIds(QUIZ_QUESTIONS, count);
    const updated = await claimCodeStart(pendingCode, name, shuffledIds);
    sound.ensureContext();
    routeFromRecord(updated);
  } catch (err) {
    console.error("Error claiming code:", err);
    showError(els.nameError, err.message || "Couldn't start yet. Try again!");
  } finally {
    els.btnStartQuiz.disabled = false;
    els.btnStartQuiz.textContent = "Let's Go!";
  }
}

// ============================================================================
// Step 2: Quiz (Choice, Typed Keyword, & Follow-Up Bonus)
// ============================================================================

function renderChoiceButtons(container, options, onSelect) {
  container.innerHTML = "";
  options.forEach((optText, optIndex) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "option-btn";

    const badge = document.createElement("span");
    badge.className = "option-letter";
    badge.textContent = OPTION_LETTERS[optIndex] || String(optIndex + 1);
    badge.setAttribute("aria-hidden", "true");

    const label = document.createElement("span");
    label.textContent = optText;

    btn.append(badge, label);
    btn.addEventListener("click", () => onSelect(optIndex, btn));
    container.appendChild(btn);
  });
}

function renderQuiz(record) {
  quizLocked = false;
  followupLocked = false;
  pendingMainResult = null;

  const runQuestions = getRunQuestions(record);
  const total = runQuestions.length;
  const idx = Math.min(record.currentQuestionIndex || 0, total - 1);
  activeQuestion = runQuestions[idx];

  const bonusSoFar = record.bonusWeight || 0;
  els.quizProgressLabel.textContent = `Question ${idx + 1} of ${total}`;
  els.quizScoreLive.textContent =
    bonusSoFar > 0
      ? `Score: ${record.scoreCount || 0} (+${bonusSoFar}% bonus)`
      : `Score: ${record.scoreCount || 0}`;
  els.quizProgressBar.setAttribute("aria-valuemax", String(total));
  els.quizProgressBar.setAttribute("aria-valuenow", String(idx + 1));
  els.quizProgressFill.style.width = `${Math.round(((idx + 1) / total) * 100)}%`;

  els.quizQuestionText.textContent = activeQuestion.question;
  els.quizTextInput.value = "";
  els.quizTextInput.disabled = false;
  els.btnQuizTextSubmit.disabled = false;
  els.followupTextInput.value = "";
  els.followupTextInput.disabled = false;
  els.btnFollowupTextSubmit.disabled = false;
  els.quizFeedback.hidden = true;
  els.quizFeedback.className = "notice quiz-feedback";
  els.followupPanel.hidden = true;
  els.followupFeedback.hidden = true;
  els.quizNextWrap.hidden = true;
  showError(els.quizError, "");

  if (activeQuestion.type === "text") {
    els.quizOptions.hidden = true;
    els.quizOptions.innerHTML = "";
    els.quizTextForm.hidden = false;
    els.quizTextInput.value = "";
    els.quizTextInput.placeholder = activeQuestion.placeholder || "Type your answer...";
    els.quizTextInput.disabled = false;
    els.btnQuizTextSubmit.disabled = false;
    setTimeout(() => els.quizTextInput.focus(), 60);
  } else {
    els.quizTextForm.hidden = true;
    els.quizOptions.hidden = false;
    renderChoiceButtons(els.quizOptions, activeQuestion.options, (optIndex, btn) => {
      handleMainChoiceAnswer(activeQuestion, optIndex, btn);
    });
  }
}

async function handleMainChoiceAnswer(question, selectedIndex, clickedBtn) {
  if (quizLocked || !currentRecord) return;
  quizLocked = true;
  showError(els.quizError, "");

  const allButtons = Array.from(els.quizOptions.querySelectorAll(".option-btn"));
  allButtons.forEach((btn) => {
    btn.disabled = true;
  });

  const isCorrect = await verifyChoiceAnswer(question.id, selectedIndex, question);
  clickedBtn.classList.add(isCorrect ? "is-correct" : "is-wrong");

  afterMainAnswered({ question, selectedIndex, isCorrect });
}

async function handleMainTextAnswer(event) {
  event.preventDefault();
  if (quizLocked || !currentRecord || !activeQuestion || activeQuestion.type !== "text") return;
  showError(els.quizError, "");

  const val = els.quizTextInput.value.trim();
  if (!val) {
    showError(els.quizError, "Type muna your guess!");
    els.quizTextInput.focus();
    return;
  }

  quizLocked = true;
  els.quizTextInput.disabled = true;
  els.btnQuizTextSubmit.disabled = true;

  const isCorrect = await matchTypedAnswer(activeQuestion.id, val, activeQuestion);
  afterMainAnswered({ question: activeQuestion, selectedIndex: 0, isCorrect });
}

function afterMainAnswered(result) {
  const { question, isCorrect } = result;
  els.quizFeedback.hidden = false;

  if (isCorrect) {
    sound.playCorrect();
    els.quizFeedback.className = "notice notice-success quiz-feedback";
    els.quizFeedback.textContent = question.followUp
      ? "Nice, tama! May Bonus Question ka below!"
      : "Nice, tama! Lumalaki chance mo sa ₱1,000!";
  } else {
    sound.playWrong();
    els.quizFeedback.className = "notice notice-error quiz-feedback";
    const isLast = (currentRecord?.answers?.length || 0) + 1 >= getRunQuestions(currentRecord).length;
    els.quizFeedback.textContent = isLast
      ? "Awts, mali! Okay lang, spin na tayo!"
      : "Awts, mali! Bawi sa next question!";
  }

  if (isCorrect && question.followUp) {
    pendingMainResult = result;
    showFollowUp(question.followUp);
  } else {
    persistQuizStep(result, 0);
  }
}

function showFollowUp(followUp) {
  followupLocked = false;
  const bonusPts = Number(followUp.bonusWeight) || 3;
  els.followupKicker.textContent = `Bonus Question! (+${bonusPts}% chance sa ₱1,000)`;
  els.followupQuestionText.textContent = followUp.question;
  els.followupFeedback.hidden = true;
  els.btnFollowupSkip.hidden = false;
  els.btnFollowupSkip.disabled = false;
  els.followupPanel.hidden = false;

  if (followUp.type === "text") {
    els.followupOptions.hidden = true;
    els.followupOptions.innerHTML = "";
    els.followupTextForm.hidden = false;
    els.followupTextInput.value = "";
    els.followupTextInput.placeholder = followUp.placeholder || "Type bonus answer...";
    els.followupTextInput.disabled = false;
    els.btnFollowupTextSubmit.disabled = false;
    setTimeout(() => els.followupTextInput.focus(), 60);
  } else {
    els.followupTextForm.hidden = true;
    els.followupOptions.hidden = false;
    renderChoiceButtons(els.followupOptions, followUp.options, (optIndex, btn) => {
      handleFollowUpChoice(followUp, optIndex, btn);
    });
  }
}

async function handleFollowUpChoice(followUp, selectedIndex, clickedBtn) {
  if (followupLocked || !pendingMainResult || !activeQuestion) return;
  followupLocked = true;

  const allButtons = Array.from(els.followupOptions.querySelectorAll(".option-btn"));
  allButtons.forEach((btn) => {
    btn.disabled = true;
  });

  const hashKey = `${activeQuestion.id}:followup`;
  const isCorrect = await verifyChoiceAnswer(hashKey, selectedIndex, followUp);
  clickedBtn.classList.add(isCorrect ? "is-correct" : "is-wrong");

  finishFollowUp(followUp, isCorrect);
}

async function handleFollowUpText(event) {
  event.preventDefault();
  if (followupLocked || !pendingMainResult || !activeQuestion?.followUp) return;

  const followUp = activeQuestion.followUp;
  const val = els.followupTextInput.value.trim();
  if (!val) {
    showError(els.quizError, "Type your bonus guess!");
    els.followupTextInput.focus();
    return;
  }

  showError(els.quizError, "");
  followupLocked = true;
  els.followupTextInput.disabled = true;
  els.btnFollowupTextSubmit.disabled = true;

  const hashKey = `${activeQuestion.id}:followup`;
  const isCorrect = await matchTypedAnswer(hashKey, val, followUp);
  finishFollowUp(followUp, isCorrect);
}

function finishFollowUp(followUp, isCorrect) {
  const bonusPts = isCorrect ? Number(followUp.bonusWeight) || 3 : 0;
  els.btnFollowupSkip.hidden = true;
  els.followupFeedback.hidden = false;

  if (isCorrect) {
    sound.playCorrect();
    els.followupFeedback.className = "notice notice-success quiz-feedback";
    els.followupFeedback.textContent = `Whoa! +${bonusPts}% bonus chance sa ₱1,000!`;
  } else {
    sound.playWrong();
    els.followupFeedback.className = "notice notice-info quiz-feedback";
    els.followupFeedback.textContent = "Close! Safe pa rin yung main score mo.";
  }

  const savedResult = pendingMainResult;
  pendingMainResult = null;
  persistQuizStep(savedResult, bonusPts);
}

function handleFollowUpSkip() {
  if (followupLocked || !pendingMainResult) return;
  followupLocked = true;
  showError(els.quizError, "");

  Array.from(els.followupOptions.querySelectorAll(".option-btn")).forEach((btn) => {
    btn.disabled = true;
  });
  els.followupTextInput.disabled = true;
  els.btnFollowupTextSubmit.disabled = true;
  els.btnFollowupSkip.hidden = true;

  els.followupFeedback.hidden = false;
  els.followupFeedback.className = "notice notice-info quiz-feedback";
  els.followupFeedback.textContent = "Skipped bonus! Safe pa rin yung main score mo.";

  const savedResult = pendingMainResult;
  pendingMainResult = null;
  persistQuizStep(savedResult, 0);
}

async function persistQuizStep(result, bonusDelta) {
  const { question, selectedIndex, isCorrect } = result;
  const runQuestions = getRunQuestions(currentRecord);
  const total = runQuestions.length;

  const nextAnswers = [
    ...(currentRecord.answers || []),
    { questionId: question.id, selectedIndex, isCorrect }
  ];
  const nextIndex = nextAnswers.length;
  const isComplete = nextIndex >= total;
  const nextScoreCount = nextAnswers.filter((a) => a.isCorrect).length;
  const scorePercent = isComplete ? Math.round((nextScoreCount / total) * 100) : null;
  const maxBonus = Number(EVENT_CONFIG.maxBonusWeight) || 15;
  const nextBonus = Math.min(maxBonus, (currentRecord.bonusWeight || 0) + bonusDelta);

  try {
    const updated = await saveQuizAnswer(currentRecord.code, {
      answers: nextAnswers,
      nextIndex,
      isComplete,
      scoreCount: nextScoreCount,
      scorePercent,
      bonusWeight: nextBonus
    });
    currentRecord = updated;
    els.quizScoreLive.textContent =
      updated.bonusWeight > 0
        ? `Score: ${updated.scoreCount} (+${updated.bonusWeight}% bonus)`
        : `Score: ${updated.scoreCount}`;
    els.btnQuizNext.textContent = isComplete ? "Go to the Wheel!" : "Next Question";
    els.quizNextWrap.hidden = false;
    els.btnQuizNext.focus();
  } catch (err) {
    console.error("Error saving quiz answer:", err);
    const diag = `${formatErr(err)} | q=${nextIndex}/${total}, sc=${nextScoreCount}, bw=${nextBonus}, pct=${scorePercent}, st=${currentRecord?.status}`;
    showError(els.quizError, `Couldn't save your answer (${diag}). Refresh and try again!`);
  }
}

function handleQuizNext() {
  if (!currentRecord) return;
  routeFromRecord(currentRecord);
}

// ============================================================================
// Step 3: Dynamic Aguinaldo Wheel
// ============================================================================

function renderGrandWinnersList(winners) {
  const list = Array.isArray(winners) ? winners : [];
  if (!els.grandWinnersBox || !els.grandWinnersList || !els.grandWinnersHeading) return;
  if (list.length === 0) {
    els.grandWinnersBox.hidden = true;
    els.grandWinnersList.innerHTML = "";
    return;
  }
  els.grandWinnersHeading.textContent = `₱1,000 Winners (${list.length})`;
  els.grandWinnersList.innerHTML = "";
  list.forEach((winnerName) => {
    const li = document.createElement("li");
    li.className = "grand-winner-chip";
    li.textContent = `★ ${winnerName}`;
    els.grandWinnersList.appendChild(li);
  });
  els.grandWinnersBox.hidden = false;
}

async function renderWheel(record, { alreadySpun = false } = {}) {
  const runQuestions = getRunQuestions(record);
  const total = record.totalQuestions || runQuestions.length;
  const scorePct =
    typeof record.scorePercent === "number"
      ? record.scorePercent
      : Math.round(((record.scoreCount || 0) / Math.max(1, total)) * 100);
  const bonusWeight = Number(record.bonusWeight) || 0;

  let grandWinners = [];
  try {
    const meta = await getGrandPrizeWinners();
    grandWinners = meta.winners || [];
  } catch (err) {
    console.warn("Could not load grand prize winners:", err);
  }

  const name = record.godchildName || "inaanak";
  els.wheelGreeting.textContent = `Ready ka na ba, ${name}?`;
  els.wheelScorePct.textContent = `${scorePct}%`;
  els.wheelScoreDetail.textContent = `${record.scoreCount || 0} / ${total} correct`;

  if (!wheelInstance) {
    wheelInstance = new AguinaldoWheel(els.wheelCanvas, PRIZE_TIERS, {
      claimedFactor: EVENT_CONFIG.grandPrizeClaimedFactor ?? 0.35,
      minAfterClaim: EVENT_CONFIG.grandPrizeMinAfterClaim ?? 0.5
    });
  } else {
    wheelInstance.resize();
  }
  const slices = wheelInstance.setScore(scorePct, bonusWeight, grandWinners);

  const grand = slices.find((s) => s.isGrandPrize);
  if (grand) {
    els.grandChanceLabel.textContent = `Chance sa ${grand.label}`;
    els.grandChanceValue.textContent = formatWeight(grand.weight);
  } else {
    els.grandChanceLabel.textContent = "Top prize";
    els.grandChanceValue.textContent = slices[slices.length - 1]?.label || "";
  }

  if (bonusWeight > 0) {
    els.wheelBonusNote.textContent = `Includes +${bonusWeight}% bonus!`;
    els.wheelBonusNote.hidden = false;
  } else {
    els.wheelBonusNote.hidden = true;
  }

  if (grandWinners.length > 0) {
    const label =
      grandWinners.length === 1
        ? `Already won by ${grandWinners[0]}`
        : `Won by ${grandWinners[0]} +${grandWinners.length - 1} more`;
    els.grandWinnerNote.textContent = `${label} (chance lowered)`;
    els.grandWinnerNote.hidden = false;
  } else {
    els.grandWinnerNote.hidden = true;
  }
  renderGrandWinnersList(grandWinners);

  els.chanceLegend.innerHTML = "";
  slices.forEach((slice) => {
    const item = document.createElement("div");
    item.className = slice.isGrandPrize ? "chance-item is-grand" : "chance-item";

    const left = document.createElement("span");
    left.className = "chance-left";
    const swatch = document.createElement("span");
    swatch.className = "chance-swatch";
    swatch.style.backgroundColor = slice.color;
    swatch.setAttribute("aria-hidden", "true");
    const label = document.createElement("span");
    label.textContent = slice.label;
    left.append(swatch, label);

    const pct = document.createElement("span");
    pct.className = "chance-pct";
    pct.textContent = formatWeight(slice.weight);

    item.append(left, pct);
    els.chanceLegend.appendChild(item);
  });

  showError(els.wheelError, "");
  if (alreadySpun) {
    els.btnSpin.hidden = true;
    els.btnOpenWinDialog.hidden = false;
  } else {
    els.btnSpin.hidden = false;
    els.btnSpin.disabled = false;
    els.btnSpin.textContent = "Spin the Wheel!";
    els.btnOpenWinDialog.hidden = true;
  }
}

function handleSpin() {
  if (!wheelInstance || wheelInstance.isSpinning || !currentRecord) return;
  showError(els.wheelError, "");
  sound.ensureContext();

  els.btnSpin.disabled = true;
  els.btnSpin.textContent = "Spinning...";

  wheelInstance.spin({
    onTick: () => sound.playTick(),
    onComplete: async (winningSlice) => {
      try {
        const updated = await recordSpinResult(
          currentRecord.code,
          winningSlice.amount,
          winningSlice.label
        );
        if (winningSlice.isGrandPrize) {
          try {
            const meta = await recordGrandPrizeWinner(
              currentRecord.godchildName || "Inaanak"
            );
            wheelInstance.setScore(
              updated.scorePercent ?? 0,
              updated.bonusWeight || 0,
              meta.winners || []
            );
            renderGrandWinnersList(meta.winners || []);
          } catch (metaErr) {
            console.warn("Could not record grand prize winner:", metaErr);
          }
        }
        sound.playWin(Boolean(winningSlice.isGrandPrize));
        launchConfetti(confettiCanvas);
        currentRecord = updated;

        els.btnSpin.hidden = true;
        els.btnOpenWinDialog.hidden = false;

        // Short pause so they see where the wheel stopped, then open the prize dialog directly
        setTimeout(() => {
          openWinDialog(updated);
        }, 900);
      } catch (err) {
        console.error("Error recording spin result:", err);
        showError(
          els.wheelError,
          `Couldn't save your spin result (${formatErr(err)}). Please refresh.`
        );
        els.btnSpin.disabled = false;
        els.btnSpin.textContent = "Try Again";
      }
    }
  });
}

// ============================================================================
// Step 4: Direct Win & Claim Dialog
// ============================================================================

function openWinDialog(record) {
  els.claimPrizeAmount.textContent = record.prizeLabel || `₱${record.prizeAmount}`;
  els.claimPrizeNote.textContent = `Drop your GCash or Maya details para ma-send ni ${EVENT_CONFIG.senderTitle || "Ninong Ry"} agad.`;
  if (!els.inputWalletName.value && record.godchildName) {
    els.inputWalletName.value = record.godchildName;
  }
  showError(els.claimError, "");
  els.btnSubmitClaim.disabled = false;
  els.btnSubmitClaim.textContent = "Send Details";

  if (els.winDialog && typeof els.winDialog.showModal === "function") {
    if (!els.winDialog.open) {
      els.winDialog.showModal();
    }
    els.inputWalletNumber.focus();
  }
}

async function handleClaimSubmit(event) {
  event.preventDefault();
  if (!currentRecord) return;
  showError(els.claimError, "");

  const walletTypeInput = els.formClaim.querySelector('input[name="walletType"]:checked');
  const walletType = walletTypeInput ? walletTypeInput.value : "GCash";
  const walletNumber = els.inputWalletNumber.value.replace(/[\s-]/g, "").trim();
  const walletAccountName = els.inputWalletName.value.trim();
  const thankYouNote = els.inputThankNote.value.trim();

  if (!/^09\d{9}$/.test(walletNumber)) {
    showError(
      els.claimError,
      "Check your mobile number: 11 digits starting with 09 (e.g. 09171234567)."
    );
    els.inputWalletNumber.focus();
    return;
  }

  if (!walletAccountName) {
    showError(els.claimError, "Lagay mo yung account name ng e-wallet.");
    els.inputWalletName.focus();
    return;
  }

  els.btnSubmitClaim.disabled = true;
  els.btnSubmitClaim.textContent = "Saving...";

  try {
    const updated = await submitPayoutDetails(currentRecord.code, {
      walletType,
      walletNumber,
      walletAccountName,
      thankYouNote
    });
    if (els.winDialog && els.winDialog.open) {
      els.winDialog.close();
    }
    routeFromRecord(updated);
  } catch (err) {
    console.error("Error submitting payout details:", err);
    showError(els.claimError, `Couldn't save your details (${formatErr(err)}). Try again!`);
    els.btnSubmitClaim.disabled = false;
    els.btnSubmitClaim.textContent = "Send Details";
  }
}

// ============================================================================
// Step 5: Receipt
// ============================================================================

function renderReceipt(record) {
  const runQuestions = getRunQuestions(record);
  const total = record.totalQuestions || runQuestions.length;
  const bonusTxt = record.bonusWeight > 0 ? ` (+${record.bonusWeight}% bonus)` : "";
  els.receiptName.textContent = record.godchildName || "Inaanak";
  els.receiptCode.textContent = record.code;
  els.receiptScore.textContent = `${record.scorePercent ?? 0}% (${record.scoreCount || 0}/${total})${bonusTxt}`;
  els.receiptPrize.textContent = record.prizeLabel || `₱${record.prizeAmount}`;
  els.receiptWallet.textContent = `${record.walletType || "GCash"}: ${record.walletNumber || ""}`;
  els.receiptAccountName.textContent = record.walletAccountName || "";

  if (record.paid) {
    els.receiptStatusTag.textContent = "Sent na!";
    els.receiptStatusTag.className = "status-tag status-paid";
  } else {
    els.receiptStatusTag.textContent = "Waiting for transfer";
    els.receiptStatusTag.className = "status-tag status-claimed";
  }

  if (record.thankYouNote) {
    els.receiptNoteText.textContent = record.thankYouNote;
    els.receiptNoteBox.hidden = false;
  } else {
    els.receiptNoteBox.hidden = true;
  }
}

// ============================================================================
// Initialization
// ============================================================================

async function boot() {
  applyConfigCopy();
  updateSnowButton();
  updateSoundButton();

  els.btnToggleSnow.addEventListener("click", () => {
    snowfall.toggle();
    updateSnowButton();
  });

  els.btnToggleSound.addEventListener("click", () => {
    sound.toggleMute();
    updateSoundButton();
  });

  els.formCode.addEventListener("submit", handleCheckCode);
  els.formName.addEventListener("submit", handleStartQuiz);
  els.btnChangeCode.addEventListener("click", resetEntryForm);
  els.quizTextForm.addEventListener("submit", handleMainTextAnswer);
  els.followupTextForm.addEventListener("submit", handleFollowUpText);
  els.btnFollowupSkip.addEventListener("click", handleFollowUpSkip);
  els.btnQuizNext.addEventListener("click", handleQuizNext);
  els.btnSpin.addEventListener("click", handleSpin);
  els.btnOpenWinDialog.addEventListener("click", () => {
    if (currentRecord) openWinDialog(currentRecord);
  });
  els.btnCloseDialog.addEventListener("click", () => {
    if (els.winDialog && els.winDialog.open) {
      els.winDialog.close();
    }
  });
  els.formClaim.addEventListener("submit", handleClaimSubmit);
  els.btnUseAnother.addEventListener("click", resetEntryForm);

  window.addEventListener("resize", () => {
    if (wheelInstance && els.views.wheel.classList.contains("is-active")) {
      wheelInstance.resize();
    }
  });

  const savedCode = sessionStorage.getItem(ACTIVE_CODE_KEY);
  if (savedCode) {
    Object.values(els.views).forEach((s) => s.classList.remove("is-active"));
    els.appLoading.hidden = false;
    try {
      const record = await getCodeRecord(savedCode);
      if (record && record.status !== "unused") {
        routeFromRecord(record);
        return;
      }
      sessionStorage.removeItem(ACTIVE_CODE_KEY);
    } catch (err) {
      console.error("Auto-resume failed:", err);
    }
  }

  showView("entry");
}

boot();
