// Pamasko ni ninong Ry (hindi yung isa) - Configuration file.
// Edit FIREBASE_CONFIG, EVENT_CONFIG, and PRIZE_TIERS directly here.
//
// Quiz questions live in `questions.private.json` (gitignored, local only) so
// nobody can read the plain-text answers on a public GitHub repo or DevTools.
// To edit or rephrase questions:
//   1. Edit questions.private.json
//   2. Run: python hash_questions.py
//   3. Commit & push js/questions.public.js

export { ANSWER_SALT, QUIZ_QUESTIONS } from "./js/questions.public.js";

// 1. Firebase Web App configuration (project: pamasko-e24eb).
export const FIREBASE_CONFIG = {
  apiKey: "AIzaSyCJcs_PtUhf3izvwXKARnja5WFS6vwdi6o",
  authDomain: "pamasko-e24eb.firebaseapp.com",
  projectId: "pamasko-e24eb",
  storageBucket: "pamasko-e24eb.firebasestorage.app",
  messagingSenderId: "690825197490",
  appId: "1:690825197490:web:08389f09426c4e97bb96ab"
};

// 2. Event & Greeting details.
export const EVENT_CONFIG = {
  pageTitle: "Pamasko ni ninong Ry (hindi yung isa)",
  senderTitle: "Ninong Ry (hindi yung isa)",
  year: 2026,
  questionsPerRun: 5, // Randomly picks & shuffles this many questions from the 20-question pool
  maxBonusWeight: 15, // Max extra % that follow-up bonus questions can add to Grand Prize
  grandPrizeClaimedFactor: 0.35, // Multiplies ₱1,000 chance each time someone wins it
  grandPrizeMinAfterClaim: 0.5, // Smallest visible sliver % for ₱1,000 after someone already won it
  subtitle: "Answer 5 random questions about Ninong Ry para lumaki ang chance mo sa ₱1,000!",
  adminEmailHint: "your-email@example.com",
  codePrefix: "PASKO"
};

// 3. Cash prize tiers (minimum ₱250 up to ₱1,000).
// The Grand Prize (isGrandPrize: true) starts with a lower max chance (12% at 100% score),
// shrinks down to 1% at 0% score, gains bonus % from follow-up questions, and lowers further
// after someone wins ₱1,000.
export const PRIZE_TIERS = [
  {
    id: "p250",
    label: "₱250",
    amount: 250,
    baseWeight: 36,
    color: "#133C2D",
    textColor: "#FDF6E9"
  },
  {
    id: "p350",
    label: "₱350",
    amount: 350,
    baseWeight: 28,
    color: "#1E5641",
    textColor: "#FDF6E9"
  },
  {
    id: "p500",
    label: "₱500",
    amount: 500,
    baseWeight: 22,
    color: "#B91C1C",
    textColor: "#FDF6E9"
  },
  {
    id: "p750",
    label: "₱750",
    amount: 750,
    baseWeight: 10,
    color: "#8C1D18",
    textColor: "#FDF6E9"
  },
  {
    id: "p1000",
    label: "₱1,000",
    amount: 1000,
    isGrandPrize: true,
    minWeight: 1,
    maxWeight: 12,
    color: "#D49B35",
    textColor: "#0D2B20"
  }
];
