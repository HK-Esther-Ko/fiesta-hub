// Thin wrapper over Firestore + Firebase Auth.
// app.js talks to `db` with collection()/doc()/onSnapshot()/set()/update(), so the UI code
// does not depend on Firebase's own API shape.
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged,
  sendSignInLinkToEmail, isSignInWithEmailLink, signInWithEmailLink,
  signInWithEmailAndPassword, updatePassword } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore, collection as fsCollection, doc as fsDoc, setDoc, updateDoc, deleteDoc, getDoc, getDocs,
  onSnapshot as fsOnSnapshot, query as fsQuery, orderBy as fsOrderBy, limit as fsLimit, where as fsWhere, FieldPath, writeBatch
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { getStorage, ref as stRef, uploadBytesResumable, getDownloadURL, deleteObject } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-storage.js";
import { getFunctions, httpsCallable } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-functions.js";
import { firebaseConfig, ADMIN_EMAILS } from "./config.js";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const fs = getFirestore(app);
const st = getStorage(app);
const fn = getFunctions(app, "us-central1");
// server functions (functions/index.js); returns the data, throws {code, message} on errors
export const callFn = async (name, data) => (await httpsCallable(fn, name)(data || {})).data;

const wrapDoc = s => ({ id: s.id, exists: s.exists(), data: () => s.data() });
const wrapQuery = s => ({ docs: s.docs.map(wrapDoc), size: s.size, empty: s.empty });
const isPlain = v => v !== null && typeof v === "object" && !Array.isArray(v);

// update() merges nested objects field by field (so {deliv:{a:true}} keeps deliv.b)
function flatten(obj, prefix, out){
  for (const [k, v] of Object.entries(obj)){
    const path = [...prefix, k];
    if (isPlain(v) && Object.keys(v).length) flatten(v, path, out);
    else out.push(new FieldPath(...path), v);
  }
  return out;
}

function docRef(ref){
  return {
    id: ref.id, path: ref.path,
    get: async () => wrapDoc(await getDoc(ref)),
    // set() replaces the whole document; pass {merge:true} to change only the fields given
    set: (data, opts) => setDoc(ref, data, opts || {}),
    update: data => updateDoc(ref, ...flatten(data, [], [])),
    delete: () => deleteDoc(ref),
    onSnapshot: (next, err) => fsOnSnapshot(ref, s => next(wrapDoc(s)), err),
    collection: p => colRef(fsCollection(ref, p))
  };
}
function queryRef(q){
  return {
    orderBy: (f, dir) => queryRef(fsQuery(q, fsOrderBy(f, dir || "asc"))),
    where: (f, op, v) => queryRef(fsQuery(q, fsWhere(f, op, v))),
    limit: n => queryRef(fsQuery(q, fsLimit(n))),
    get: async () => wrapQuery(await getDocs(q)),
    onSnapshot: (next, err) => fsOnSnapshot(q, s => next(wrapQuery(s)), err)
  };
}
function colRef(c){
  return {
    ...queryRef(c), path: c.path,
    doc: id => docRef(id ? fsDoc(c, id) : fsDoc(c)),
    add: async data => { const r = fsDoc(c); await setDoc(r, data); return docRef(r); }
  };
}

// file storage (storage.rules: members only, images < 20 MB, videos < 300 MB, under posts/{postId}/)
// → {url, path}; onProgress gets 0..1
export function uploadFile(path, file, onProgress){
  return new Promise((resolve, reject) => {
    const r = stRef(st, path), task = uploadBytesResumable(r, file, {contentType:file.type, cacheControl:"public,max-age=31536000"});
    task.on("state_changed", s => onProgress && onProgress(s.totalBytes ? s.bytesTransferred / s.totalBytes : 0), reject,
      async () => { try{ resolve({url:await getDownloadURL(r), path}); }catch(e){ reject(e); } });
  });
}
export const removeFile = path => deleteObject(stRef(st, path));

