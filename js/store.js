// Data store abstraction for Pamasko ni ninong Ry (hindi yung isa).
// Uses Firebase Firestore + Auth when FIREBASE_CONFIG is filled in config.js.
// Falls back cleanly to Local Preview Mode (localStorage) while apiKey starts with "YOUR_".

import { FIREBASE_CONFIG, EVENT_CONFIG } from "../config.js";

const LOCAL_DB_KEY = "aguinaldo_local_codes_v2";
const LOCAL_GRAND_KEY = "aguinaldo_grand_winners_v2";
const LOCAL_ADMIN_KEY = "aguinaldo_local_admin_session_v1";
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export const IS_PREVIEW_MODE =
  !FIREBASE_CONFIG ||
  !FIREBASE_CONFIG.apiKey ||
  FIREBASE_CONFIG.apiKey.startsWith("YOUR_");

let firebaseReadyPromise = null;
let fb = null;

export function normalizeCode(raw) {
  return String(raw || "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "");
}

function generateRandomCode(prefix = "PASKO") {
  const cleanPrefix = String(prefix || "PASKO")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 8) || "PASKO";

  let suffix = "";
  const bytes = new Uint8Array(4);
  if (window.crypto && window.crypto.getRandomValues) {
    window.crypto.getRandomValues(bytes);
    for (let i = 0; i < 4; i += 1) {
      suffix += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
    }
  } else {
    for (let i = 0; i < 4; i += 1) {
      suffix += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
    }
  }
  return `${cleanPrefix}-${suffix}`;
}

function buildSeedData() {
  const now = new Date().toISOString();
  const perRun = Number(EVENT_CONFIG.questionsPerRun) || 5;
  return {
    "PASKO-DEMO": {
      code: "PASKO-DEMO",
      status: "unused",
      godchildName: null,
      questionIds: [],
      answers: [],
      currentQuestionIndex: 0,
      scoreCount: 0,
      bonusWeight: 0,
      totalQuestions: perRun,
      scorePercent: null,
      prizeAmount: null,
      prizeLabel: null,
      walletType: null,
      walletNumber: null,
      walletAccountName: null,
      thankYouNote: "",
      paid: false,
      createdAt: now,
      updatedAt: now
    },
    "PASKO-DONE": {
      code: "PASKO-DONE",
      status: "claimed",
      godchildName: "Sample Inaanak",
      questionIds: ["q01", "q04", "q05", "q08", "q10"],
      answers: [
        { questionId: "q01", selectedIndex: 0, isCorrect: true },
        { questionId: "q04", selectedIndex: 0, isCorrect: true },
        { questionId: "q05", selectedIndex: 1, isCorrect: true },
        { questionId: "q08", selectedIndex: 0, isCorrect: false },
        { questionId: "q10", selectedIndex: 2, isCorrect: true }
      ],
      currentQuestionIndex: perRun,
      scoreCount: 4,
      bonusWeight: 3,
      totalQuestions: perRun,
      scorePercent: 80,
      prizeAmount: 350,
      prizeLabel: "₱350",
      walletType: "GCash",
      walletNumber: "09171234567",
      walletAccountName: "Sample Inaanak",
      thankYouNote: "Salamat po Ninong Ry!",
      paid: false,
      createdAt: now,
      updatedAt: now
    }
  };
}

function readLocalDb() {
  try {
    const raw = localStorage.getItem(LOCAL_DB_KEY);
    if (!raw) {
      const seed = buildSeedData();
      localStorage.setItem(LOCAL_DB_KEY, JSON.stringify(seed));
      return seed;
    }
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : buildSeedData();
  } catch {
    return buildSeedData();
  }
}

function writeLocalDb(db) {
  localStorage.setItem(LOCAL_DB_KEY, JSON.stringify(db));
}

async function ensureFirebase() {
  if (IS_PREVIEW_MODE) return null;
  if (!firebaseReadyPromise) {
    firebaseReadyPromise = (async () => {
      const [appMod, fsMod, authMod] = await Promise.all([
        import("https://www.gstatic.com/firebasejs/11.1.0/firebase-app.js"),
        import("https://www.gstatic.com/firebasejs/11.1.0/firebase-firestore.js"),
        import("https://www.gstatic.com/firebasejs/11.1.0/firebase-auth.js")
      ]);
      const app = appMod.initializeApp(FIREBASE_CONFIG);
      const db = fsMod.getFirestore(app);
      const auth = authMod.getAuth(app);
      fb = { app, db, auth, fsMod, authMod };
      return fb;
    })();
  }
  return firebaseReadyPromise;
}

function toIso(val) {
  if (!val) return null;
  if (typeof val === "string") return val;
  if (typeof val.toDate === "function") return val.toDate().toISOString();
  return null;
}

