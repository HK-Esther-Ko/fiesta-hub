// Each person's own Google Calendar and Google Tasks on Home, read only.
// With GCAL_CLIENT_ID set (config.js), Connect uses Google's code sign-in and the server (functions/index.js) keeps a
// lasting key, so the page gets a fresh 1-hour pass by itself: no Refresh, and it works on any computer.
// Without it, a plain Google popup gives a 1-hour pass and the page asks again after that.
// The calendar itself is read straight from Google in this browser; the hub never saves anyone's events.
// S.gcal = {email, events:[{id, title, start, end, allDay, color, cal, link}], tasks:[{id, title, due, link}], at, stale}
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, GoogleAuthProvider, signInWithPopup, setPersistence, inMemoryPersistence } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { firebaseConfig, GCAL_CLIENT_ID } from "../config.js";
import { callFn } from "../firebase.js";
import { S, h, ymd, toast, renderMain, openDrawer, closeDrawer } from "./core.js";

export const GCAL_READY = true;
const SCOPES = ["https://www.googleapis.com/auth/calendar.readonly", "https://www.googleapis.com/auth/tasks.readonly"];
const KEY = () => `hub.gcal.${S.meId || "me"}`;
const read = () => { try{ return JSON.parse(localStorage.getItem(KEY()) || "null"); }catch(e){ return null; } };
const write = v => { try{ v ? localStorage.setItem(KEY(), JSON.stringify(v)) : localStorage.removeItem(KEY()); }catch(e){} };

export const gConnected = () => !!S.gcal;
export const gShowWeek = () => gConnected() && S.gcalWeek !== false;
const dayOf = e => e.allDay ? e.start : ymd(new Date(e.start));
export const gEventsOn = d => (S.gcal?.events || []).filter(e => dayOf(e) === d).sort((a, b) => String(a.start).localeCompare(String(b.start)));
export const gTasks = () => (S.gcal?.tasks || []).slice().sort((a, b) => (a.due || "9").localeCompare(b.due || "9"));
export const gTime = iso => new Date(iso).toLocaleTimeString("en-US", {hour:"numeric", minute:"2-digit"}).replace(":00", "").replace(" ", " ");

const SERVER = !!GCAL_CLIENT_ID;
let gisP = null;
const gis = () => gisP ||= new Promise((ok, no) => { if (window.google?.accounts?.oauth2) return ok();
  const sc = document.createElement("script"); sc.src = "https://accounts.google.com/gsi/client"; sc.async = true; sc.onload = ok; sc.onerror = no; document.head.append(sc); });
// server mode: Google's one-time code goes to the server, which keeps the lasting key and returns the first pass
async function connectServer(){
  try{ await gis(); }catch(e){ toast("Couldn't reach Google. Check the connection and try again."); return; }
  const was = read();
  window.google.accounts.oauth2.initCodeClient({client_id:GCAL_CLIENT_ID, scope:[...SCOPES, "openid", "email"].join(" "), ux_mode:"popup", prompt:"consent",
    ...(was?.email ? {hint:was.email} : {}),
    callback:async r => {
      if (!r.code){ if (r.error && r.error !== "access_denied") toast("Couldn't connect Google Calendar. Try again."); return; }
      try{
        const j = await callFn("gcalConnect", {code:r.code});
        const st = {...(was || {}), token:j.token, exp:Date.now() + (j.expiresIn - 300) * 1e3, email:j.email, server:true};
        write(st); await pull(st, true);
      }catch(e){ toast(e?.message || "Couldn't connect Google Calendar. Try again."); }
    }}).requestCode();
}
// a pass that still works: the kept one, or a fresh one from the server
async function fresh(st){
  if (st?.token && st.exp > Date.now()) return st;
  if (!SERVER) return null;
  try{
    const j = await callFn("gcalToken");
    const n = {...(st || {}), token:j.token, exp:Date.now() + (j.expiresIn - 300) * 1e3, email:j.email || st?.email, server:true};
    write(n); return n;
  }catch(e){
    if (/not-found/.test(e?.code || "")){ write(null); S.gcal = null; renderMain(); }
    return null;
  }
}

