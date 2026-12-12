// Requests: production to-dos and small asks ("newsletter cover image by Nov 3").
// Admins assign one or more people; everyone else can only add and manage their own.
import { S, db, h, icon, avatar, isAdmin, registerView, renderMain, save, ymd, parse, today, addDays, daysUntil, fmt, fmtShort, relTime, safeUrl, posts, normItem, brandChip,
  nameOf, teamById, teamSorted, taskOwners, isMyTask, toast, dbErr, openDrawer, closeDrawer, deleteButton, field, input, select, textarea,
  emailHook, sendEmail, HUB_URL } from "./core.js";
import { EMAIL_HOOK } from "../config.js";

export const REQ_COLS = [["todo","To do"],["doing","In progress"],["done","Done"]];
const PRIORITIES = ["High","Medium","Low"];
export const reqStatus = t => t.done ? "done" : (t.status === "doing" ? "doing" : "todo");
const byDue = (a, b) => (a.due || "9999").localeCompare(b.due || "9999");
const canEditTask = t => isAdmin() || isMyTask(t);
const ownerNames = t => taskOwners(t).map(nameOf).join(", ") || "Unassigned";
async function setStatus(t, st){
  try{ await db.collection("tasks").doc(t.id).update({status:st, done:st === "done", doneAt:st === "done" ? new Date().toISOString() : ""}); }catch(e){ toast(dbErr(e)); }
}
export function duePill(t){
  if (t.done) return null;
  const n = t.due ? daysUntil(t.due) : null;
  return n == null ? null : n < 0 ? h("span",{class:"pill bad"}, `${-n}d late`) : n <= 3 ? h("span",{class:"pill warn"}, n === 0 ? "Today" : `${n}d left`) : h("span",{class:"pill"}, fmtShort(t.due));
}
function faces(t){
  const ids = taskOwners(t);
  return h("span",{class:"faces-sm"}, ...ids.slice(0, 4).map(id => avatar(teamById(id) || {name:"?"}, "sm")));
}
export function taskRow(t, showOwner){
  const cb = h("input",{type:"checkbox", class:"check", id:"tk-" + t.id, "aria-label":"Done: " + t.text, disabled:!canEditTask(t)}); cb.checked = !!t.done;
  cb.onchange = () => setStatus(t, cb.checked ? "done" : "todo");
  const post = t.postId ? S.content.find(c => c.id === t.postId) : null;
  const others = taskOwners(t).filter(id => id !== S.meId);
  const from = t.createdBy && !taskOwners(t).includes(t.createdBy) ? `from ${nameOf(t.createdBy)}` : null;
  return h("div",{class:"task" + (t.done ? " done" : "")}, cb,
    h("button",{class:"task-open", type:"button", onclick:() => openTask(t.id)}, h("div",{class:"task-t"}, t.text),
      h("div",{class:"meta"}, [showOwner ? ownerNames(t) : (others.length && isMyTask(t) ? `with ${others.map(nameOf).join(", ")}` : null), from, post ? `for ${post.title}` : null].filter(Boolean).join(" · "))),
    h("div",{class:"when"}, duePill(t)));
}
// tell the people a request went to (the email hook if it's set up, otherwise a pre-filled email when asked)
export function notify(to, data, openMail){
  if (!to.length) return;
  const p = S.content.find(c => c.id === data.postId);
  const subject = `${nameOf(S.meId)} needs: ${data.text}`;
  const body = [`${nameOf(S.meId)} sent you a request on FIESTA Media Team.`, "", data.text,
    ...[data.due && "Due: " + fmt(data.due), "Priority: " + (data.priority || "Medium"), p && "For: " + p.title, data.link && "Link: " + data.link].filter(Boolean),
    ...(data.notes ? ["", data.notes] : []), "", "Open it: " + HUB_URL].join("\n");
  if (!emailHook(EMAIL_HOOK, to, subject, body) && openMail) sendEmail(to, subject, body);
}