function mapDoc(codeId, data) {
  const perRun = Number(EVENT_CONFIG.questionsPerRun) || 5;
  return {
    code: codeId,
    status: data.status || "unused",
    godchildName: data.godchildName || null,
    questionIds: Array.isArray(data.questionIds) ? data.questionIds : [],
    answers: Array.isArray(data.answers) ? data.answers : [],
    currentQuestionIndex: Number.isInteger(data.currentQuestionIndex)
      ? data.currentQuestionIndex
      : 0,
    scoreCount: Number.isInteger(data.scoreCount) ? data.scoreCount : 0,
    bonusWeight: typeof data.bonusWeight === "number" ? data.bonusWeight : 0,
    totalQuestions: Number.isInteger(data.totalQuestions) ? data.totalQuestions : perRun,
    scorePercent: typeof data.scorePercent === "number" ? data.scorePercent : null,
    prizeAmount: typeof data.prizeAmount === "number" ? data.prizeAmount : null,
    prizeLabel: data.prizeLabel || null,
    walletType: data.walletType || null,
    walletNumber: data.walletNumber || null,
    walletAccountName: data.walletAccountName || null,
    thankYouNote: data.thankYouNote || "",
    paid: Boolean(data.paid),
    createdAt: toIso(data.createdAt),
    updatedAt: toIso(data.updatedAt)
  };
}

// ============================================================================
// Godchild Operations (Single-Document Get & State Transitions)
// ============================================================================

export async function getCodeRecord(rawCode) {
  const code = normalizeCode(rawCode);
  if (!code) return null;

  if (IS_PREVIEW_MODE) {
    const db = readLocalDb();
    return db[code] ? { ...db[code] } : null;
  }

  const { db, fsMod } = await ensureFirebase();
  const ref = fsMod.doc(db, "codes", code);
  const snap = await fsMod.getDoc(ref);
  if (!snap.exists()) return null;
  return mapDoc(snap.id, snap.data());
}

export async function claimCodeStart(rawCode, godchildName, questionIds) {
  const code = normalizeCode(rawCode);
  const cleanName = String(godchildName || "").trim().slice(0, 60);
  const ids = Array.isArray(questionIds) ? questionIds : [];
  if (!code || !cleanName) {
    throw new Error("Need both your code and name.");
  }

  if (IS_PREVIEW_MODE) {
    const db = readLocalDb();
    const existing = db[code];
    if (!existing) throw new Error("Code not found.");
    if (existing.status !== "unused") return { ...existing };
    const updated = {
      ...existing,
      status: "in_progress",
      godchildName: cleanName,
      questionIds: ids,
      answers: [],
      currentQuestionIndex: 0,
      scoreCount: 0,
      bonusWeight: 0,
      updatedAt: new Date().toISOString()
    };
    db[code] = updated;
    writeLocalDb(db);
    return { ...updated };
  }

  const { db, fsMod } = await ensureFirebase();
  const ref = fsMod.doc(db, "codes", code);
  return fsMod.runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error("Code not found.");
    const data = snap.data();
    if (data.status !== "unused") {
      return mapDoc(snap.id, data);
    }
    const patch = {
      status: "in_progress",
      godchildName: cleanName,
      questionIds: ids,
      answers: [],
      currentQuestionIndex: 0,
      scoreCount: 0,
      bonusWeight: 0,
      updatedAt: fsMod.serverTimestamp()
    };
    tx.update(ref, patch);
    return mapDoc(snap.id, { ...data, ...patch, updatedAt: new Date().toISOString() });
  });
}

export async function saveQuizAnswer(rawCode, payload) {
  const code = normalizeCode(rawCode);
  const { answers, nextIndex, isComplete, scoreCount, scorePercent, bonusWeight } = payload;
  const safeBonus = Math.max(0, Math.min(30, Number(bonusWeight) || 0));

  if (IS_PREVIEW_MODE) {
    const db = readLocalDb();
    const existing = db[code];
    if (!existing) throw new Error("Code not found.");
    if (existing.status !== "in_progress") return { ...existing };
    const updated = {
      ...existing,
      answers,
      currentQuestionIndex: nextIndex,
      scoreCount,
      bonusWeight: safeBonus,
      status: isComplete ? "quiz_done" : "in_progress",
      scorePercent: isComplete ? scorePercent : null,
      updatedAt: new Date().toISOString()
    };
    db[code] = updated;
    writeLocalDb(db);
    return { ...updated };
  }

  const { db, fsMod } = await ensureFirebase();
  const ref = fsMod.doc(db, "codes", code);
  const patch = {
    answers,
    currentQuestionIndex: nextIndex,
    scoreCount,
    bonusWeight: safeBonus,
    status: isComplete ? "quiz_done" : "in_progress",
    updatedAt: fsMod.serverTimestamp()
  };
  if (isComplete) {
    patch.scorePercent = scorePercent;
  }
  await fsMod.updateDoc(ref, patch);
  return getCodeRecord(code);
}

