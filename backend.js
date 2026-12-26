/* =========================================================
   Hisaab backend layer.
   - "firebase" mode: real login + shared cloud database (when firebase-config.js is filled in)
   - "demo" mode: everything stays on this device, with fake phone login (OTP is always 123456).
     It follows the same permission rules as firestore.rules, so it is safe to try things out.
   The rest of the app only talks to the object exported here.
   ========================================================= */
import { firebaseConfig } from './firebase-config.js';

const FB_VERSION = '10.12.2';
const configured = firebaseConfig && firebaseConfig.apiKey && !firebaseConfig.apiKey.startsWith('PASTE_');

/* ---- Firestore cannot store arrays inside arrays, so [[id, cents]] is saved as {id: cents} ---- */
const clean = o => JSON.parse(JSON.stringify(o));
const pack = e => {
  const o = clean(e);
  delete o.id;
  if (Array.isArray(o.payers)) o.payers = Object.fromEntries(o.payers);
  if (Array.isArray(o.shares)) o.shares = Object.fromEntries(o.shares);
  return o;
};
const unpack = (id, d) => ({
  ...d, id,
  payers: d.payers ? Object.entries(d.payers) : undefined,
  shares: d.shares ? Object.entries(d.shares) : undefined,
});
const rid = (n = 20) => {
  const a = new Uint8Array(n); crypto.getRandomValues(a);
  const abc = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return [...a].map(x => abc[x % abc.length]).join('');
};
/* Join codes: 8 letters/digits (no 0/O/1/I/L), shown as XXXX-XXXX */
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const newCode = () => { const a = new Uint8Array(8); crypto.getRandomValues(a); return [...a].map(x => CODE_CHARS[x % CODE_CHARS.length]).join(''); };
export const normCode = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
export const showCode = c => c && c.length === 8 ? c.slice(0, 4) + '-' + c.slice(4) : (c || '');
const denied = () => Object.assign(new Error('You do not have permission to do that.'), { code: 'permission-denied' });

/* =========================================================
   DEMO backend (localStorage)
   ========================================================= */