let gApp = null;
function gAuth(){
  if (!gApp) gApp = initializeApp(firebaseConfig, "google-calendar");
  const a = getAuth(gApp); setPersistence(a, inMemoryPersistence).catch(() => {});
  return a;
}
// a popup to Google; quick when the account already said yes
export async function connectGoogle(){
  if (SERVER) return connectServer();
  const p = new GoogleAuthProvider(); SCOPES.forEach(s => p.addScope(s));
  const was = read(); p.setCustomParameters(was?.email ? {login_hint:was.email} : {prompt:"select_account"});
  try{
    const res = await signInWithPopup(gAuth(), p), cred = GoogleAuthProvider.credentialFromResult(res);
    if (!cred?.accessToken) throw new Error("no token");
    const st = {...(was || {}), token:cred.accessToken, exp:Date.now() + 55 * 60e3, email:res.user.email};
    write(st); await pull(st, true);
  }catch(e){
    if (!/popup-closed|cancelled-popup/.test(e?.code || "")) toast(e?.code === "auth/popup-blocked" ? "Your browser blocked the Google window. Allow pop-ups for this site and try again." : "Couldn't connect Google Calendar. Try again, and tick both boxes on Google's screen.");
  }
}
export function disconnectGoogle(){ if (SERVER) callFn("gcalDisconnect").catch(() => {}); write(null); S.gcal = null; clearInterval(timer); renderMain(); toast("Google Calendar disconnected."); }

const api = async (tok, url) => {
  const r = await fetch(url, {headers:{Authorization:"Bearer " + tok}});
  if (r.status === 401) throw Object.assign(new Error("expired"), {expired:true});
  if (!r.ok) throw new Error(`Google ${r.status}`);
  return r.json();
};
// this week (Monday to Sunday) from every calendar the person has ticked, and their open tasks
async function pull(st0, loud, retried){
  const st = await fresh(st0);
  if (!st){ stale(); return; }
  const mon = new Date(); mon.setHours(0, 0, 0, 0); mon.setDate(mon.getDate() - (mon.getDay() + 6) % 7);
  const end = new Date(mon); end.setDate(end.getDate() + 7);
  try{
    const cals = ((await api(st.token, "https://www.googleapis.com/calendar/v3/users/me/calendarList?minAccessRole=reader")).items || []);
    st.cals = cals.map(c => ({id:c.id, name:c.summaryOverride || c.summary, color:c.backgroundColor, primary:!!c.primary}));
    const off = new Set(st.off || cals.filter(c => !c.selected && !c.primary).map(c => c.id)); st.off = [...off];
    const events = [];
    for (const c of cals.filter(c => !off.has(c.id)).slice(0, 12)){
      const q = new URLSearchParams({timeMin:mon.toISOString(), timeMax:end.toISOString(), singleEvents:"true", orderBy:"startTime", maxResults:"100"});
      const r = await api(st.token, `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(c.id)}/events?${q}`);
      for (const e of r.items || []){
        if (e.status === "cancelled" || (e.attendees || []).some(a => a.self && a.responseStatus === "declined")) continue;
        events.push({id:c.id + e.id, title:e.summary || "(busy)", allDay:!!e.start?.date, start:e.start?.date || e.start?.dateTime, end:e.end?.date || e.end?.dateTime,
          color:c.backgroundColor || "#4285f4", cal:c.primary ? "" : (c.summaryOverride || c.summary), link:e.htmlLink});
      }
    }
    let tasks = [];
    if (st.tasks !== false){
      const lists = ((await api(st.token, "https://tasks.googleapis.com/tasks/v1/users/@me/lists?maxResults=10")).items || []).slice(0, 5);
      for (const l of lists){
        const r = await api(st.token, `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(l.id)}/tasks?showCompleted=false&showHidden=false&maxResults=50`);
        for (const t of r.items || []) if (t.title?.trim()) tasks.push({id:t.id, title:t.title, due:t.due ? t.due.slice(0, 10) : "", link:t.webViewLink || "https://tasks.google.com"});
      }
    }
    st.data = {events, tasks, at:new Date().toISOString()}; write(st);
    S.gcal = {email:st.email, ...st.data, stale:false}; renderMain();
    if (loud) toast("Google Calendar connected. Only you see it.");
    clearInterval(timer); timer = setInterval(() => { const s = read(); if (s && (SERVER || s.exp > Date.now())) pull(s); else stale(); }, 10 * 60e3);
  }catch(e){
    if (e.expired && SERVER && !retried){ const s = read(); if (s){ s.exp = 0; write(s); return pull(s, loud, true); } }
    if (e.expired) stale(); else if (loud) toast("Couldn't read Google Calendar. Try again in a moment.");
  }
}
let timer = null;
function stale(){ const s = read(); if (!s) return; S.gcal = {email:s.email, ...(s.data || {events:[], tasks:[]}), stale:true}; clearInterval(timer); renderMain(); }

