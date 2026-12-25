# Pamasko ni ninong Ry (hindi yung isa)

A chill, mobile-first Taglish Christmas gift web app for godchildren (inaanak). Each godchild enters a one-time code, answers 5 randomly shuffled questions drawn from a 20-question pool (multiple choice, typed keyword answers, and optional skippable follow-up bonus questions), spins a real multi-turn cash prize wheel (`₱250` minimum up to `₱1,000`), and drops their GCash or Maya details.

Quiz answers are **SHA-256 hashed** before publishing so nobody can read them from the public GitHub repository or browser DevTools.

## Live URLs
- **Gift Page (share with godchildren):** `https://boredlemons.github.io/pamasko-ni-ninong-ry/`
- **Admin Page (bookmark, not linked on the site):** `https://boredlemons.github.io/pamasko-ni-ninong-ry/admin.html`

## Project Files

- `index.html`: Godchild game page (no link to `admin.html`).
- `admin.html`: Separate admin dashboard protected by Firebase Auth.
- `config.js`: Firebase Web App config, event settings, and prize tiers (`₱250` to `₱1,000`).
- `js/questions.public.js`: Auto-generated 20-question pool with SHA-256 hashed answers.
- `questions.private.json`: Local-only plain-text editable questions (gitignored).
- `hash_questions.py`: Zero-dependency script that hashes `questions.private.json` into `js/questions.public.js`.
- `firestore.rules`, `firebase.json`, `.firebaserc`: Local-only Firebase rules & project config (gitignored so your admin email stays private).

## How to Edit or Rephrase Questions

1. Edit `questions.private.json` locally on your computer.
2. Regenerate the hashed public file:
   ```powershell
   python hash_questions.py
   ```
3. Commit and push to GitHub:
   ```powershell
   git add js/questions.public.js
   git commit -m "Update quiz questions"
   git push
   ```

## Local Testing

Serve the folder over HTTP (ES modules require HTTP, not `file://`):

```powershell
python -m http.server 8000
```

## Notes
- **One code, one try**: Each code locks on start and auto-resumes on page refresh (`unused -> in_progress -> quiz_done -> spun -> claimed`).
- **₱1,000 Grand Prize scaling**: Starts at `1%` (`0%` score) up to `12%` (`100%` score), gains `+3%` per answered bonus question (max `+15%`), drops by `0.35x` per prior `₱1,000` winner (down to a `0.5%` sliver), displays winner names on the wheel, and lists every `₱1,000` winner below the wheel and on the admin dashboard.
- **Firebase Authorized Domains**: If Google/Firebase Auth rejects sign-in on GitHub Pages, add `boredlemons.github.io` under Firebase Console > Authentication > Settings > Authorized domains.
