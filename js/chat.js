// Team chat: one team channel, direct messages, small group chats, and per-post threads.
// Opens as a floating panel (bottom right) instead of a full page.
import { S, db, h, icon, avatar, isAdmin, nameOf, teamById, teamSorted, relTime, toast, dbErr, load, save, openDrawer, closeDrawer, field, input, parse, taskOwners, daysUntil } from "./core.js";
import { openTask, duePill, notify } from "./requests.js";
import { deleteThread } from "../firebase.js";

const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export const dmThread = (a, b) => "dm:" + [a, b].sort().join("|");
export function threadTitle(t){
  if (t === "general") return "Team";
  if (t.startsWith("dm:")){ const other = t.slice(3).split("|").find(x => x !== S.meId); return nameOf(other); }
  if (t.startsWith("g:")) return S.chats.find(c => "g:" + c.id === t)?.name || "Group";
  return S.content.find(c => c.id === t)?.title || "Post";
}
const canSee = t => t === "general" || !(t.startsWith("dm:") || t.startsWith("g:")) ||
  (t.startsWith("dm:") ? t.slice(3).split("|").includes(S.meId) : (S.chats.find(c => "g:" + c.id === t)?.members || []).includes(S.meId));
export function extractMentions(text){
  return S.team.filter(t => t.name && new RegExp("@" + escRe(t.name) + "(?![\\w])", "i").test(text)).map(t => t.id);
}
function richText(text){
  const names = S.team.map(t => t.name).filter(Boolean).sort((a, b) => b.length - a.length);
  if (!names.length) return [text];
  const re = new RegExp("(@(?:" + names.map(escRe).join("|") + "))(?![\\w])", "gi");
  const out = []; let last = 0, m;
  while ((m = re.exec(text))){ out.push(text.slice(last, m.index), h("span",{class:"mention"}, m[1])); last = m.index + m[1].length; }
  out.push(text.slice(last)); return out;
}
export const seenKey = t => "hub.seen." + S.meId + "." + t;
export function unreadIn(t){ const seen = load(seenKey(t)) || ""; return S.messages.filter(m => m.thread === t && m.authorId !== S.meId && m.createdAt > seen).length; }
export function unreadTotal(){
  if (!S.meId) return 0;
  const threads = new Set(S.messages.filter(m => m.thread.startsWith("dm:") || m.thread.startsWith("g:") || m.thread === "general").map(m => m.thread));
  let n = 0; for (const t of threads) if (canSee(t)) n += unreadIn(t);
  return n;
}
function markSeen(t){ const last = S.messages.filter(m => m.thread === t).pop(); if (last) save(seenKey(t), last.createdAt); }

// a request sent from chat shows as a card in the thread; it opens the request itself
function requestCard(id){
  const t = S.tasks.find(x => x.id === id);
  if (!t) return h("div",{class:"msg-req gone"},"Request removed");
  const owners = taskOwners(t), canTick = owners.includes(S.meId) || isAdmin();
  const tick = canTick ? h("button",{class:"rq-tick" + (t.done ? " on" : ""), type:"button", "aria-pressed":String(!!t.done), title:t.done ? "Mark not done" : "Mark done",
    onclick:async e => { e.stopPropagation(); const done = !t.done;
      try{ await db.collection("tasks").doc(id).update({done, status:done ? "done" : "todo", doneAt:done ? new Date().toISOString() : null}); }catch(err){ toast(dbErr(err)); } }}, t.done ? "✓ Done" : "Mark done") : null;
  return h("div",{class:"msg-req" + (t.done ? " done" : "")},
    h("button",{class:"msg-req-b", type:"button", onclick:() => openTask(id)},
      h("span",{class:"lbl"}, "Request", h("span",{class:"muted"}, ` · for ${owners.map(x => (nameOf(x) || "").split(/\s+/)[0]).join(", ") || "—"}`)),
      h("b",{}, t.text), h("span",{class:"msg-req-m"}, t.due && (t.done || daysUntil(t.due) > 3) ? h("span",{class:"pill"}, "Due " + parse(t.due).toLocaleDateString("en-US",{weekday:"short", month:"short", day:"numeric"})) : duePill(t))),
    tick);
}
// one to-do from a line of text: the @names say who it's for and come out of the text
async function addTodo(line, ownerIds, due, thread, post){
  const what = S.team.reduce((s, m) => m.name ? s.replace(new RegExp("@" + escRe(m.name), "gi"), "") : s, line).replace(/\s+/g, " ").trim() || line;
  const data = {text:what.slice(0, 200), ownerIds, ownerId:ownerIds[0] || "", due:due || "", priority:"Medium", status:"todo", done:false, postId:post?.id || "", link:"", notes:""};
  const ref = await db.collection("tasks").add({...data, thread, createdBy:S.meId, createdAt:new Date().toISOString()});
  notify(ownerIds.filter(x => x !== S.meId), data, false);
  return ref.id;
}
const tickTask = async (t, e) => { e.stopPropagation(); const done = !t.done;
  try{ await db.collection("tasks").doc(t.id).update({done, status:done ? "done" : "todo", doneAt:done ? new Date().toISOString() : null}); }catch(err){ toast(dbErr(err)); } };
