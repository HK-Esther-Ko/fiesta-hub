// FIESTA Media Hub server: keeps each person's Google Calendar connected without asking again every hour.
// When someone presses Connect, Google gives a one-time code; gcalConnect swaps it for a long-lived key
// (refresh token) and keeps it in Firestore gcalTokens/{uid}, which the app can never read (firestore.rules).
// gcalToken then hands that person a fresh 1-hour pass whenever their page needs one.
// Cost guards: one instance at most, small memory, and each person can ask only a few times a minute.
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { defineSecret, defineString } = require("firebase-functions/params");
const { initializeApp } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");

initializeApp();
const db = getFirestore();
const CLIENT_SECRET = defineSecret("GCAL_CLIENT_SECRET");
const CLIENT_ID = defineString("GCAL_CLIENT_ID");
const OPTS = { region: "us-central1", maxInstances: 1, memory: "256MiB", timeoutSeconds: 20, secrets: [CLIENT_SECRET] };
const ADMINS = ["rhdptmej0102@gmail.com"]; // same as config.js and firestore.rules

// only signed-in team members (the same check as firestore.rules)
async function member(req){
  const a = req.auth;
  if (!a || !a.token.email || a.token.email_verified !== true) throw new HttpsError("unauthenticated", "Sign in first.");
  const email = a.token.email.toLowerCase();
  if (!ADMINS.includes(email) && !(await db.doc(`allowed/${email}`).get()).exists) throw new HttpsError("permission-denied", "Not on the team.");
  return a.uid;
}
// at most 6 calls a minute per person, so a broken page can't run up a bill
async function limit(ref){
  const now = Date.now();
  await db.runTransaction(async t => {
    const d = (await t.get(ref)).data() || {};
    const calls = (d.calls || []).filter(x => now - x < 60e3);
    if (calls.length >= 6) throw new HttpsError("resource-exhausted", "Too many requests. Try again in a minute.");
    t.set(ref, { calls: [...calls, now] }, { merge: true });
  });
}
async function google(params){
  const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: CLIENT_ID.value(), client_secret: CLIENT_SECRET.value(), ...params }) });
  const j = await r.json();
  if (!r.ok) { const e = new Error(j.error || "google"); e.code = j.error; throw e; }
  return j;
}
const emailOf = idToken => { try { return JSON.parse(Buffer.from(idToken.split(".")[1], "base64url").toString()).email || ""; } catch (e) { return ""; } };

// Connect: swap Google's one-time code for the long-lived key, keep it, return the first pass
exports.gcalConnect = onCall(OPTS, async req => {
  const uid = await member(req), ref = db.doc(`gcalTokens/${uid}`);
  await limit(ref);
  const code = String(req.data?.code || "");
  if (!code) throw new HttpsError("invalid-argument", "No code.");
  let j;
  try { j = await google({ code, grant_type: "authorization_code", redirect_uri: "postmessage" }); }
  catch (e) { throw new HttpsError("failed-precondition", "Google didn't accept the sign-in. Try Connect again."); }
  const email = emailOf(j.id_token || "");
  const keep = { email, at: new Date().toISOString() };
  if (j.refresh_token) keep.refresh = j.refresh_token;
  await ref.set(keep, { merge: true });
  if (!j.refresh_token && !(await ref.get()).data()?.refresh) throw new HttpsError("failed-precondition", "Google didn't give a lasting key. Press Connect again.");
  return { token: j.access_token, expiresIn: j.expires_in, email };
});

// a fresh 1-hour pass from the kept key
exports.gcalToken = onCall(OPTS, async req => {
  const uid = await member(req), ref = db.doc(`gcalTokens/${uid}`);
  const d = (await ref.get()).data();
  if (!d?.refresh) throw new HttpsError("not-found", "Not connected.");
  await limit(ref);
  try {
    const j = await google({ refresh_token: d.refresh, grant_type: "refresh_token" });
    return { token: j.access_token, expiresIn: j.expires_in, email: d.email || "" };
  } catch (e) {
    // the person removed access in their Google account, or the key expired: forget it
    if (e.code === "invalid_grant") { await ref.delete(); throw new HttpsError("not-found", "Google access was removed. Connect again."); }
    throw new HttpsError("unavailable", "Google didn't answer. Try again in a moment.");
  }
});

// Disconnect: tell Google to cancel the key, then delete it
exports.gcalDisconnect = onCall(OPTS, async req => {
  const uid = await member(req), ref = db.doc(`gcalTokens/${uid}`);
  const d = (await ref.get()).data();
  if (d?.refresh) { try { await fetch("https://oauth2.googleapis.com/revoke?token=" + encodeURIComponent(d.refresh), { method: "POST" }); } catch (e) {} }
  await ref.delete();
  return { ok: true };
});
