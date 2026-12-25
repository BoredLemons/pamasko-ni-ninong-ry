// Admin dashboard controller for Aguinaldo Wheel.

import { EVENT_CONFIG } from "../config.js";
import {
  IS_PREVIEW_MODE,
  onAdminAuthChange,
  adminSignIn,
  adminSignOut,
  adminListCodes,
  adminCreateCodes,
  adminTogglePaid,
  adminDeleteCode
} from "./store.js";

let allRecords = [];
let activeFilter = "all";
let lastGenerated = [];
let toastTimer = null;

const els = {
  pageTitle: document.getElementById("admin-page-title"),
  previewBanner: document.getElementById("preview-banner"),
  loginView: document.getElementById("admin-login-view"),
  dashboardView: document.getElementById("admin-dashboard-view"),
  previewLoginHint: document.getElementById("preview-login-hint"),
  emailField: document.getElementById("email-field"),
  passwordField: document.getElementById("password-field"),
  formLogin: document.getElementById("form-admin-login"),
  inputEmail: document.getElementById("admin-email"),
  inputPassword: document.getElementById("admin-password"),
  loginError: document.getElementById("login-error"),
  btnSignIn: document.getElementById("btn-admin-signin"),
  btnLogout: document.getElementById("btn-logout"),
  signedAs: document.getElementById("admin-signed-as"),
  btnRefresh: document.getElementById("btn-refresh"),

  statTotal: document.getElementById("stat-total"),
  statUnused: document.getElementById("stat-unused"),
  statClaimed: document.getElementById("stat-claimed"),
  statAmount: document.getElementById("stat-amount"),
  statPaid: document.getElementById("stat-paid"),
  grandWinnersBox: document.getElementById("admin-grand-winners-box"),
  grandWinnersHeading: document.getElementById("admin-grand-winners-heading"),
  grandWinnersList: document.getElementById("admin-grand-winners-list"),

  formGenerate: document.getElementById("form-generate"),
  genCount: document.getElementById("gen-count"),
  genPrefix: document.getElementById("gen-prefix"),
  btnGenerate: document.getElementById("btn-generate"),
  genError: document.getElementById("gen-error"),
  generatedOutput: document.getElementById("generated-output"),
  generatedHeading: document.getElementById("generated-heading"),
  generatedCodesList: document.getElementById("generated-codes-list"),
  btnCopyAllCodes: document.getElementById("btn-copy-all-codes"),

  filterTabs: Array.from(document.querySelectorAll(".filter-tab")),
  adminError: document.getElementById("admin-error"),
  adminToast: document.getElementById("admin-toast"),
  adminLoading: document.getElementById("admin-loading"),
  adminEmpty: document.getElementById("admin-empty"),
  tableWrap: document.getElementById("records-table-wrap"),
  tbody: document.getElementById("records-tbody")
};

function showNotice(el, message) {
  if (!el) return;
  if (!message) {
    el.textContent = "";
    el.hidden = true;
  } else {
    el.textContent = message;
    el.hidden = false;
  }
}

function showToast(message) {
  if (toastTimer) clearTimeout(toastTimer);
  showNotice(els.adminToast, message);
  toastTimer = setTimeout(() => showNotice(els.adminToast, ""), 2800);
}

function formatPeso(amount) {
  return `₱${Number(amount || 0).toLocaleString("en-PH")}`;
}

async function copyText(text, successMsg) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    showToast(successMsg);
  } catch {
    showNotice(els.adminError, "Hindi makopya sa clipboard. Piliin at kopyahin nang manual.");
  }
}

function getGameUrl() {
  const url = new URL("./index.html", window.location.href);
  return url.toString();
}

function statusMeta(record) {
  if (record.paid) {
    return { label: "Naipadala na", cls: "status-paid" };
  }
  if (record.status === "claimed") {
    return { label: "Claimed (Unpaid)", cls: "status-claimed" };
  }
  if (record.status === "spun") {
    return { label: "Spun (No wallet)", cls: "status-progress" };
  }
  if (record.status === "quiz_done") {
    return { label: "Ready to spin", cls: "status-progress" };
  }
  if (record.status === "in_progress") {
    return { label: "In progress", cls: "status-progress" };
  }
  return { label: "Unused", cls: "status-unused" };
}