function demoBackend() {
  const KEY = 'hisaab.demo.v1';
  const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
  const db0 = () => { const d = read(); d.users ||= {}; d.groups ||= {}; d.expenses ||= {}; d.codes ||= {}; return d; };
  const write = d => { localStorage.setItem(KEY, JSON.stringify(d)); ping(); };
  const subs = new Set();
  const ping = () => subs.forEach(f => f());
  window.addEventListener('storage', e => { if (e.key === KEY) ping(); });
  let authCb = null;
  const uidNow = () => db0().session || null;
  const userObj = uid => {
    if (!uid) return null;
    const u = db0().users[uid] || {};
    return { uid, name: u.name || '', phone: u.phone || '', email: u.email || '', guest: !!u.guest };
  };
  const emit = () => authCb && authCb(userObj(uidNow()));
  const needAuth = () => { const u = uidNow(); if (!u) throw denied(); return u; };
  const isMember = (g, u) => g && g.memberUids.includes(u);
  const watch = (fn) => { subs.add(fn); fn(); return () => subs.delete(fn); };

  return {
    mode: 'demo',
    async init() {},
    onAuth(cb) { authCb = cb; setTimeout(emit, 0); },
    async startPhone(e164) {
      return { async confirm(code) {
        if (code !== '123456') throw Object.assign(new Error('Wrong code'), { code: 'auth/invalid-verification-code' });
        const uid = 'ph_' + e164.replace(/\D/g, '');
        const d = db0(); d.users[uid] ||= { phone: e164 }; d.session = uid; write(d); emit();
      } };
    },
    async signInGoogle() {
      const d = db0(); d.users.g_demo ||= { name: 'Demo Google User', email: 'demo@example.com' }; d.session = 'g_demo'; write(d); emit();
    },
    async signUpEmail({ name, email, password }) {
      const d = db0(); const em = String(email).trim().toLowerCase();
      if (Object.values(d.users).some(u => u.email === em && u.pw)) throw Object.assign(new Error('exists'), { code: 'auth/email-already-in-use' });
      const uid = 'em_' + rid(8); d.users[uid] = { name, email: em, pw: password }; d.session = uid; write(d); emit();
    },
    async signInEmail({ email, password }) {
      const d = db0(); const em = String(email).trim().toLowerCase();
      const hit = Object.entries(d.users).find(([, u]) => u.email === em && u.pw === password);
      if (!hit) throw Object.assign(new Error('bad'), { code: 'auth/invalid-credential' });
      d.session = hit[0]; write(d); emit();
    },
    async resetPassword() {},
    async signInGuest() { const uid = 'guest_' + rid(8); const d = db0(); d.users[uid] = { guest: true }; d.session = uid; write(d); emit(); },
    async upgradeEmail({ name, email, password }) {
      const u = needAuth(); const d = db0(); const em = String(email).trim().toLowerCase();
      if (Object.values(d.users).some(x => x.email === em && x.pw)) throw Object.assign(new Error('exists'), { code: 'auth/email-already-in-use' });
      d.users[u] = { ...d.users[u], name: name || d.users[u].name, email: em, pw: password, guest: false }; write(d); emit();
    },
    async upgradeGoogle() { const u = needAuth(); const d = db0(); d.users[u] = { ...d.users[u], name: d.users[u].name || 'Demo Google User', email: 'demo@example.com', guest: false }; write(d); emit(); },
    async signOut() { const d = db0(); d.session = null; write(d); emit(); },
    async saveProfile(uid, p) { const d = db0(); d.users[uid] = { ...d.users[uid], ...p }; write(d); emit(); },
    async deleteAccount() {
      const u = needAuth(); const d = db0();
      if (Object.values(d.groups).some(g => g.ownerUid === u && !g.deleting)) throw Object.assign(new Error('owns-groups'), { code: 'owns-groups' });
      delete d.users[u]; d.session = null; write(d); emit();
    },
    watchGroups(uid, cb) {
      return watch(() => cb(Object.entries(db0().groups).filter(([, g]) => isMember(g, uid) && !g.deleting).map(([id, g]) => ({ id, ...g }))));
    },
    watchExpenses(gid, cb) {
      return watch(() => { const x = db0().expenses[gid] || {}; cb(Object.entries(x).map(([id, e]) => unpack(id, e))); });
    },
    async getGroup(gid) { needAuth(); const g = db0().groups[gid]; return g && !g.deleting ? { id: gid, ...g } : null; },
    async createGroup(g) {
      const u = needAuth(); const d = db0(); const id = rid();
      if (d.users[u]?.guest) throw denied();
      let code = newCode(); while (d.codes[code]) code = newCode();
      d.groups[id] = clean({ ...g, code, ownerUid: u, memberUids: [u], created: Date.now() }); d.codes[code] = { gid: id, ownerUid: u }; write(d); return id;
    },
    async findGroupByCode(code) { needAuth(); return (db0().codes[code] || {}).gid || null; },
    async regenCode(gid) {
      const u = needAuth(); const d = db0(); const g = d.groups[gid];
      if (!g || g.ownerUid !== u) throw denied();
      let code = newCode(); while (d.codes[code]) code = newCode();
      delete d.codes[g.code]; d.codes[code] = { gid, ownerUid: u }; g.code = code; write(d); return code;
    },
    async updateGroup(gid, patch) {
      const u = needAuth(); const d = db0(); const g = d.groups[gid]; if (!g) throw denied();
      const keys = Object.keys(patch), owner = g.ownerUid === u, member = isMember(g, u);
      const only = allowed => keys.every(k => allowed.includes(k));
      let ok = false;
      if (member && only(['members'])) ok = true;
      else if (owner && only(['members', 'name', 'currency', 'deleting', 'code'])) ok = true;
      else if (owner && only(['memberUids', 'members']) && patch.memberUids.every(x => g.memberUids.includes(x)) && patch.memberUids.includes(u)) ok = true;
      else if (member && !owner && only(['memberUids', 'members']) && JSON.stringify(patch.memberUids) === JSON.stringify(g.memberUids.filter(x => x !== u))) ok = true;
      else if (!member && only(['memberUids', 'members']) && JSON.stringify(patch.memberUids) === JSON.stringify([...g.memberUids, u])) ok = true;
      if (!ok) throw denied();
      d.groups[gid] = { ...g, ...clean(patch) }; write(d);
    },
    async deleteGroup(gid) {
      const u = needAuth(); const d = db0(); const g = d.groups[gid];
      if (!g || g.ownerUid !== u) throw denied();
      delete d.codes[g.code]; delete d.groups[gid]; delete d.expenses[gid]; write(d);
    },
    async saveExpense(gid, e) {
      const u = needAuth(); const d = db0(); const g = d.groups[gid];
      if (!isMember(g, u)) throw denied();
      const old = (d.expenses[gid] || {})[e.id];
      if (e.createdBy !== u || (old && old.createdBy !== u) || !(Number.isInteger(e.amount) && e.amount > 0)) throw denied();
      (d.expenses[gid] ||= {})[e.id] = pack(e); write(d);
    },
    async deleteExpense(gid, eid) {
      const u = needAuth(); const d = db0(); const old = (d.expenses[gid] || {})[eid];
      if (!old || old.createdBy !== u) throw denied();
      delete d.expenses[gid][eid]; write(d);
    },
  };
}