// on Home's first paint: show the last copy straight away, then fetch a fresh one if the token still works
let started = false;
export function initGcal(){
  if (started || !S.meId) return; started = true;
  const s = read();
  if (!s){
    // connected on another computer? ask the server once per visit
    if (SERVER && !sessionStorage.getItem("hub.gcalAsked")){ sessionStorage.setItem("hub.gcalAsked", "1"); fresh(null).then(n => n && pull(n)); }
    return;
  }
  S.gcal = {email:s.email, ...(s.data || {events:[], tasks:[]}), stale:!SERVER && !(s.token && s.exp > Date.now())};
  if (SERVER || !S.gcal.stale) pull(s);
}

// the quiet line at the bottom of My to-do before someone connects
export function connectRow(){
  if (!GCAL_READY || gConnected()) return null;
  try{ if (localStorage.getItem("hub.gcalLater")) return null; }catch(e){}
  const row = h("div",{class:"gc-connect"},
    h("span",{class:"gc-cal", "aria-hidden":"true"}, "31"),
    h("p",{}, h("b",{},"See your own day here"), "Your Google Calendar and Google Tasks next to the hub's. Only you see yours."),
    h("button",{class:"btn sm", type:"button", onclick:connectGoogle},"Connect"),
    h("button",{class:"gc-x", type:"button", "aria-label":"Not now", title:"Not now (connect later from your profile menu)", onclick:() => { try{ localStorage.setItem("hub.gcalLater", "1"); }catch(e){} row.remove(); }},"×"));
  return row;
}
// after an hour Google wants a fresh yes: one quiet line, one click
export const staleRow = () => S.gcal?.stale ? h("button",{class:"gc-stale", type:"button", title:"Google asks again every hour. Click to update.", onclick:connectGoogle},
  `↻ ${S.gcal.at ? gTime(S.gcal.at) : "Update"}`) : null;

// profile menu → Google Calendar: which calendars show, tasks on or off, disconnect
export function openGcalSettings(){
  const s = read();
  if (!s){ connectGoogle(); return; }
  const off = new Set(s.off || []);
  const boxes = (s.cals || []).map(c => { const x = h("input",{type:"checkbox", id:"gc-" + c.id}); x.checked = !off.has(c.id); x.dataset.id = c.id;
    return h("label",{class:"gc-opt", for:x.id}, h("i",{class:"gc-sq", style:`--c:${c.color || "#4285f4"}`}), h("span",{}, c.primary ? `${c.name} (main)` : c.name), x); });
  const tk = h("input",{type:"checkbox", id:"gc-tasks"}); tk.checked = s.tasks !== false;
  openDrawer("Google Calendar", [
    h("p",{class:"small muted", style:"margin:0"}, `Connected as ${s.email}. Only you see this, on this computer. The hub never saves it.`),
    h("div",{class:"form-sec"},"Calendars on Home"), ...boxes,
    h("div",{class:"form-sec"},"To-do"), h("label",{class:"gc-opt", for:"gc-tasks"}, h("span",{},"Google Tasks"), tk),
    h("div",{class:"d-actions"},
      h("button",{class:"btn danger", type:"button", onclick:() => { closeDrawer(); disconnectGoogle(); }},"Disconnect"),
      h("button",{class:"btn primary", type:"button", onclick:async () => {
        const n = read(); if (!n) return closeDrawer();
        n.off = boxes.map(b => b.querySelector("input")).filter(x => !x.checked).map(x => x.dataset.id); n.tasks = tk.checked; write(n); closeDrawer();
        if (n.token && n.exp > Date.now()) pull(n); else connectGoogle();
      }},"Save"))
  ]);
}