function matchesFilter(record) {
  if (activeFilter === "all") return true;
  if (activeFilter === "unused") return record.status === "unused";
  if (activeFilter === "in_progress") {
    return ["in_progress", "quiz_done", "spun"].includes(record.status);
  }
  if (activeFilter === "claimed") return record.status === "claimed";
  if (activeFilter === "unpaid") return record.status === "claimed" && !record.paid;
  return true;
}

function renderStats() {
  const total = allRecords.length;
  const unused = allRecords.filter((r) => r.status === "unused").length;
  const claimed = allRecords.filter((r) => r.status === "claimed").length;
  const totalAmount = allRecords.reduce((sum, r) => sum + (Number(r.prizeAmount) || 0), 0);
  const paidAmount = allRecords
    .filter((r) => r.paid)
    .reduce((sum, r) => sum + (Number(r.prizeAmount) || 0), 0);

  els.statTotal.textContent = String(total);
  els.statUnused.textContent = String(unused);
  els.statClaimed.textContent = String(claimed);
  els.statAmount.textContent = formatPeso(totalAmount);
  els.statPaid.textContent = formatPeso(paidAmount);

  if (els.grandWinnersBox && els.grandWinnersList && els.grandWinnersHeading) {
    const grandWinners = allRecords.filter((r) => Number(r.prizeAmount) >= 1000);
    if (grandWinners.length === 0) {
      els.grandWinnersBox.hidden = true;
      els.grandWinnersList.innerHTML = "";
    } else {
      els.grandWinnersHeading.textContent = `₱1,000 Winners (${grandWinners.length})`;
      els.grandWinnersList.innerHTML = "";
      grandWinners.forEach((r) => {
        const li = document.createElement("li");
        li.className = "grand-winner-chip";
        const name = r.godchildName || "Inaanak";
        li.textContent = `★ ${name} (${r.code})`;
        els.grandWinnersList.appendChild(li);
      });
      els.grandWinnersBox.hidden = false;
    }
  }
}