export async function recordSpinResult(rawCode, prizeAmount, prizeLabel) {
  const code = normalizeCode(rawCode);

  if (IS_PREVIEW_MODE) {
    const db = readLocalDb();
    const existing = db[code];
    if (!existing) throw new Error("Code not found.");
    if (existing.status !== "quiz_done") return { ...existing };
    const updated = {
      ...existing,
      status: "spun",
      prizeAmount: Number(prizeAmount),
      prizeLabel: String(prizeLabel),
      updatedAt: new Date().toISOString()
    };
    db[code] = updated;
    writeLocalDb(db);
    return { ...updated };
  }

  const { db, fsMod } = await ensureFirebase();
  const ref = fsMod.doc(db, "codes", code);
  await fsMod.updateDoc(ref, {
    status: "spun",
    prizeAmount: Number(prizeAmount),
    prizeLabel: String(prizeLabel),
    updatedAt: fsMod.serverTimestamp()
  });
  return getCodeRecord(code);
}

export async function submitPayoutDetails(rawCode, details) {
  const code = normalizeCode(rawCode);
  const walletType = details.walletType === "Maya" ? "Maya" : "GCash";
  const walletNumber = String(details.walletNumber || "").trim();
  const walletAccountName = String(details.walletAccountName || "").trim().slice(0, 80);
  const thankYouNote = String(details.thankYouNote || "").trim().slice(0, 300);

  if (IS_PREVIEW_MODE) {
    const db = readLocalDb();
    const existing = db[code];
    if (!existing) throw new Error("Code not found.");
    if (existing.status !== "spun") return { ...existing };
    const updated = {
      ...existing,
      status: "claimed",
      walletType,
      walletNumber,
      walletAccountName,
      thankYouNote,
      updatedAt: new Date().toISOString()
    };
    db[code] = updated;
    writeLocalDb(db);
    return { ...updated };
  }

  const { db, fsMod } = await ensureFirebase();
  const ref = fsMod.doc(db, "codes", code);
  await fsMod.updateDoc(ref, {
    status: "claimed",
    walletType,
    walletNumber,
    walletAccountName,
    thankYouNote,
    updatedAt: fsMod.serverTimestamp()
  });
  return getCodeRecord(code);
}

// ============================================================================
// Grand Prize Winners Tracker (meta/grandPrize)
// Lowers ₱1,000 slice probability after someone already won it and lets the
// wheel display the previous winner's name small but visible.
// ============================================================================

export async function getGrandPrizeWinners() {
  if (IS_PREVIEW_MODE) {
    try {
      const raw = localStorage.getItem(LOCAL_GRAND_KEY);
      if (!raw) return { winners: [], count: 0 };
      const parsed = JSON.parse(raw);
      const winners = Array.isArray(parsed?.winners) ? parsed.winners : [];
      return { winners, count: winners.length };
    } catch {
      return { winners: [], count: 0 };
    }
  }

  const { db, fsMod } = await ensureFirebase();
  const ref = fsMod.doc(db, "meta", "grandPrize");
  const snap = await fsMod.getDoc(ref);
  if (!snap.exists()) return { winners: [], count: 0 };
  const data = snap.data();
  const winners = Array.isArray(data.winners) ? data.winners : [];
  return { winners, count: Number(data.count) || winners.length };
}

export async function recordGrandPrizeWinner(godchildName) {
  const cleanName = String(godchildName || "Inaanak").trim().slice(0, 60) || "Inaanak";

  if (IS_PREVIEW_MODE) {
    const current = await getGrandPrizeWinners();
    if (current.winners.length >= 20) return current;
    const next = {
      winners: [...current.winners, cleanName],
      count: current.winners.length + 1
    };
    localStorage.setItem(LOCAL_GRAND_KEY, JSON.stringify(next));
    return next;
  }

  const { db, fsMod } = await ensureFirebase();
  const ref = fsMod.doc(db, "meta", "grandPrize");
  return fsMod.runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) {
      tx.set(ref, {
        winners: [cleanName],
        count: 1,
        updatedAt: fsMod.serverTimestamp()
      });
      return { winners: [cleanName], count: 1 };
    }
    const data = snap.data();
    const existingWinners = Array.isArray(data.winners) ? data.winners : [];
    if (existingWinners.length >= 20) {
      return { winners: existingWinners, count: Number(data.count) || existingWinners.length };
    }
    const nextWinners = [...existingWinners, cleanName];
    const nextCount = (Number(data.count) || existingWinners.length) + 1;
    tx.update(ref, {
      winners: nextWinners,
      count: nextCount,
      updatedAt: fsMod.serverTimestamp()
    });
    return { winners: nextWinners, count: nextCount };
  });
}