// a to-do list sent from chat: one card, a line per to-do, each person ticks their own; anyone who can edit adds a line
function listCard(m){
  const items = (m.taskIds || []).map(id => S.tasks.find(t => t.id === id)).filter(Boolean), done = items.filter(t => t.done).length;
  const row = t => { const owners = taskOwners(t), can = owners.includes(S.meId) || isAdmin();
    return h("div",{class:"lc-row" + (t.done ? " done" : "")},
      h("button",{class:"lc-box" + (t.done ? " on" : ""), type:"button", disabled:!can, "aria-pressed":String(!!t.done), "aria-label":t.done ? "Mark not done" : "Mark done", onclick:e => tickTask(t, e)}, t.done ? "✓" : ""),
      h("button",{class:"lc-t", type:"button", onclick:() => openTask(t.id)}, h("span",{}, t.text),
        h("span",{class:"lc-m"}, owners.length ? owners.map(x => h("span",{class:"mention"}, "@" + (nameOf(x) || "").split(/\s+/)[0])) : h("span",{class:"muted"},"no one yet"),
          t.due ? (t.done || daysUntil(t.due) > 3 ? h("span",{class:"pill"}, parse(t.due).toLocaleDateString("en-US",{month:"short", day:"numeric"})) : duePill(t)) : null))); };
  let add = null;
  if (isAdmin()){
    add = h("input",{class:"lc-add", placeholder:"+ Add a to-do: @who what", "aria-label":"Add a to-do"});
    add.addEventListener("keydown", async e => { if (e.key !== "Enter" || e.isComposing) return; e.preventDefault();
      const line = add.value.trim(); if (!line) return; add.disabled = true;
      try{ const id = await addTodo(line, extractMentions(line), "", m.thread, S.content.find(c => c.id === m.thread));
        await db.collection("messages").doc(m.id).update({taskIds:[...(m.taskIds || []), id]}); add.value = ""; }
      catch(err){ toast(dbErr(err)); }
      add.disabled = false; add.focus(); });
  }
  return h("div",{class:"msg-list"},
    h("div",{class:"lc-h"}, h("span",{class:"lbl"}, "To-do list"), h("span",{class:"muted small"}, `${done} of ${items.length} done`),
      h("span",{class:"lc-bar"}, h("i",{style:`width:${items.length ? done / items.length * 100 : 0}%`}))),
    ...items.map(row), add);
}
export function threadList(thread){ return h("div",{class:"thread", "data-thread":thread}); }
export function updateThreads(){
  document.querySelectorAll("[data-thread]").forEach(el => {
    const t = el.dataset.thread, msgs = S.messages.filter(m => m.thread === t);
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    // chat bubbles: mine on the right, everyone else on the left; back-to-back messages from one person
    // within 5 minutes skip the repeated name and photo
    el.replaceChildren(...(msgs.length ? msgs.map((m, i) => { const a = teamById(m.authorId), mine = m.authorId === S.meId, p = msgs[i - 1];
      const cont = p && p.authorId === m.authorId && Date.parse(m.createdAt) - Date.parse(p.createdAt) < 5 * 60000;
      return h("div",{class:"msg" + (mine ? " mine" : "") + (cont ? " cont" : "")}, mine ? null : (cont ? h("span") : avatar(a, "sm")),
        h("div",{class:"msg-b"}, cont ? null : h("div",{class:"msg-h"}, mine ? null : h("b",{}, a?.name || "Someone"), h("span",{class:"muted small"}, relTime(m.createdAt))),
          m.taskIds ? listCard(m) : m.taskId ? requestCard(m.taskId) : h("div",{class:"msg-t"}, ...richText(m.text || ""))));
    }) : [h("div",{class:"empty"}, "No messages yet.")]));
    if (near) el.scrollTop = el.scrollHeight;
  });
}
export function composer(thread){
  const ta = h("textarea",{id:"cmp-" + thread.replace(/[^a-z0-9]/gi, ""), rows:"2", "aria-label":"Message", placeholder:"Write a message. Type @ to tag someone."});
  const menu = h("div",{class:"mention-menu", hidden:true});
  const send = h("button",{class:"btn primary sm", type:"button"}, "Send");
  let matches = [], active = 0, start = -1;
  const close = () => { menu.hidden = true; start = -1; };
  function update(){
    const pos = ta.selectionStart, m = ta.value.slice(0, pos).match(/(^|\s)@([^\s@]*)$/);
    if (!m){ close(); return; }
    start = pos - m[2].length - 1;
    matches = teamSorted().filter(t => (t.name || "").toLowerCase().includes(m[2].toLowerCase())).slice(0, 6);
    if (!matches.length){ close(); return; }
    active = Math.min(active, matches.length - 1);
    menu.replaceChildren(...matches.map((t, i) => h("button",{class:"mention-opt" + (i === active ? " on" : ""), type:"button", onmousedown:e => { e.preventDefault(); pick(i); }}, avatar(t, "sm"), t.name)));
    menu.hidden = false;
  }
  function pick(i){ const t = matches[i]; if (!t) return; const pos = ta.selectionStart;
    ta.value = ta.value.slice(0, start) + "@" + t.name + " " + ta.value.slice(pos); const np = start + t.name.length + 2; ta.setSelectionRange(np, np); close(); ta.focus(); }
  // Request / To-do list modes (admins). Request: the message becomes one request for the people @-tagged (or the other
  // person in a DM). To-do list: one line per to-do ("@Tayo newsletter cover"), sent as one card everyone ticks off.
  let mode = "msg";
  const due = h("input",{class:"qa-date-in", type:"date", tabindex:"-1", "aria-hidden":"true"});
  const dueBtn = h("button",{class:"qa-due sm", type:"button", hidden:true, onclick:() => { try{ due.showPicker(); }catch(e){ due.focus(); due.click(); } }});
  const showDue = () => { dueBtn.replaceChildren(icon("calendar", 13), due.value ? `Due ${parse(due.value).toLocaleDateString("en-US",{weekday:"short", month:"short", day:"numeric"})}` : "Due date"); dueBtn.classList.toggle("set", !!due.value); };
  due.onchange = showDue; showDue();
  const PH = {msg:"Write a message. Type @ to tag someone.", req:"@who and what's needed, e.g. @Tayo newsletter cover",
    list:"One to-do per line, e.g.\n@Tayo newsletter cover\n@Gaia upload Round Rock photos"};
  const setMode = m => { mode = mode === m ? "msg" : m;
    reqBtn.setAttribute("aria-pressed", String(mode === "req")); listBtn.setAttribute("aria-pressed", String(mode === "list"));
    dueBtn.hidden = mode === "msg"; send.textContent = mode === "req" ? "Send request" : mode === "list" ? "Send list" : "Send";
    ta.placeholder = PH[mode]; ta.rows = mode === "list" ? 4 : 2; hint.textContent = mode === "list" ? "Enter for a new line · ⌘/Ctrl+Enter to send" : "Enter to send · Shift+Enter for a new line"; ta.focus(); };
  const reqBtn = isAdmin() ? h("button",{class:"cmp-req", type:"button", "aria-pressed":"false", title:"Send this as a request: it lands on their to-do list", onclick:() => setMode("req")}, icon("requests", 13), "Request") : null;
  const listBtn = isAdmin() ? h("button",{class:"cmp-req", type:"button", "aria-pressed":"false", title:"A to-do list card: one line per to-do, each with its own person", onclick:() => setMode("list")}, "☑", "To-do list") : null;
  const hint = h("span",{class:"small muted cmp-hint"}, "Enter to send · Shift+Enter for a new line");
  const post = S.content.find(c => c.id === thread);
  const dmOthers = thread.startsWith("dm:") ? thread.slice(3).split("|").filter(x => x !== S.meId) : [];
  async function go(){
    const text = ta.value.trim(); if (!text || !S.meId) return;
    send.disabled = true;
    try{
      if (mode === "req"){
        const ownerIds = [...new Set([...extractMentions(text), ...dmOthers])];
        if (!ownerIds.length){ toast("Type @ and pick who it's for."); send.disabled = false; return; }
        const id = await addTodo(text, ownerIds, due.value, thread, post);
        await db.collection("messages").add({thread, text, authorId:S.meId, mentions:ownerIds, taskId:id, createdAt:new Date().toISOString()});
        due.value = ""; showDue(); setMode("req");
      } else if (mode === "list"){
        const lines = text.split("\n").map(x => x.trim()).filter(Boolean), ids = [], who = new Set();
        for (const line of lines){ const o = extractMentions(line); const own = o.length ? o : dmOthers.length === 1 ? dmOthers : [];
          own.forEach(x => who.add(x)); ids.push(await addTodo(line, own, due.value, thread, post)); }
        await db.collection("messages").add({thread, text:`To-do list (${ids.length})`, authorId:S.meId, mentions:[...who], taskIds:ids, createdAt:new Date().toISOString()});
        due.value = ""; showDue(); setMode("list");
      } else await db.collection("messages").add({thread, text, authorId:S.meId, mentions:extractMentions(text), createdAt:new Date().toISOString()});
      ta.value = "";
    }catch(e){ toast(dbErr(e)); }
    send.disabled = false;
  }
  ta.addEventListener("input", () => { active = 0; update(); });
  ta.addEventListener("blur", () => setTimeout(close, 150));
  ta.addEventListener("keydown", e => {
    if (!menu.hidden){
      if (e.key === "ArrowDown"){ e.preventDefault(); active = (active + 1) % matches.length; update(); return; }
      if (e.key === "ArrowUp"){ e.preventDefault(); active = (active - 1 + matches.length) % matches.length; update(); return; }
      if (e.key === "Enter" || e.key === "Tab"){ e.preventDefault(); pick(active); return; }
      if (e.key === "Escape"){ close(); return; }
    }
    if (e.key === "Enter" && !e.isComposing && (mode === "list" ? (e.metaKey || e.ctrlKey) : !e.shiftKey)){ e.preventDefault(); go(); }
  });
  send.onclick = go;
  return h("div",{class:"composer"}, menu, ta, h("div",{class:"cmp-foot"}, h("div",{class:"row tight cmp-modes"}, reqBtn, listBtn, h("span",{class:"qa-due-w"}, dueBtn, due)), h("div",{class:"row"}, send)));
}

