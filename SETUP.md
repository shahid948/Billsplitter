# Hisaab: go-live setup (about 30 minutes, free to start)

Until you finish this, the app runs in **demo mode** (data only on one device, OTP is always `123456`).
After this, people log in for real and groups are shared live between phones.

## 1. Create the Firebase project
1. Open https://console.firebase.google.com and sign in with Google.
2. **Add project** → name it `hisaab` → turn **Google Analytics OFF** → Create.

## 2. Turn on login
1. **Build → Authentication → Get started → Sign-in method.**
2. Enable **Google** (choose your email as support email) → Save.
3. Enable **Phone** → Save.
4. **Authentication → Settings → Authorized domains → Add domain:**
   `billsplitterz.netlify.app` (and your own domain later). `localhost` is already there.
5. Phone login, testing: on the **Phone** provider, open **Phone numbers for testing**, add your own number with a code like `123456`. These cost nothing.

## 3. Create the database and the rules
1. **Build → Firestore Database → Create database** → location **asia-south1 (Mumbai)** → **Production mode**.
2. Open the **Rules** tab, delete everything, paste the whole content of **`firestore.rules`** from this folder → **Publish**.

   The rules are what stop people deleting each other's expenses. Do not skip this step.

## 4. Connect the website to Firebase
1. **Project settings (gear icon) → Your apps → Web (`</>`)** → nickname `hisaab` → Register app.
2. Copy the `firebaseConfig` values into **`firebase-config.js`**, replacing the `PASTE_...` values.
3. In the same file set `siteUrl` to your address, for example `"https://billsplitterz.netlify.app"`.
   (The config values are not secret. The rules protect your data.)
4. Open **`privacy.html`** and **`terms.html`** and replace `YOUR NAME` and `YOUR-EMAIL@example.com`.

## 5. Publish the update
```bash
cd ~/Downloads/hisaab        # the folder with the new files
git add .
git commit -m "Login, shared groups, cloud database"
git push
```
Netlify updates in about 30 seconds. On a phone, refresh twice.

## 6. Test with two phones
1. Phone A: log in, **Create group**, then on the People tab copy the code.
2. Phone B: log in, tap **Join a group**, type the code, choose your name, join.
3. Add an expense on each phone. Both should see both. Try deleting the other person's expense: it must not be possible.

## Real SMS costs money
- Google lists **about US$0.07 (about ₹6) per SMS in India after the first 10 per day** ([pricing](https://cloud.google.com/identity-platform/pricing)). Sending real SMS to the public usually needs billing (the Blaze plan with a card) switched on. Check the Authentication page in your console for the current rules.
- Protect yourself: **Google Cloud Console → Billing → Budgets & alerts** (set ₹500, say), and in **Authentication → Settings → SMS region policy** allow **India only**.
- **Google sign-in is free and unlimited.** Many apps launch with Google first and add phone later.

## What each person can do (enforced on the server)
| Action | Any member | Group creator |
|---|---|---|
| See all expenses, add expenses | yes | yes |
| Edit or delete **their own** expenses | yes | yes |
| Edit or delete **someone else's** expense | **no** | **no** |
| Add or rename not-yet-joined names | yes | yes |
| Rename group, change currency, remove people, delete group | no | yes |
| Leave the group | yes | no (delete it instead) |

## Good to know
- **Group code = key.** Anyone who has a group's 8-character code (like K7QM-4XPD) can join it. If a code leaks, the creator taps **People → New code** and the old code stops working. People already in the group stay in.
- **Old offline groups**: when someone who used the old version logs in, the welcome page offers "Move my old groups to my account" (a backup file downloads first).
- **Account deletion** is built in (tap your initial at the top). Google Play requires this.
- **Updating later:** edit files, bump `VERSION` in `sw.js` (for example `hisaab-v5`), then `git push`.

## Optional: test the rules yourself
Needs Java 21+ and Node:
```bash
npm i firebase-tools @firebase/rules-unit-testing firebase
npx firebase emulators:exec --only firestore --project demo-hisaab "node tests/rules.test.mjs"
```
It runs about 35 checks (for example "owner cannot delete another member's expense"). I could not run this inside my own sandbox because it could not download the emulator, so please run it once.

## Costs at a glance
Firebase free tier covers roughly 50,000 reads and 20,000 writes per day. That is thousands of users for a bill splitter. Hosting on Netlify is free. SMS is the only real cost, as above.