/* ---------- the page: one line to ask, then a to-do list grouped by when it's due ---------- */
const TABS = [["mine","For me"],["asked","I asked"],["all","Everyone"]];
const reqTab = () => TABS.some(([k]) => k === S.reqFilter) ? S.reqFilter : "mine";
// type it, @ someone, pick when, press Enter: no form to fill
function quickAdd(){
  const admin = isAdmin(), team = teamSorted();
  const text = h("input",{class:"qa-text", placeholder:admin ? "Ask for something… type @ to pick who, e.g. @Tayo newsletter cover" : "Add a task for yourself…", "aria-label":"What's needed", autocomplete:"off"});
  // the people picked with @, shown as small chips in front of the text
  const picked = admin && S.reqWho && team.some(m => m.id === S.reqWho) ? [S.reqWho] : [];
  const chips = h("span",{class:"qa-chips"});
  const drawChips = () => chips.replaceChildren(...picked.map(id => h("span",{class:"qa-chip"}, "@" + (nameOf(id) || "").split(/\s+/)[0],
    h("button",{type:"button", "aria-label":`Remove ${nameOf(id)}`, onclick:() => { picked.splice(picked.indexOf(id), 1); drawChips(); text.focus(); }}, "×"))));
  drawChips();
  // the @ list: opens as soon as you type @, narrows as you type the name
  const pop = h("div",{class:"qa-pop", role:"listbox", hidden:true});
  let hits = [], sel = 0;
  const atWord = () => { const m = text.value.slice(0, text.selectionStart).match(/(^|\s)@([^\s@]*)$/); return m ? m[2] : null; };
  const pick = m => {
    const pos = text.selectionStart, before = text.value.slice(0, pos).replace(/(^|\s)@[^\s@]*$/, "$1"), after = text.value.slice(pos);
    text.value = (before + after.replace(/^\s+/, "")).replace(/\s{2,}/g, " ");
    if (!picked.includes(m.id)) picked.push(m.id);
    drawChips(); pop.hidden = true; text.focus();
    text.setSelectionRange(before.length, before.length);
  };
  const drawPop = () => {
    const q = admin ? atWord() : null;
    if (q == null){ pop.hidden = true; return; }
    hits = team.filter(m => !picked.includes(m.id) && (m.name || "").toLowerCase().includes(q.toLowerCase())).slice(0, 8);
    if (!hits.length){ pop.hidden = true; return; }
    sel = Math.min(sel, hits.length - 1);
    pop.replaceChildren(...hits.map((m, i) => h("button",{type:"button", role:"option", class:"qa-opt" + (i === sel ? " on" : ""), "aria-selected":String(i === sel),
      onmousedown:e => { e.preventDefault(); pick(m); }}, avatar(m, "sm"), h("span",{}, h("b",{}, m.name), m.role ? h("small",{}, m.role) : null))));
    pop.hidden = false;
  };
  text.addEventListener("input", () => { sel = 0; drawPop(); });
  text.addEventListener("blur", () => setTimeout(() => { pop.hidden = true; }, 120));
  // the due date as a labelled button ("Due date" → "Due Fri, Dec 18"); the browser's date picker opens from it
  const due = h("input",{class:"qa-date-in", type:"date", tabindex:"-1", "aria-hidden":"true"});
  const dueBtn = h("button",{class:"qa-due", type:"button", onclick:() => { try{ due.showPicker(); }catch(e){ due.focus(); due.click(); } }});
  const showDue = () => { dueBtn.replaceChildren(icon("calendar", 14), due.value ? `Due ${parse(due.value).toLocaleDateString("en-US",{weekday:"short", month:"short", day:"numeric"})}` : "Due date");
    dueBtn.classList.toggle("set", !!due.value); };
  due.onchange = showDue; showDue();
  const go = async () => {
    const t = text.value.trim();
    if (!t){ text.focus(); return; }
    const ownerIds = admin ? picked.slice() : [S.meId];
    if (!ownerIds.length){ text.focus(); toast("Type @ and pick who it's for."); return; }
    const data = {text:t, ownerIds, ownerId:ownerIds[0], due:due.value, priority:"Medium", status:"todo", done:false, postId:"", link:"", notes:""};
    try{
      await db.collection("tasks").add({...data, createdBy:S.meId || "", createdAt:new Date().toISOString()});
      const to = ownerIds.filter(x => x !== S.meId);
      notify(to, data, false);
      toast(to.length ? `Sent to ${to.map(nameOf).join(", ")}.` : "Added.");
      text.value = ""; due.value = ""; showDue(); picked.length = 0; drawChips(); text.focus();
    }catch(e){ toast(dbErr(e)); }
  };
  text.addEventListener("keydown", ev => {
    if (!pop.hidden && hits.length){
      if (ev.key === "ArrowDown" || ev.key === "ArrowUp"){ ev.preventDefault(); sel = (sel + (ev.key === "ArrowDown" ? 1 : -1) + hits.length) % hits.length; drawPop(); return; }
      if ((ev.key === "Enter" || ev.key === "Tab") && !ev.isComposing){ ev.preventDefault(); pick(hits[sel]); return; }
      if (ev.key === "Escape"){ pop.hidden = true; return; }
    }
    if (ev.key === "Backspace" && !text.value && picked.length){ picked.pop(); drawChips(); return; }
    if (ev.key === "Enter" && !ev.isComposing){ ev.preventDefault(); go(); }
  });
  return h("div",{class:"qa"}, h("span",{class:"qa-plus", "aria-hidden":"true"},"+"), chips, text, pop, h("span",{class:"qa-due-w"}, dueBtn, due),
    h("button",{class:"btn primary sm", type:"button", onclick:go}, admin ? "Ask" : "Add"));
}
// one line: tick it off, open it, see who and when
function reqRow(t, showWho){
  const st = reqStatus(t), post = t.postId ? S.content.find(c => c.id === t.postId) : null;
  const cb = h("input",{type:"checkbox", class:"check", "aria-label":"Done: " + t.text, disabled:!canEditTask(t)}); cb.checked = !!t.done;
  cb.onchange = () => setStatus(t, cb.checked ? "done" : "todo");
  const from = t.createdBy && !taskOwners(t).includes(t.createdBy) ? `from ${nameOf(t.createdBy)}` : null;
  return h("div",{class:"rq" + (t.done ? " done" : "") + (st === "doing" ? " doing" : "")}, cb,
    h("button",{class:"rq-open", type:"button", onclick:() => openTask(t.id)},
      h("span",{class:"rq-t"}, t.text, t.priority === "High" && !t.done ? h("span",{class:"rq-hi", title:"High priority"},"!") : null),
      h("span",{class:"rq-m"}, [post ? `▸ ${post.title}` : null, from].filter(Boolean).join(" · "))),
    st === "doing" ? h("span",{class:"rq-doing"},"In progress")
      : !t.done && canEditTask(t) ? h("button",{class:"rq-start", type:"button", onclick:() => setStatus(t, "doing")},"Start") : h("span",{}),
    showWho ? faces(t) : h("span",{}),
    h("span",{class:"rq-when"}, duePill(t)));
}
function viewRequests(){
  const tab = reqTab(), who = tab === "all" ? S.reqWho || "" : "";
  const inTab = t => tab === "all" || (tab === "mine" ? isMyTask(t) : t.createdBy === S.meId && !isMyTask(t));
  const list = S.tasks.filter(t => inTab(t) && (!who || taskOwners(t).includes(who)));
  const open = list.filter(t => !t.done), since = ymd(addDays(parse(today()), -30));
  const done = list.filter(t => t.done && (t.doneAt || "") >= since).sort((a, b) => (b.doneAt || "").localeCompare(a.doneAt || ""));
  const order = (a, b) => (reqStatus(a) === "doing" ? 0 : 1) - (reqStatus(b) === "doing" ? 0 : 1) || byDue(a, b) ||
    PRIORITIES.indexOf(a.priority || "Medium") - PRIORITIES.indexOf(b.priority || "Medium");
  const groups = [["late","Late", t => t.due && daysUntil(t.due) < 0], ["today","Today", t => t.due && daysUntil(t.due) === 0],
    ["week","This week", t => t.due && daysUntil(t.due) > 0 && daysUntil(t.due) <= 7], ["later","Later", t => t.due && daysUntil(t.due) > 7], ["none","No date", t => !t.due]];
  const showWho = tab !== "mine";
  const count = k => S.tasks.filter(t => !t.done && (k === "all" || (k === "mine" ? isMyTask(t) : t.createdBy === S.meId && !isMyTask(t)))).length;
  // everyone on the team with open asks, as faces to filter by (Everyone tab)
  const people = tab === "all" ? teamSorted().map(p => [p, S.tasks.filter(t => !t.done && taskOwners(t).includes(p.id)).length]).filter(([p, n]) => n || p.group === "media") : [];
  return [
    h("div",{class:"page-h"}, h("div",{}, h("h2",{},"Requests"), h("p",{class:"sub"},"Small asks on top of everyone's usual role. Type one in and press Enter."))),
    quickAdd(),
    h("div",{class:"spread rq-bar"},
      h("div",{class:"seg", role:"group", "aria-label":"Show"}, ...TABS.map(([k, l]) => { const n = count(k);
        return h("button",{type:"button", "aria-pressed":String(tab === k), onclick:() => { S.reqFilter = k; renderMain(); }}, l, n ? h("span",{class:"rq-n"}, n) : null); })),
      people.length ? h("div",{class:"rq-faces", role:"group", "aria-label":"Filter by person"}, ...people.map(([p, n]) =>
        h("button",{class:"rq-face" + (who === p.id ? " on" : ""), type:"button", title:`${p.name}: ${n} open`, "aria-pressed":String(who === p.id),
          onclick:() => { S.reqWho = who === p.id ? "" : p.id; renderMain(); }}, avatar(p, "sm"), n ? h("span",{class:"rq-fn"}, n) : null))) : null),
    open.length ? h("section",{class:"card rq-list"}, ...groups.map(([k, label, test]) => {
      const items = open.filter(test).sort(order);
      return items.length ? h("div",{class:"rq-group g-" + k}, h("div",{class:"rq-gh"}, label, h("span",{}, items.length)), ...items.map(t => reqRow(t, showWho))) : null;
    })) : h("div",{class:"card rq-clear"}, h("b",{},"All clear 🎉"), h("span",{class:"muted"}, tab === "mine" ? "Nothing waiting on you." : tab === "asked" ? "Nothing you asked for is still open." : "No open requests.")),
    done.length ? h("details",{class:"card rq-done"}, h("summary",{}, `Done · ${done.length} in the last 30 days`), ...done.slice(0, 30).map(t => reqRow(t, showWho))) : null
  ];
}
// requests linked to one calendar post, shown inside its drawer
export function prepSection(c){
  const reqs = S.tasks.filter(t => t.postId === c.id);
  return h("section",{class:"d-thread"},
    h("div",{class:"d-sec spread"}, h("h3",{},"Prep for this post"), h("button",{class:"link", type:"button", onclick:() => openTask(null, {postId:c.id, due:c.publishDate || ""})}, "+ Request something")),
    reqs.length ? h("div",{class:"list"}, ...reqs.map(t => taskRow(t, true))) : h("div",{class:"empty"},"Nothing requested yet, e.g. a cover image or founder logo."));
}
// a row of buttons instead of a dropdown: every choice is visible and one tap sets it
function pick(label, opts, value, cls){
  let v = value;
  const el = h("div",{class:"seg pick " + cls, role:"group", "aria-label":label}, ...opts.map(([k, l, c]) => h("button",{type:"button", class:c, "aria-pressed":String(k === v),
    onclick:ev => { v = k; el.querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", String(b === ev.currentTarget))); }}, h("i",{}), l)));
  return {el, get value(){ return v; }};
}
export function openTask(id, preset){
  const t = id ? S.tasks.find(x => x.id === id) : {priority:"Medium", ...(preset || {}), ownerIds:isAdmin() ? (preset?.ownerIds || []) : [S.meId]};
  if (!t) return;
  const current = taskOwners(t);
  const text = input("tk-text", t.text, {placeholder:"e.g. Newsletter cover image"});
  const boxes = isAdmin() ? teamSorted().map(m => { const cb = h("input",{type:"checkbox", id:"tko-" + m.id, value:m.id}); cb.checked = current.includes(m.id); return [m, cb]; }) : null;
  const due = input("tk-due", t.due, {type:"date"});
  const prio = pick("Priority", PRIORITIES.map(p => [p, p, "p-" + p.toLowerCase()]), t.priority || "Medium", "prio-seg");
  const st = pick("Status", REQ_COLS.map(([k, l]) => [k, l, "st-" + (k === "done" ? "published" : k)]), reqStatus(t), "status-seg");
  const ps = posts().filter(c => c.publishDate && (c.id === t.postId || daysUntil(c.publishDate) >= -14)).sort((a, b) => a.publishDate.localeCompare(b.publishDate)).slice(0, 150);
  const post = select("tk-post", [["","Not linked to a post"], ...ps.map(c => [c.id, `${fmtShort(c.publishDate)} · ${c.brand} · ${c.title}`])], t.postId || "");
  const link = input("tk-link", t.link, {type:"url", placeholder:"Drive link to references or the finished file"});
  const notes = textarea("tk-notes", t.notes, 3, "Size, format, references, anything they need");
  const msg = h("div",{class:"cmp-status"}), lk = safeUrl(t.link);
  // without the email hook, admins can still open a pre-filled email to the people they add
  const mailBox = boxes && !EMAIL_HOOK.url ? h("input",{type:"checkbox", id:"tk-mail", checked:true}) : null;
  if (id && !canEditTask(t)){
    openDrawer("Request", [
      h("div",{class:"row"}, h("span",{class:"pill"}, REQ_COLS.find(([k]) => k === reqStatus(t))[1]), t.priority ? h("span",{class:"prio p-" + t.priority.toLowerCase()}, t.priority) : null, duePill(t)),
      h("h3",{}, t.text),
      h("p",{class:"muted"}, `${ownerNames(t)} · requested by ${nameOf(t.createdBy)}${t.due ? " · due " + fmt(t.due) : ""}`),
      t.notes ? h("p",{style:"white-space:pre-wrap"}, t.notes) : null,
      lk ? h("a",{class:"btn", href:lk, target:"_blank", rel:"noopener"},"Open link ↗") : null]);
    return;
  }
  openDrawer(id ? "Request" : (isAdmin() ? "New request" : "Add my task"), [
    id && t.createdBy ? h("p",{class:"small muted", style:"margin:0"}, `Requested by ${nameOf(t.createdBy)}${t.createdAt ? " · " + relTime(t.createdAt) : ""}`) : null,
    lk ? h("a",{class:"btn", href:lk, target:"_blank", rel:"noopener", style:"align-self:flex-start"},"Open link ↗") : null,
    h("div",{class:"fields"},
      field("What's needed", text, true),
      boxes ? h("div",{class:"field full"}, h("span",{class:"lbl"},"Who's on it (pick one or more)"),
        h("div",{class:"owners"}, ...boxes.map(([m, cb]) => h("label",{for:cb.id}, cb, avatar(m, "sm"), m.name))))
        : h("div",{class:"field full"}, h("span",{class:"lbl"},"Who"), h("div",{class:"owner-fixed"}, ownerNames({ownerIds:current.length ? current : [S.meId]}))),
      field("Due", due, true), h("div",{class:"field full"}, h("span",{class:"lbl"},"Status"), st.el), h("div",{class:"field full"}, h("span",{class:"lbl"},"Priority"), prio.el),
      field("For which post (optional)", post, true), field("Link", link, true), field("Details", notes, true),
      mailBox ? h("label",{class:"check-row field full", for:"tk-mail"}, mailBox, h("span",{}, "Also email them", h("br"), h("span",{class:"small muted"},"Opens your mail app with the request filled in")))
        : boxes ? h("p",{class:"small muted field full", style:"margin:0"},"People you add get an email too.") : null),
    h("div",{class:"d-actions"}, id ? deleteButton(() => db.collection("tasks").doc(id).delete()) : h("span",{}),
      h("button",{class:"btn primary", type:"button", onclick:async () => {
        const ownerIds = boxes ? boxes.filter(([, cb]) => cb.checked).map(([m]) => m.id) : (current.length ? current : [S.meId]);
        if (!text.value.trim() || !ownerIds.length){ msg.textContent = "Add what's needed" + (boxes ? " and who's on it." : "."); return; }
        const data = {text:text.value.trim(), ownerIds, ownerId:ownerIds[0], due:due.value, priority:prio.value, status:st.value, done:st.value === "done",
          postId:post.value, link:link.value.trim(), notes:notes.value.trim()};
        if (st.value === "done" && !t.done) data.doneAt = new Date().toISOString();
        try{
          if (id) await db.collection("tasks").doc(id).update(data);
          else {
            const ref = await db.collection("tasks").add({...data, createdBy:S.meId || "", createdAt:new Date().toISOString()});
            // started from a chat: post it there so the conversation shows what was asked
            if (t.thread) await db.collection("messages").add({thread:t.thread, text:`Request for ${ownerIds.map(x => "@" + nameOf(x)).join(" ")}: ${data.text}`,
              authorId:S.meId, mentions:ownerIds, taskId:ref.id, createdAt:new Date().toISOString()});
          }
          const to = ownerIds.filter(x => x !== S.meId && !(id && current.includes(x)));
          closeDrawer(); toast(to.length ? `Sent to ${to.map(nameOf).join(", ")}.` : id ? "Saved." : "Added.");
          notify(to, data, !!mailBox?.checked);
        }catch(e){ msg.textContent = dbErr(e); }
      }}, id ? "Save" : (isAdmin() ? "Send request" : "Add"))), msg
  ]);
}

registerView("requests", viewRequests);