// ============================================================================
// Admin Operations (Firebase Auth Protected / Local Preview Demo)
// ============================================================================

export async function onAdminAuthChange(callback) {
  if (IS_PREVIEW_MODE) {
    const active = sessionStorage.getItem(LOCAL_ADMIN_KEY) === "1";
    callback(active ? { email: "preview-admin@local" } : null);
    return () => {};
  }

  const { auth, authMod } = await ensureFirebase();
  return authMod.onAuthStateChanged(auth, callback);
}

export async function adminSignIn(email, password) {
  if (IS_PREVIEW_MODE) {
    sessionStorage.setItem(LOCAL_ADMIN_KEY, "1");
    return { email: "preview-admin@local" };
  }

  const { auth, authMod } = await ensureFirebase();
  const cred = await authMod.signInWithEmailAndPassword(auth, email, password);
  return cred.user;
}

export async function adminSignOut() {
  if (IS_PREVIEW_MODE) {
    sessionStorage.removeItem(LOCAL_ADMIN_KEY);
    return;
  }

  const { auth, authMod } = await ensureFirebase();
  await authMod.signOut(auth);
}

export async function adminListCodes() {
  if (IS_PREVIEW_MODE) {
    const db = readLocalDb();
    return Object.values(db).sort((a, b) => {
      const ta = new Date(a.createdAt || 0).getTime();
      const tb = new Date(b.createdAt || 0).getTime();
      return tb - ta;
    });
  }

  const { db, fsMod } = await ensureFirebase();
  const q = fsMod.query(
    fsMod.collection(db, "codes"),
    fsMod.orderBy("createdAt", "desc")
  );
  const snap = await fsMod.getDocs(q);
  return snap.docs.map((d) => mapDoc(d.id, d.data()));
}

export async function adminCreateCodes(count, prefix = "PASKO", totalQuestions = 5) {
  const safeCount = Math.max(1, Math.min(20, Number(count) || 1));
  const created = [];

  if (IS_PREVIEW_MODE) {
    const db = readLocalDb();
    let guard = 0;
    while (created.length < safeCount && guard < 100) {
      guard += 1;
      const code = generateRandomCode(prefix);
      if (db[code]) continue;
      const now = new Date().toISOString();
      db[code] = {
        code,
        status: "unused",
        godchildName: null,
        questionIds: [],
        answers: [],
        currentQuestionIndex: 0,
        scoreCount: 0,
        bonusWeight: 0,
        totalQuestions,
        scorePercent: null,
        prizeAmount: null,
        prizeLabel: null,
        walletType: null,
        walletNumber: null,
        walletAccountName: null,
        thankYouNote: "",
        paid: false,
        createdAt: now,
        updatedAt: now
      };
      created.push(code);
    }
    writeLocalDb(db);
    return created;
  }

  const { db, fsMod } = await ensureFirebase();
  let guard = 0;
  while (created.length < safeCount && guard < 100) {
    guard += 1;
    const code = generateRandomCode(prefix);
    const ref = fsMod.doc(db, "codes", code);
    const existing = await fsMod.getDoc(ref);
    if (existing.exists()) continue;
    await fsMod.setDoc(ref, {
      code,
      status: "unused",
      godchildName: null,
      questionIds: [],
      answers: [],
      currentQuestionIndex: 0,
      scoreCount: 0,
      bonusWeight: 0,
      totalQuestions,
      scorePercent: null,
      prizeAmount: null,
      prizeLabel: null,
      walletType: null,
      walletNumber: null,
      walletAccountName: null,
      thankYouNote: "",
      paid: false,
      createdAt: fsMod.serverTimestamp(),
      updatedAt: fsMod.serverTimestamp()
    });
    created.push(code);
  }
  return created;
}

export async function adminTogglePaid(rawCode, paid) {
  const code = normalizeCode(rawCode);
  if (IS_PREVIEW_MODE) {
    const db = readLocalDb();
    if (!db[code]) throw new Error("Code not found.");
    db[code].paid = Boolean(paid);
    db[code].updatedAt = new Date().toISOString();
    writeLocalDb(db);
    return { ...db[code] };
  }

  const { db, fsMod } = await ensureFirebase();
  const ref = fsMod.doc(db, "codes", code);
  await fsMod.updateDoc(ref, {
    paid: Boolean(paid),
    updatedAt: fsMod.serverTimestamp()
  });
  return getCodeRecord(code);
}

export async function adminDeleteCode(rawCode) {
  const code = normalizeCode(rawCode);
  if (IS_PREVIEW_MODE) {
    const db = readLocalDb();
    delete db[code];
    writeLocalDb(db);
    return;
  }

  const { db, fsMod } = await ensureFirebase();
  const ref = fsMod.doc(db, "codes", code);
  await fsMod.deleteDoc(ref);
}