function renderTable() {
  const rows = allRecords.filter(matchesFilter);
  els.tbody.innerHTML = "";

  if (rows.length === 0) {
    els.tableWrap.hidden = true;
    els.adminEmpty.hidden = false;
    return;
  }

  els.adminEmpty.hidden = true;
  els.tableWrap.hidden = false;

  rows.forEach((record) => {
    const tr = document.createElement("tr");

    // Code
    const tdCode = document.createElement("td");
    tdCode.setAttribute("data-label", "Code");
    const codeSpan = document.createElement("span");
    codeSpan.className = "code-mono";
    codeSpan.textContent = record.code;
    tdCode.appendChild(codeSpan);

    // Status
    const tdStatus = document.createElement("td");
    tdStatus.setAttribute("data-label", "Status");
    const meta = statusMeta(record);
    const badge = document.createElement("span");
    badge.className = `status-tag ${meta.cls}`;
    badge.textContent = meta.label;
    tdStatus.appendChild(badge);

    // Name
    const tdName = document.createElement("td");
    tdName.setAttribute("data-label", "Inaanak");
    tdName.textContent = record.godchildName || "Wala pa";

    // Score
    const tdScore = document.createElement("td");
    tdScore.setAttribute("data-label", "Score");
    const totalQ = record.totalQuestions || Number(EVENT_CONFIG.questionsPerRun) || 5;
    if (typeof record.scorePercent === "number") {
      const bonusTxt = record.bonusWeight > 0 ? ` (+${record.bonusWeight}%)` : "";
      tdScore.textContent = `${record.scorePercent}% (${record.scoreCount}/${totalQ})${bonusTxt}`;
    } else if (record.status === "in_progress") {
      tdScore.textContent = `${record.currentQuestionIndex}/${totalQ}`;
    } else {
      tdScore.textContent = "-";
    }

    // Prize
    const tdPrize = document.createElement("td");
    tdPrize.setAttribute("data-label", "Premyo");
    if (record.prizeAmount) {
      const strong = document.createElement("strong");
      strong.style.fontFamily = "var(--font-display)";
      strong.style.color = "var(--crimson)";
      strong.textContent = record.prizeLabel || formatPeso(record.prizeAmount);
      tdPrize.appendChild(strong);
    } else {
      tdPrize.textContent = "-";
    }

    // Wallet & Note
    const tdWallet = document.createElement("td");
    tdWallet.setAttribute("data-label", "E-wallet");
    if (record.walletNumber) {
      const walletLine = document.createElement("div");
      const strong = document.createElement("strong");
      strong.textContent = `${record.walletType || "GCash"}: `;
      walletLine.append(strong, document.createTextNode(record.walletNumber));
      tdWallet.appendChild(walletLine);

      const nameLine = document.createElement("div");
      nameLine.style.fontSize = "0.84rem";
      nameLine.textContent = record.walletAccountName || "";
      tdWallet.appendChild(nameLine);
    } else {
      tdWallet.textContent = "-";
    }
    if (record.thankYouNote) {
      const note = document.createElement("span");
      note.className = "note-preview";
      note.textContent = `"${record.thankYouNote}"`;
      tdWallet.appendChild(note);
    }

    // Actions
    const tdActions = document.createElement("td");
    tdActions.setAttribute("data-label", "Actions");
    tdActions.className = "actions-cell";

    const actionsWrap = document.createElement("div");
    actionsWrap.className = "row-actions";

    if (record.status === "unused") {
      const copyCodeBtn = document.createElement("button");
      copyCodeBtn.type = "button";
      copyCodeBtn.className = "btn btn-outline btn-sm";
      copyCodeBtn.textContent = "Copy Code";
      copyCodeBtn.addEventListener("click", () => {
        copyText(record.code, `Nakopya ang ${record.code}!`);
      });

      const inviteBtn = document.createElement("button");
      inviteBtn.type = "button";
      inviteBtn.className = "btn btn-secondary btn-sm";
      inviteBtn.textContent = "Copy Invite";
      inviteBtn.addEventListener("click", () => {
        const msg = `Merry Christmas, inaanak! Kunin mo pamasko mo kay Ninong Ry (hindi yung isa) dito: ${getGameUrl()} - code mo: ${record.code} (one try lang ha!)`;
        copyText(msg, `Nakopya ang Messenger invite para sa ${record.code}!`);
      });

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn btn-danger-outline btn-sm";
      delBtn.textContent = "Delete";
      delBtn.addEventListener("click", () => handleDeleteCode(record.code));

      actionsWrap.append(copyCodeBtn, inviteBtn, delBtn);
    } else if (record.status === "claimed") {
      const label = document.createElement("label");
      label.className = "paid-toggle";
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.checked = Boolean(record.paid);
      cb.addEventListener("change", () => handleTogglePaid(record.code, cb));
      const txt = document.createElement("span");
      txt.textContent = record.paid ? "Sent" : "Mark Sent";
      label.append(cb, txt);
      actionsWrap.appendChild(label);
    } else {
      const copyCodeBtn = document.createElement("button");
      copyCodeBtn.type = "button";
      copyCodeBtn.className = "btn btn-outline btn-sm";
      copyCodeBtn.textContent = "Copy Code";
      copyCodeBtn.addEventListener("click", () => {
        copyText(record.code, `Nakopya ang ${record.code}!`);
      });
      actionsWrap.appendChild(copyCodeBtn);
    }

    tdActions.appendChild(actionsWrap);
    tr.append(tdCode, tdStatus, tdName, tdScore, tdPrize, tdWallet, tdActions);
    els.tbody.appendChild(tr);
  });
}

async function loadRecords() {
  showNotice(els.adminError, "");
  els.adminLoading.hidden = false;
  els.adminEmpty.hidden = true;
  els.tableWrap.hidden = true;

  try {
    allRecords = await adminListCodes();
    renderStats();
    renderTable();
  } catch (err) {
    console.error("Error loading codes:", err);
    showNotice(
      els.adminError,
      "Hindi ma-load ang records. Siguraduhing verified ang admin email at tama ang firestore.rules."
    );
  } finally {
    els.adminLoading.hidden = true;
  }
}

async function handleGenerate(event) {
  event.preventDefault();
  showNotice(els.genError, "");

  const count = Number(els.genCount.value);
  const prefix = els.genPrefix.value.trim() || EVENT_CONFIG.codePrefix || "PASKO";
  if (!Number.isInteger(count) || count < 1 || count > 20) {
    showNotice(els.genError, "Pumili ng bilang mula 1 hanggang 20.");
    return;
  }

  els.btnGenerate.disabled = true;
  els.btnGenerate.textContent = "Gumagawa...";

  try {
    const perRun = Number(EVENT_CONFIG.questionsPerRun) || 5;
    lastGenerated = await adminCreateCodes(count, prefix, perRun);
    els.generatedHeading.textContent = `Nagawa ang ${lastGenerated.length} bagong code:`;
    els.generatedCodesList.innerHTML = "";
    lastGenerated.forEach((code) => {
      const chip = document.createElement("span");
      chip.className = "code-chip";
      chip.textContent = code;
      els.generatedCodesList.appendChild(chip);
    });
    els.generatedOutput.hidden = false;
    await loadRecords();
    showToast(`Nagawa ang ${lastGenerated.length} code!`);
  } catch (err) {
    console.error("Error creating codes:", err);
    showNotice(els.genError, "Hindi makagawa ng codes. Subukan ulit.");
  } finally {
    els.btnGenerate.disabled = false;
    els.btnGenerate.textContent = "Gumawa";
  }
}

