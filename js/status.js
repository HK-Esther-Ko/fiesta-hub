// Your status, like Slack's: an emoji and a few words ("In a meeting"), cleared by itself after a while,
// and Active / Away. Teammates see it next to your name (top bar, Team page, org chart).
import { S, db, h, toast, dbErr, teamById, statusOf, statusLine } from "./core.js";

const PRESETS = [
  ["🗓️","In a meeting","1 hour","60"],
  ["🚌","Commuting","30 minutes","30"],
  ["🤒","Out sick","Today","today"],
  ["🌴","Vacationing","Pick the day you're back","date"],
  ["🏡","Working remotely","Today","today"],
  ["📸","At a shoot","Today","today"],
  ["🎉","At a FIESTA event","Today","today"]
];
const CLEAR = [["","Don't clear"],["30","In 30 minutes"],["60","In 1 hour"],["240","In 4 hours"],["today","Today"],["week","This week"],["date","On a date…"]];
const EMOJIS = ["💬","🗓️","🚌","🤒","🌴","🏡","📸","🎉","✍️","🎬","☕","🍽️","✈️","🎧","🔕","🙌"];
const endOfDay = d => { const x = new Date(d); x.setHours(23, 59, 0, 0); return x; };
function untilFrom(k, date){
  const now = new Date();
  if (!k) return null;
  if (/^\d+$/.test(k)) return new Date(now.getTime() + +k * 60000).toISOString();
  if (k === "today") return endOfDay(now).toISOString();
  if (k === "week"){ const x = endOfDay(now); x.setDate(x.getDate() + (7 - x.getDay()) % 7); return x.toISOString(); }
  return date ? endOfDay(date + "T12:00").toISOString() : null;
}
const saveMe = async patch => { await db.collection("team").doc(S.meId).update(patch); };

export async function setAway(away){
  try{ await saveMe({away}); toast(away ? "You're set as away." : "You're active."); }catch(e){ toast(dbErr(e)); }
}

export function openStatus(){
  const me = teamById(S.meId); if (!me){ toast("Your account isn't linked to a team card yet."); return; }
  const cur = statusOf(me);
  let emoji = cur?.emoji || "💬";
  const dlg = h("dialog",{class:"st-dlg", "aria-label":"Set a status"});
  const emo = h("button",{class:"st-emo", type:"button", "aria-label":"Pick an emoji", onclick:() => { grid.hidden = !grid.hidden; }}, emoji);
  const grid = h("div",{class:"st-grid", hidden:true}, ...EMOJIS.map(e => h("button",{type:"button", onclick:() => { emoji = e; emo.textContent = e; grid.hidden = true; text.focus(); }}, e)));
  const text = h("input",{class:"st-in", placeholder:"What's your status?", maxlength:"80", "aria-label":"Status"}); text.value = cur?.text || "";
  const clear = h("select",{class:"st-sel", "aria-label":"Clear after"}, ...CLEAR.map(([k, l]) => h("option",{value:k}, l)));
  const date = h("input",{type:"date", class:"st-date", "aria-label":"Clear on", hidden:true});
  if (cur?.until){ clear.value = "date"; date.hidden = false; date.value = cur.until.slice(0, 10); }
  clear.onchange = () => { date.hidden = clear.value !== "date"; if (!date.hidden && !date.value) date.focus(); };
  const presets = h("div",{class:"st-presets"}, h("div",{class:"st-k"},"For FIESTA"),
    ...PRESETS.map(([e, t, when, k]) => h("button",{class:"st-p", type:"button", onclick:() => {
      emoji = e; emo.textContent = e; text.value = t; clear.value = k; date.hidden = k !== "date"; showPresets();
      if (k === "date") date.focus(); else saveBtn.focus(); }},
      h("span",{class:"st-pe"}, e), h("b",{}, t), h("span",{}, ` — ${when}`))));
  const showPresets = () => { presets.hidden = !!text.value.trim(); };
  text.oninput = showPresets;
  const close = () => { dlg.close(); dlg.remove(); };
  const saveBtn = h("button",{class:"btn primary", type:"button", onclick:async () => {
    const t = text.value.trim();
    if (!t){ toast("Write a status, or pick one."); text.focus(); return; }
    if (clear.value === "date" && !date.value){ toast("Pick the day it clears."); date.focus(); return; }
    try{ await saveMe({status:{emoji, text:t, until:untilFrom(clear.value, date.value), at:new Date().toISOString()}}); close(); toast(`Status set: ${emoji} ${t}`); }
    catch(e){ toast(dbErr(e)); }
  }}, "Save");
  dlg.append(
    h("div",{class:"st-h"}, h("h2",{},"Set a status"), h("button",{class:"icon-btn", type:"button", "aria-label":"Close", onclick:close}, "✕")),
    h("div",{class:"st-row"}, emo, text), grid,
    presets,
    h("div",{class:"st-clear"}, h("span",{class:"st-k"},"Clear status"), clear, date),
    h("div",{class:"st-foot"},
      cur ? h("button",{class:"btn ghost", type:"button", onclick:async () => { try{ await saveMe({status:null}); close(); toast("Status cleared."); }catch(e){ toast(dbErr(e)); } }}, "Clear status") : h("span"),
      h("span",{class:"st-gap"}), h("button",{class:"btn", type:"button", onclick:close}, "Cancel"), saveBtn));
  dlg.addEventListener("cancel", ev => { ev.preventDefault(); close(); });
  dlg.addEventListener("click", ev => { if (ev.target === dlg) close(); });
  document.body.append(dlg); dlg.showModal(); showPresets(); text.focus();
}
export { statusLine };