export const db = { collection: p => colRef(fsCollection(fs, p)), doc: p => docRef(fsDoc(fs, p)) };
// delete every message in one chat thread (admins only, per the rules); returns how many went
export async function deleteThread(thread){
  const snap = await getDocs(fsQuery(fsCollection(fs, "messages"), fsWhere("thread", "==", thread)));
  for (let i = 0; i < snap.docs.length; i += 400){
    const b = writeBatch(fs); snap.docs.slice(i, i + 400).forEach(d => b.delete(d.ref)); await b.commit();
  }
  return snap.docs.length;
}

/* ---------- sign-in and access ---------- */
export const onUser = cb => onAuthStateChanged(auth, cb);
export const signIn = () => signInWithPopup(auth, new GoogleAuthProvider());
export const signOutUser = () => signOut(auth);
// email link sign-in, for work addresses that aren't Google accounts: the link comes back to this page
// and finishes there. The address is remembered in this browser so the person isn't asked for it twice.
const LINK_KEY = "hub.linkEmail";
export async function sendEmailLink(email){
  await sendSignInLinkToEmail(auth, email, { url: location.origin + location.pathname, handleCodeInApp: true });
  try{ localStorage.setItem(LINK_KEY, email); }catch(e){}
}
export const isEmailLink = () => isSignInWithEmailLink(auth, location.href);
export const savedLinkEmail = () => { try{ return localStorage.getItem(LINK_KEY) || ""; }catch(e){ return ""; } };
// email + password: the account comes from confirming the email by link; the password is set right after
export const passwordSignIn = (email, pw) => signInWithEmailAndPassword(auth, email, pw);
export const setPassword = pw => updatePassword(auth.currentUser, pw);
export async function finishEmailLink(email){
  await signInWithEmailLink(auth, email, location.href);
  try{ localStorage.removeItem(LINK_KEY); }catch(e){}
  history.replaceState(null, "", location.pathname);
}
export const isBootstrapAdmin = email => !!email && ADMIN_EMAILS.map(x => x.toLowerCase()).includes(email.toLowerCase());

// access: "admin" | "content" | "member"; null = not allowed in
export async function getAccess(email){
  try{
    const s = await getDoc(fsDoc(fs, "allowed", email.toLowerCase()));
    return s.exists() ? (s.data().access || "member") : null;
  }catch(e){ return null; }
}
export const setAccess = (email, patch) => setDoc(fsDoc(fs, "allowed", email.toLowerCase()), patch, { merge: true });
export const removeAccess = email => deleteDoc(fsDoc(fs, "allowed", email.toLowerCase()));

// a copy of everything the team made, in the same shape importData() reads back:
// { "<collection>": { "<doc id>": {...fields} } }. Chats and DMs are left out (they're private).
export const BACKUP_COLS = ["content", "events", "kpis", "newsletters", "linkedin", "tasks", "series", "sops", "team", "edits", "config"];
export async function backupAll(){
  const out = {};
  for (const col of BACKUP_COLS){
    try{ const s = await getDocs(fsCollection(fs, col)); out[col] = Object.fromEntries(s.docs.map(d => [d.id, d.data()])); }
    catch(e){ out[col] = {_error:String(e?.code || e)}; }
  }
  return out;
}

// json: { "<collection path>": { "<doc id>": {...fields} } }
export async function importData(json, onProgress){
  const entries = [];
  for (const [col, docs] of Object.entries(json)) for (const [id, data] of Object.entries(docs)) entries.push([col, id, data]);
  for (let i = 0; i < entries.length; i += 400){
    const b = writeBatch(fs);
    // merge: a patch file only changes the fields it lists (lists like roles are replaced whole)
    for (const [col, id, data] of entries.slice(i, i + 400)) b.set(fsDoc(fs, col, id), data, { merge: true });
    await b.commit();
    if (onProgress) onProgress(Math.min(i + 400, entries.length), entries.length);
  }
  return entries.length;
}