/* =========================================================
   FIREBASE backend
   ========================================================= */
async function firebaseBackend() {
  const base = `https://www.gstatic.com/firebasejs/${FB_VERSION}/`;
  const [{ initializeApp }, A, F] = await Promise.all([
    import(base + 'firebase-app.js'), import(base + 'firebase-auth.js'), import(base + 'firebase-firestore.js'),
  ]);
  const app = initializeApp(firebaseConfig);
  const auth = A.getAuth(app);
  auth.useDeviceLanguage();
  let db;
  try {
    const dbId = firebaseConfig.databaseId || '(default)'; // set databaseId in firebase-config.js if your Firestore database is not named "(default)"
    db = F.initializeFirestore(app, { localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }) }, dbId);
  } catch { db = F.getFirestore(app, firebaseConfig.databaseId || '(default)'); }
  let verifier = null, authCb = null, signupName = null;
  async function emitUser(fb) {
    if (!authCb) return;
    if (!fb) return authCb(null);
    let name = signupName || fb.displayName || '';
    try { const s = await F.getDoc(F.doc(db, 'users', fb.uid)); if (s.exists() && s.data().name) name = s.data().name; } catch { /* offline */ }
    authCb({ uid: fb.uid, name, phone: fb.phoneNumber || '', email: fb.email || '', guest: fb.isAnonymous });
  }

  return {
    mode: 'firebase',
    async init() { await auth.authStateReady?.(); },
    onAuth(cb) {
      authCb = cb;
      A.onAuthStateChanged(auth, fb => emitUser(fb));
    },
    async signUpEmail({ name, email, password }) {
      signupName = name;
      try {
        const c = await A.createUserWithEmailAndPassword(auth, email.trim(), password);
        await this.saveProfile(c.user.uid, { name });
      } finally { signupName = null; }
    },
    async signInEmail({ email, password }) { await A.signInWithEmailAndPassword(auth, email.trim(), password); },
    async resetPassword(email) { await A.sendPasswordResetEmail(auth, email.trim()); },
    async signInGuest() { await A.signInAnonymously(auth); },
    // Turn the current guest into a real account (keeps all their groups and expenses)
    async upgradeEmail({ name, email, password }) {
      const fb = auth.currentUser;
      await A.linkWithCredential(fb, A.EmailAuthProvider.credential(email.trim(), password));
      await this.saveProfile(fb.uid, { name: name || undefined });
      await emitUser(auth.currentUser);
    },
    async upgradeGoogle() {
      const fb = auth.currentUser;
      await A.linkWithPopup(fb, new A.GoogleAuthProvider());
      await this.saveProfile(fb.uid, { name: fb.displayName || undefined });
      await emitUser(auth.currentUser);
    },
    async startPhone(e164, containerId) {
      if (verifier) { try { verifier.clear(); } catch { /* ignore */ } verifier = null; }
      const el = document.getElementById(containerId);
      el.innerHTML = '';
      verifier = new A.RecaptchaVerifier(auth, el, { size: 'invisible' });
      return A.signInWithPhoneNumber(auth, e164, verifier);
    },
    async signInGoogle() {
      const p = new A.GoogleAuthProvider();
      try { await A.signInWithPopup(auth, p); }
      catch (e) {
        if (['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment'].includes(e.code)) return A.signInWithRedirect(auth, p);
        throw e;
      }
    },
    async signOut() { await A.signOut(auth); },
    async saveProfile(uid, p) {
      const fb = auth.currentUser;
      await F.setDoc(F.doc(db, 'users', uid), clean({ name: p.name || signupName || undefined, phone: fb?.phoneNumber || '', email: fb?.email || '', updated: Date.now() }), { merge: true });
    },
    async deleteAccount() {
      const fb = auth.currentUser;
      const owned = await F.getDocs(F.query(F.collection(db, 'groups'), F.where('ownerUid', '==', fb.uid)));
      if (owned.docs.some(d => !d.data().deleting)) throw Object.assign(new Error('owns-groups'), { code: 'owns-groups' });
      await F.deleteDoc(F.doc(db, 'users', fb.uid));
      await A.deleteUser(fb); // may throw auth/requires-recent-login
    },
    watchGroups(uid, cb) {
      const q = F.query(F.collection(db, 'groups'), F.where('memberUids', 'array-contains', uid));
      return F.onSnapshot(q, s => cb(s.docs.map(d => ({ id: d.id, ...d.data() })).filter(g => !g.deleting)), () => cb(null));
    },
    watchExpenses(gid, cb) {
      return F.onSnapshot(F.collection(db, 'groups', gid, 'expenses'), s => cb(s.docs.map(d => unpack(d.id, d.data()))), () => cb(null));
    },
    async getGroup(gid) {
      const s = await F.getDoc(F.doc(db, 'groups', gid));
      return s.exists() && !s.data().deleting ? { id: s.id, ...s.data() } : null;
    },
    async createGroup(g) {
      const uid = auth.currentUser.uid, self = this;
      for (let i = 0; ; i++) {
        const code = newCode(), ref = F.doc(F.collection(db, 'groups'));
        const b = F.writeBatch(db);
        b.set(ref, clean({ ...g, code, ownerUid: uid, memberUids: [uid], created: Date.now() }));
        b.set(F.doc(db, 'codes', code), { gid: ref.id, ownerUid: uid });
        const done = b.commit().then(() => 'ok', e => e);
        // The server can be slow to answer; the group is already saved locally, so don't keep the screen waiting.
        const r = await Promise.race([done, new Promise(res => setTimeout(() => res('slow'), 2500))]);
        if (r === 'ok') return ref.id;
        if (r === 'slow') { done.then(x => { if (x !== 'ok' && self.onLateError) self.onLateError(x); }); return ref.id; }
        if (i >= 5 || r.code !== 'permission-denied') throw r; // code already taken: try another
      }
    },
    async findGroupByCode(code) {
      const s = await F.getDoc(F.doc(db, 'codes', code));
      return s.exists() ? s.data().gid : null;
    },
    async regenCode(gid, oldCode) {
      const uid = auth.currentUser.uid;
      for (let i = 0; ; i++) {
        const code = newCode(), b = F.writeBatch(db);
        if (oldCode) b.delete(F.doc(db, 'codes', oldCode));
        b.set(F.doc(db, 'codes', code), { gid, ownerUid: uid });
        b.update(F.doc(db, 'groups', gid), { code });
        try { await b.commit(); return code; }
        catch (e) { if (i >= 5 || e.code !== 'permission-denied') throw e; }
      }
    },
    async updateGroup(gid, patch) { await F.updateDoc(F.doc(db, 'groups', gid), clean(patch)); },
    async deleteGroup(gid) {
      const gref = F.doc(db, 'groups', gid);
      await F.updateDoc(gref, { deleting: true });
      const snap = await F.getDocs(F.collection(db, 'groups', gid, 'expenses'));
      for (let i = 0; i < snap.docs.length; i += 400) {
        const b = F.writeBatch(db);
        snap.docs.slice(i, i + 400).forEach(d => b.delete(d.ref));
        await b.commit();
      }
      const code = (await F.getDoc(gref)).data()?.code;
      const last = F.writeBatch(db);
      if (code) last.delete(F.doc(db, 'codes', code));
      last.delete(gref);
      await last.commit();
    },
    async saveExpense(gid, e) { await F.setDoc(F.doc(db, 'groups', gid, 'expenses', e.id), pack(e)); },
    async deleteExpense(gid, eid) { await F.deleteDoc(F.doc(db, 'groups', gid, 'expenses', eid)); },
  };
}

export async function createBackend() {
  if (configured) {
    // Never silently fall back to demo mode in production: people would think their data is saved.
    const b = await firebaseBackend(); await b.init(); return b;
  }
  const b = demoBackend(); await b.init(); return b;
}
export { rid };