/* ---------- floating chat panel ---------- */
let current = load("hub.chat") || "general";
export function renderChatButton(){
  const b = document.getElementById("chat-fab"); if (!b) return;
  const n = unreadTotal(), badge = b.querySelector(".dot-badge");
  badge.textContent = n; badge.hidden = !n;
}
// phones show one thing at a time: the list of chats, or one chat full screen (← goes back)
let phoneView = "list";
const isPhone = () => matchMedia("(max-width:760px)").matches;
export function openChat(thread){
  if (thread) current = thread;
  phoneView = thread ? "thread" : "list";
  const p = document.getElementById("chat-panel");
  p.hidden = false; renderChatPanel();
}
// admins can empty a direct-message conversation for both people (asks once more before deleting)
function clearThreadButton(thread){
  const wrap = h("span",{class:"row tight chat-clear"});
  const reset = () => wrap.replaceChildren(h("button",{class:"link danger", type:"button", onclick:ask},"Delete conversation"));
  const ask = () => wrap.replaceChildren(h("span",{class:"small"},"Delete every message here, for both of you?"),
    h("button",{class:"btn sm danger", type:"button", onclick:async ev => { ev.target.disabled = true;
      try{ const n = await deleteThread(thread); toast(`Deleted ${n} message${n === 1 ? "" : "s"}.`); }catch(e){ toast(dbErr(e)); reset(); } }},"Delete"),
    h("button",{class:"btn sm ghost", type:"button", onclick:reset},"Cancel"));
  reset(); return wrap;
}
export function renderChatPanel(){
  const p = document.getElementById("chat-panel"); if (!p || p.hidden) return;
  if (!canSee(current)) current = "general";
  const phone = isPhone(), showThread = !phone || phoneView === "thread";
  if (showThread){ save("hub.chat", current); markSeen(current); }
  renderChatButton();
  p.classList.toggle("big", !phone && load("hub.chatBig") === true);
  p.classList.toggle("ph-thread", phone && phoneView === "thread");
  const go = t => { current = t; phoneView = "thread"; renderChatPanel(); };
  const item = (t, label, av) => { const n = unreadIn(t);
    return h("button",{class:"chat-item" + (t === current && !phone ? " on" : ""), type:"button", onclick:() => go(t)}, av, h("span",{class:"chat-name"}, label), n ? h("span",{class:"badge"}, n) : null); };
  const people = teamSorted().filter(t => t.id !== S.meId);
  const groups = S.chats.filter(c => (c.members || []).includes(S.meId));
  // For you: requests waiting on me (soonest first) and chats where someone @-tagged me that I haven't read
  const mine = S.tasks.filter(t => !t.done && taskOwners(t).includes(S.meId)).sort((a, b) => (a.due || "9").localeCompare(b.due || "9")).slice(0, 4);
  const tagged = [...new Set(S.messages.filter(m => m.authorId !== S.meId && (m.mentions || []).includes(S.meId) && !m.taskId && !m.taskIds && m.createdAt > (load(seenKey(m.thread)) || "")).map(m => m.thread))].filter(canSee);
  const forYou = mine.length || tagged.length ? [h("div",{class:"chat-sec"},"For you"),
    ...mine.map(t => h("button",{class:"chat-item fy", type:"button", onclick:() => t.thread && canSee(t.thread) ? go(t.thread) : openTask(t.id)},
      h("span",{class:"fy-ic", "aria-hidden":"true"}, "☐"), h("span",{class:"chat-name"}, t.text), duePill(t))),
    ...tagged.map(t => h("button",{class:"chat-item fy", type:"button", onclick:() => go(t)}, h("span",{class:"fy-ic at", "aria-hidden":"true"}, "@"), h("span",{class:"chat-name"}, `Tagged in ${threadTitle(t)}`)))] : [];
  const close = () => { p.hidden = true; };
  const big = load("hub.chatBig") === true;
  p.replaceChildren(
    h("div",{class:"chat-side"},
      h("div",{class:"chat-side-h"}, h("b",{},"Chat"), h("button",{class:"icon-btn ghost", type:"button", "aria-label":"Close chat", onclick:close}, icon("close", 18))),
      ...forYou,
      h("div",{class:"chat-sec"},"Channels"), item("general", "Team", h("span",{class:"av sm chan"}, "#")),
      h("div",{class:"chat-sec"}, "Groups", h("button",{class:"icon-btn ghost xs", type:"button", "aria-label":"New group", onclick:openNewGroup}, icon("plus", 14))),
      ...groups.map(g => item("g:" + g.id, g.name, h("span",{class:"av sm chan"}, (g.name || "G")[0].toUpperCase()))),
      h("div",{class:"chat-sec"},"Direct"),
      ...people.map(t => item(dmThread(S.meId, t.id), t.name, avatar(t, "sm")))),
    ...(showThread ? [h("div",{class:"chat-main"},
      h("div",{class:"chat-top"},
        h("div",{class:"row tight"}, phone ? h("button",{class:"icon-btn ghost chat-back", type:"button", "aria-label":"Back to chats", onclick:() => { phoneView = "list"; renderChatPanel(); }}, "←") : null, h("b",{}, threadTitle(current))),
        h("div",{class:"row tight"}, isAdmin() && current.startsWith("dm:") ? clearThreadButton(current) : null,
          phone ? null : h("button",{class:"icon-btn ghost", type:"button", "aria-label":big ? "Make chat smaller" : "Make chat bigger", title:big ? "Smaller" : "Bigger",
            onclick:() => { save("hub.chatBig", !big); renderChatPanel(); }}, big ? "⤡" : "⤢"),
          h("button",{class:"icon-btn ghost", type:"button", "aria-label":"Close chat", onclick:close}, icon("close", 18)))),
      threadList(current), composer(current))] : []));
  updateThreads();
  if (!phone) p.querySelector("textarea")?.focus();
}
function openNewGroup(){
  const name = input("grp-name", "", {placeholder:"e.g. Newsletter crew"});
  const boxes = teamSorted().filter(t => t.id !== S.meId).map(t => { const cb = h("input",{type:"checkbox", id:"grp-" + t.id, value:t.id}); return [t, cb]; });
  openDrawer("New group chat", [
    field("Group name", name, true),
    h("div",{class:"field full"}, h("span",{class:"lbl"},"Members"), h("div",{class:"owners"}, ...boxes.map(([t, cb]) => h("label",{for:cb.id}, cb, avatar(t, "sm"), t.name)))),
    h("div",{class:"d-actions"}, h("span",{}), h("button",{class:"btn primary", type:"button", onclick:async () => {
      const members = [S.meId, ...boxes.filter(([, cb]) => cb.checked).map(([t]) => t.id)];
      if (!name.value.trim() || members.length < 2){ toast("Name the group and pick at least one person."); return; }
      try{ const ref = await db.collection("chats").add({name:name.value.trim(), members, createdBy:S.meId, createdAt:new Date().toISOString()});
        closeDrawer(); openChat("g:" + ref.id); }catch(e){ toast(dbErr(e)); }
    }}, "Create group"))
  ]);
}