async function handleTogglePaid(code, checkbox) {
  checkbox.disabled = true;
  showNotice(els.adminError, "");
  try {
    await adminTogglePaid(code, checkbox.checked);
    const target = allRecords.find((r) => r.code === code);
    if (target) target.paid = checkbox.checked;
    renderStats();
    renderTable();
    showToast(checkbox.checked ? `Minarkahan bilang Sent ang ${code}.` : `Binawi ang Sent sa ${code}.`);
  } catch (err) {
    console.error("Error updating paid status:", err);
    checkbox.checked = !checkbox.checked;
    showNotice(els.adminError, "Hindi ma-update ang payment status.");
  } finally {
    checkbox.disabled = false;
  }
}

async function handleDeleteCode(code) {
  const confirmed = window.confirm(`Sigurado ka bang buburahin ang unused code na ${code}?`);
  if (!confirmed) return;

  showNotice(els.adminError, "");
  try {
    await adminDeleteCode(code);
    allRecords = allRecords.filter((r) => r.code !== code);
    renderStats();
    renderTable();
    showToast(`Nabura ang code na ${code}.`);
  } catch (err) {
    console.error("Error deleting code:", err);
    showNotice(els.adminError, "Hindi mabura ang code.");
  }
}

function setSignedInUI(user) {
  if (user) {
    if (els.pageTitle) els.pageTitle.textContent = "Pamasko Tracker";
    els.loginView.hidden = true;
    els.dashboardView.hidden = false;
    els.btnLogout.hidden = false;
    els.signedAs.textContent = IS_PREVIEW_MODE
      ? "Local Preview Admin"
      : `Signed in as ${user.email}`;
    loadRecords();
  } else {
    if (els.pageTitle) els.pageTitle.textContent = "Admin Sign In";
    els.loginView.hidden = false;
    els.dashboardView.hidden = true;
    els.btnLogout.hidden = true;
  }
}

async function boot() {
  els.previewBanner.hidden = !IS_PREVIEW_MODE;
  els.genPrefix.value = EVENT_CONFIG.codePrefix || "PASKO";

  if (IS_PREVIEW_MODE) {
    els.previewLoginHint.hidden = false;
    els.emailField.hidden = true;
    els.passwordField.hidden = true;
    els.btnSignIn.textContent = "Buksan ang Preview Admin";
  }

  els.formLogin.addEventListener("submit", async (event) => {
    event.preventDefault();
    showNotice(els.loginError, "");
    const email = els.inputEmail.value.trim();
    const password = els.inputPassword.value;

    if (!IS_PREVIEW_MODE && (!email || !password)) {
      showNotice(els.loginError, "Pakilagay ang email at password.");
      return;
    }

    els.btnSignIn.disabled = true;
    try {
      const user = await adminSignIn(email, password);
      setSignedInUI(user);
    } catch (err) {
      console.error("Sign in error:", err);
      showNotice(els.loginError, "Mali ang email o password, o wala pang internet.");
    } finally {
      els.btnSignIn.disabled = false;
    }
  });

  els.btnLogout.addEventListener("click", async () => {
    await adminSignOut();
    setSignedInUI(null);
  });

  els.btnRefresh.addEventListener("click", loadRecords);
  els.formGenerate.addEventListener("submit", handleGenerate);
  els.btnCopyAllCodes.addEventListener("click", () => {
    if (lastGenerated.length === 0) return;
    copyText(lastGenerated.join("\n"), `Nakopya ang ${lastGenerated.length} bagong code!`);
  });

  els.filterTabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      activeFilter = tab.dataset.filter || "all";
      els.filterTabs.forEach((t) => t.classList.toggle("is-active", t === tab));
      renderTable();
    });
  });

  try {
    await onAdminAuthChange(setSignedInUI);
  } catch (err) {
    console.error("Auth listener failed:", err);
    showNotice(els.loginError, "Hindi ma-load ang Firebase Auth. I-check ang config.js.");
  }
}

boot();
