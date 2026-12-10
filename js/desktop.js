// Desktop app and alerts: install the hub as its own app window, and pop a system notification (like Slack)
// for anything new on the bell while the hub isn't the window you're looking at.
// The hub has to be open (it can be minimised or behind other windows); alerts don't arrive while it's closed.
import { S, h, load, save, toast } from "./core.js";

let reg = null, installEvent = null;
const bootAt = Date.now();
export const canAlert = () => "Notification" in window && !!navigator.serviceWorker;
export const alertsOn = () => canAlert() && Notification.permission === "granted";

export function setupDesktop(onOpen){
  if (navigator.serviceWorker){
    navigator.serviceWorker.register("sw.js").then(r => { reg = r; }).catch(e => console.warn(e));
    // a clicked alert asks this window to open its post, request or chat
    navigator.serviceWorker.addEventListener("message", ev => { if (ev.data?.type === "hub-open") onOpen(ev.data.ref); });
  }
  window.addEventListener("beforeinstallprompt", ev => { ev.preventDefault(); installEvent = ev; paintInstall(); });
  window.addEventListener("appinstalled", () => { installEvent = null; paintInstall(); toast("Installed. Open FIESTA Hub from your taskbar or dock."); });
  paintInstall();
}
// "Install desktop app" shows in the profile menu until the hub is installed
export const canInstall = () => !!installEvent && !matchMedia("(display-mode: standalone)").matches;
export async function installApp(){ if (!installEvent) return; installEvent.prompt(); await installEvent.userChoice.catch(() => null); installEvent = null; paintInstall(); }
function paintInstall(){
  const slot = document.getElementById("install-slot"); if (!slot) return;
  const standalone = matchMedia("(display-mode: standalone)").matches;
  slot.replaceChildren(installEvent && !standalone ? h("button",{class:"nav-item", type:"button", onclick:async () => {
    installEvent.prompt(); await installEvent.userChoice.catch(() => null); installEvent = null; paintInstall();
  }}, h("span",{class:"ic", "aria-hidden":"true"}, "⬇"), "Install desktop app") : "");
}
export async function turnOnAlerts(){
  if (!canAlert()){ toast("This browser can't show desktop alerts."); return false; }
  const p = await Notification.requestPermission();
  if (p === "granted"){ toast("Desktop alerts are on."); return true; }
  toast(p === "denied" ? "Alerts are blocked. Allow notifications for this site in the browser's site settings." : "Alerts stay off for now.");
  return false;
}

// the bell's items carry a key; anything not seen before (per person, per browser) becomes an alert
const keyOf = x => x.key || `r:${x.at}:${x.label}`;
export function alertNew(items){
  if (!S.meId) return;
  const store = "hub.alerted." + S.meId, prev = load(store);
  const keys = items.map(keyOf);
  save(store, JSON.stringify(keys.slice(-300)));
  // first run in this browser, or the first seconds after opening while data streams in: remember what's there
  // without a burst of alerts
  if (prev == null || Date.now() - bootAt < 8000 || !alertsOn() || !reg) return;
  let seen; try{ seen = new Set(JSON.parse(prev)); }catch(e){ seen = new Set(); }
  const fresh = items.filter(x => !seen.has(keyOf(x)));
  if (!fresh.length || (document.visibilityState === "visible" && document.hasFocus())) return;
  for (const x of fresh.slice(0, 5))
    reg.showNotification(x.label, {body:x.text.length > 140 ? x.text.slice(0, 140) + "…" : x.text, tag:keyOf(x), icon:"assets/icon-192.png", badge:"assets/icon-192.png", data:x.ref || null});
}

// a sample alert, five seconds after asking, so you can switch to another window first and see it arrive
export function testAlert(){
  if (!alertsOn() || !reg){ toast("Turn on desktop alerts first."); return; }
  toast("A test alert arrives in 5 seconds. Switch to another window to see it like a real one.");
  setTimeout(() => reg.showNotification("New post on Instagram", {body:"Test: this is what an alert from the FIESTA Hub looks like.", tag:"hub-test", icon:"assets/icon-192.png", badge:"assets/icon-192.png"}), 5000);
}
