# Hisaab: shared bill splitter

Plain HTML, CSS and JavaScript (no build step) with Firebase for login and the shared database.

| File | Purpose |
|---|---|
| `index.html`, `style.css` | page and design |
| `app.js` | the app: groups, splits, settle-up, login screens, invites |
| `backend.js` | talks to Firebase (or the offline demo backend) |
| `firebase-config.js` | **your** Firebase keys (see SETUP.md) |
| `firestore.rules` | server-side security rules (paste in Firebase console) |
| `privacy.html`, `terms.html` | legal pages (fill in your name and email) |
| `sw.js`, `manifest.webmanifest`, `icons/` | installable app and offline support |
| `tests/rules.test.mjs` | tests for the security rules |

Run locally: `python3 -m http.server 8000`, then open http://localhost:8000
(it must be a server, not a double-click, because the code uses modules).
Without Firebase keys it runs in demo mode: any phone number, OTP `123456`.

Go live: follow **SETUP.md**.
