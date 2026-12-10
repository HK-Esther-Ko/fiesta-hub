// Content funnel: how each post did after a day and a week, which posts won, and what tends to win
// (pillar, format, hook, call to action, weekday). Winners are the candidates for the newsletter.
// Rules follow the team's Content Funnel Tracker:
//   score  = (likes + 2 × comments + 3 × shares + 3 × saves) ÷ followers on the day it was recorded
//   winner = score ≥ 1.5 × the median score of that platform's posts from the 30 days up to it (or marked by hand)
// Weights, the bar, the window and the tag lists live in config/funnel and are edited on the page (admins).
import { S, db, h, icon, isAdmin, realAdmin, renderMain, setHoldRender, releaseRender, parse, ymd, today, addDays, daysUntil, fmtShort, safeUrl, BRANDS, PLATFORMS,
  posts, ownersFor, normItem, nameOf, relTime, toast, dbErr, openDrawer, closeDrawer, field, input, select, textarea, firstThumb } from "./core.js";
import { openItem } from "./calendar.js";

export const FUNNEL_DEFAULT = {
  weights:{comments:2, shares:3, saves:3}, winnerBar:1.5, windowDays:30,
  pillars:["Founder story","Founder win","Community spotlight","Event highlight","Event promotion"],
  hooks:["Question","Number or list","Founder quote","Behind the scenes","Bold claim","Event moment"],
  ctas:["Newsletter signup","Register for FIESTA","Comment","Share or tag","Link in bio","No call to action"],
  notifyOnPublish:["cherie"]
};
export const funnelCfg = () => { const c = S.funnelCfg || {}; return {...FUNNEL_DEFAULT, ...c, weights:{...FUNNEL_DEFAULT.weights, ...(c.weights || {})}}; };
// platforms with public numbers worth tracking; newsletters are measured in Mailchimp instead
export const TRACKED = ["Instagram","LinkedIn"];
// the tracker sheet's own dropdowns (Settings tab of the Content Funnel Tracker)
export const REPURPOSE_TO = ["Newsletter","Instagram","YouTube","Newsletter + Instagram","Newsletter + YouTube","All channels"];
export const REPURPOSE_STATUS = ["Not started","In progress","Scheduled","Published","Skipped"];
/* ---------- edit history ---------- */
// Anyone on the team can fix any post's tracker cells; every change is written to the edits collection
// (who, which post and cell, old → new, when), like a spreadsheet's edit history.
const showVal = v => v == null || v === "" ? "empty" : typeof v === "boolean" ? (v ? "ticked" : "unticked") : typeof v === "number" ? v.toLocaleString("en-US") : String(v);
export async function logEdit(c, platform, label, from, to){
  if ((from ?? "") === (to ?? "")) return;
  try{ await db.collection("edits").add({postId:c.id, title:c.title || "", platform:platform || "", field:label,
    from:from ?? null, to:to ?? null, by:S.meId || "", at:new Date().toISOString()}); }catch(e){ console.warn(e); }
}
const editsFor = (postId, platform) => (S.edits || []).filter(e => e.postId === postId && (!platform || !e.platform || e.platform === platform));
// "Kate · 2h ago (was 340)", for a cell's hover
export function lastEditTip(postId, platform, label){
  const e = (S.edits || []).find(x => x.postId === postId && x.field === label && (!platform || x.platform === platform));
  return e ? `Last changed by ${nameOf(e.by)} · ${relTime(e.at)} (was ${showVal(e.from)})` : null;
}
const editLine = (e, withPost) => h("li",{class:"hist-li"},
  h("span",{class:"hist-who"}, nameOf(e.by)), " changed ", h("b",{}, e.field),
  withPost ? [" on ", h("button",{class:"link", type:"button", onclick:() => { if (S.content.some(x => x.id === e.postId)) openPerf(e.postId); }}, e.title || "a post")] : null,
  e.platform && e.platform !== "Newsletter" ? h("span",{class:"muted"}, ` (${e.platform})`) : null,
  h("span",{class:"hist-ch"}, h("s",{}, showVal(e.from)), " → ", h("b",{}, showVal(e.to))), h("span",{class:"hist-at"}, relTime(e.at)));
export function openHistory(){
  const list = (S.edits || []).slice(0, 200);
  openDrawer("Edit history", [
    h("p",{class:"small muted", style:"margin:0"},"Every change made on the Sheet, a post's numbers or the newsletter numbers, newest first. Changes made by the automatic Instagram sync aren't listed."),
    list.length ? h("ul",{class:"hist"}, ...list.map(e => editLine(e, true))) : h("div",{class:"empty"},"No changes yet.")
  ]);
}

const FIELDS = [["views24","Views at 24 hours"],["views","Views at 7 days"],["likes","Likes"],["comments","Comments"],["shares","Shares"],["saves","Saves"],["clicks","Link clicks"],["followers","Followers that day"]];
const fieldsFor = p => FIELDS.filter(([k]) => k !== "saves" || p === "Instagram");
export const hasWeek = m => m && ["likes","comments","shares"].some(k => typeof m[k] === "number");

export function scoreOf(m){
  if (!hasWeek(m) || !m.followers) return null;
  const w = funnelCfg().weights;
  return ((m.likes || 0) + w.comments * (m.comments || 0) + w.shares * (m.shares || 0) + w.saves * (m.saves || 0)) / m.followers;
}
// the multiplier, spelled out: this post's engagement points against the usual post's, at the same follower count
export function explainIndex(r){
  if (!r?.m || r.score == null) return "";
  const w = funnelCfg().weights, m = r.m, pts = Math.round(r.score * m.followers);
  const parts = [`${m.likes || 0} likes`, `${m.comments || 0} comments × ${w.comments}`, `${m.shares || 0} shares × ${w.shares}`];
  if (r.p === "Instagram") parts.push(`${m.saves || 0} saves × ${w.saves}`);
  if (!r.index) return `${parts.join(" + ")} = ${pts} points. It's the first ${r.p} post with numbers in its 30 days, so there's no usual post to compare with yet.`;
  const usual = Math.round(r.typical * m.followers);
  return `${parts.join(" + ")} = ${pts} points. A usual ${r.p} post in the 30 days before it got about ${usual} points. ${pts} ÷ ${usual} = ${r.index.toFixed(1)}×` +
    (r.winner ? ", a winner (1.5× or more)." : r.index >= 1 ? ", above usual." : ", below usual.");
}
const median = a => { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y), i = s.length >> 1; return s.length % 2 ? s[i] : (s[i - 1] + s[i]) / 2; };

// one row per post per tracked platform it went to, with its score, the typical score then, and whether it won
export function funnelRows(){
  const cfg = funnelCfg(), rows = [];
  for (const c of posts()) for (const p of c.platforms) if (TRACKED.includes(p) && c.publishDate && c.publishDate <= today())
    rows.push({c, p, m:c.perf?.[p] || null, date:c.publishDate, score:scoreOf(c.perf?.[p])});
  for (const r of rows){
    const from = ymd(addDays(parse(r.date), -cfg.windowDays));
    r.typical = r.score == null ? null : median(rows.filter(o => o.p === r.p && o.score != null && o.date >= from && o.date <= r.date).map(o => o.score));
    r.index = r.score != null && r.typical ? r.score / r.typical : null;
    r.manual = !!r.c.perfWinner?.[r.p];
    r.winner = r.manual || (r.index != null && r.index >= cfg.winnerBar);
  }
  return rows.sort((a, b) => b.date.localeCompare(a.date));
}
// posts that are up but still missing their 24-hour or 7-day numbers (the bell reminds the owners)
export function needsNumbers(onlyMine){
  const out = [];
  for (const c of posts()){
    if (!c.publishDate || onlyMine && !ownersFor(c).includes(S.meId)) continue;
    const age = -daysUntil(c.publishDate);
    if (age < 1 || age > 21) continue;
    for (const p of c.platforms.filter(x => TRACKED.includes(x))){
      const m = c.perf?.[p] || {};
      // Instagram's numbers come in by themselves (the sync): ask a person only if they're still missing 2 days late
      const late = p === "Instagram" ? 2 : 0;
      if (age >= 7 + late && !hasWeek(m)) out.push({c, p, step:"7", age});
      else if (age >= 1 + late && age < 7 && m.views24 == null && !hasWeek(m)) out.push({c, p, step:"24", age});
    }
  }
  return out;
}

// open the Sheet with the posts that need numbers lit up (the empty cells to fill), fading after a few seconds
export function fillNumbers(list){
  S.shFocus = {list:list.map(x => ({id:x.c.id, p:x.p, step:x.step})), until:Date.now() + 6000, scrolled:false};
  S.clQuery = ""; S.clWinners = false; S.fnPlat = "all"; S.anTab = "sheet";
  if (list.some(x => x.step === "24")) S.shAll = true;   // the 24-hour column sits under All columns
  if (S.fnPeriod === "year" && list.some(x => x.c.publishDate < today().slice(0, 4) + "-01-01")) S.fnPeriod = "30";
}

/* ---------- the live post, shown inside the hub ---------- */
// Instagram and LinkedIn both offer an embed page for a public post; no account or API needed.
// Instagram: instagram.com/p/<code>/ or /reel/<code>/ → /p/<code>/embed. LinkedIn: the activity or share number in the link.
export function embedUrl(platform, url){
  if (!url) return null;
  if (platform === "Instagram"){ const m = url.match(/instagram\.com\/(?:[^/]+\/)?(p|reel|tv)\/([A-Za-z0-9_-]+)/); return m ? `https://www.instagram.com/${m[1] === "tv" ? "p" : m[1]}/${m[2]}/embed/captioned/` : null; }
  if (platform === "LinkedIn"){ const m = url.match(/(?:activity|share|ugcPost)[:-](\d{10,})/); if (!m) return null;
    const kind = /share[:-]\d/.test(url) ? "share" : /ugcPost[:-]\d/.test(url) ? "ugcPost" : "activity";
    return `https://www.linkedin.com/embed/feed/update/urn:li:${kind}:${m[1]}`; }
  return null;
}
// the post itself, for each platform it's live on (tabs when there are two)
export function postPreview(c, collapsed){
  const live = (c.platforms || []).map(p => [p, safeUrl(c.postUrls?.[p])]).filter(([p, u]) => u && embedUrl(p, u));
  if (!live.length) return null;
  const frame = h("div",{class:"pp-frame"});
  const show = p => { const [, u] = live.find(x => x[0] === p);
    frame.replaceChildren(h("iframe",{src:embedUrl(p, u), title:`${p} post`, loading:"lazy", allowfullscreen:true, class:"pp-if pp-" + p.toLowerCase()}));
    tabs.querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.p === p))); };
  const tabs = h("div",{class:"seg pp-tabs"}, ...live.map(([p]) => h("button",{type:"button", "data-p":p, onclick:() => show(p)}, icon(PLATFORMS[p].icon, 13), p)));
  const body = h("div",{class:"pp-body"}, live.length > 1 ? tabs : null, frame);
  // load the post only when it's opened, so closed drawers don't fetch anything
  if (!collapsed){ show(live[0][0]); return h("section",{class:"pp"}, body); }
  const d = h("details",{class:"pp"}, h("summary",{}, "Preview the post"), body);
  d.addEventListener("toggle", () => { if (d.open && !frame.firstChild) show(live[0][0]); });
  return d;
}

/* ---------- entering the numbers ---------- */
export function openPerf(id){
  const raw = S.content.find(x => x.id === id); if (!raw) return;
  const c = normItem(raw), cfg = funnelCfg(), plats = c.platforms.filter(p => TRACKED.includes(p));
  const num = v => v == null ? "" : String(v);
  const boxes = plats.map(p => {
    const m = c.perf?.[p] || {};
    const ins = fieldsFor(p).map(([k, l]) => [k, l, input(`pf-${p}-${k}`, num(m[k]), {inputmode:"numeric", placeholder:"—"})]);
    const win = h("input",{type:"checkbox", id:`pf-${p}-win`}); win.checked = !!c.perfWinner?.[p];
    const link = safeUrl(c.postUrls?.[p]);
    return {p, ins, win, el:h("section",{class:"pf-box"},
      h("div",{class:"pf-head"}, icon(PLATFORMS[p].icon, 16), h("b",{}, p), link ? h("a",{class:"btn sm primary pf-open", href:link, target:"_blank", rel:"noopener"}, icon(PLATFORMS[p].icon, 14), `View on ${p} ↗`)
        : h("span",{class:"small muted pf-open"},"No post link yet: add it on the calendar post")),
      h("div",{class:"pf-grid"}, ...ins.map(([k, l, i]) => h("div",{class:"field"}, h("label",{for:i.id}, l), i))),
      h("label",{class:"check-row", for:win.id}, win, h("span",{class:"small"},"Count it as a winner even if the score is lower")))};
  });
  const opt = (id, list, v) => select(id, [["","Not set"], ...list.map(x => [x, x])], v || "");
  const pillar = opt("pf-pillar", cfg.pillars, c.pillar), hook = opt("pf-hook", cfg.hooks, c.hook), cta = opt("pf-cta", cfg.ctas, c.cta);
  const eventDate = input("pf-event", c.eventDate || "", {type:"date"});
  const repTo = opt("pf-rto", REPURPOSE_TO, c.repurposeTo), repSt = opt("pf-rst", REPURPOSE_STATUS, c.repurposeStatus);
  const founder = input("pf-founder", c.founder, {placeholder:"e.g. Sarah Dooley"}), learn = textarea("pf-learn", c.learned, 2, "What worked or didn't: the hook, the length, the call to action…");
  const msg = h("div",{class:"cmp-status"});
  openDrawer(`Numbers · ${c.title}`, [
    postPreview(c, false),
    h("p",{class:"small muted", style:"margin:0"},"Check the post the day after it goes up, and again a week later. Type what the post shows; leave a box empty if it's hidden."),
    ...boxes.map(b => b.el),
    h("div",{class:"form-sec"},"What it was"),
    h("div",{class:"fields"}, field("Content pillar", pillar), field("Hook", hook), field("Call to action", cta), field("Founder featured", founder),
      field("Event date (the FIESTA it came from)", eventDate), field("Repurpose to", repTo), field("Repurpose status", repSt), field("What we learned", learn, true)),
    h("div",{class:"d-actions"}, h("button",{class:"link", type:"button", onclick:() => { closeDrawer(); openItem(id); }},"Open the post"),
      h("button",{class:"btn primary", type:"button", onclick:async () => {
        const perf = {}, perfWinner = {};
        for (const b of boxes){
          const m = {};
          // an emptied box is saved as null so the old number really goes away
          for (const [k, l, i] of b.ins){ const v = i.value.replace(/[,\s]/g, ""); if (v === ""){ m[k] = null; continue; } if (isNaN(+v)){ msg.textContent = `${b.p}: ${l} needs a number.`; return; } m[k] = +v; }
          m.recordedAt = new Date().toISOString(); perf[b.p] = m; perfWinner[b.p] = b.win.checked;
        }
        if (realAdmin() && S.preview){ closeDrawer(); toast("Preview: nothing was saved."); return; }
        const tagsNow = {"Content pillar":[c.pillar, pillar.value], Hook:[c.hook, hook.value], "Call to action":[c.cta, cta.value], "Founder featured":[c.founder, founder.value.trim()],
          "Event date":[c.eventDate, eventDate.value], "Repurpose to":[c.repurposeTo, repTo.value], "Repurpose status":[c.repurposeStatus, repSt.value], Notes:[c.learned, learn.value.trim()]};
        try{
          await db.collection("content").doc(id).update({perf, perfWinner,
            pillar:pillar.value, hook:hook.value, cta:cta.value, founder:founder.value.trim(),
            eventDate:eventDate.value, repurposeTo:repTo.value, repurposeStatus:repSt.value, learned:learn.value.trim(), updatedAt:new Date().toISOString()});
          for (const b of boxes){ const old = c.perf?.[b.p] || {};
            for (const [k, l] of fieldsFor(b.p)) await logEdit(c, b.p, l, old[k] ?? null, perf[b.p][k]);
            await logEdit(c, b.p, "Mark winner", !!c.perfWinner?.[b.p], perfWinner[b.p]); }
          for (const [l, [a, b]] of Object.entries(tagsNow)) await logEdit(c, "", l, a || "", b || "");
          closeDrawer(); toast("Numbers saved.");
        }catch(e){ msg.textContent = dbErr(e); }
      }},"Save numbers")), msg,
    editsFor(id).length ? h("details",{class:"hist-box"}, h("summary",{}, `History · ${editsFor(id).length} change${editsFor(id).length === 1 ? "" : "s"}`),
      h("ul",{class:"hist"}, ...editsFor(id).slice(0, 30).map(e => editLine(e, false)))) : null
  ]);
}
// shown inside a post's drawer
export function perfSection(c){
  if (!c.id || !c.platforms.some(p => TRACKED.includes(p))) return null;
  const rows = funnelRows().filter(r => r.c.id === c.id);
  return h("section",{class:"d-thread"},
    h("div",{class:"d-sec spread"}, h("h3",{},"Performance"), h("button",{class:"link", type:"button", onclick:() => openPerf(c.id)}, rows.some(r => r.m) ? "Edit numbers" : "+ Add numbers")),
    h("div",{class:"pf-sum"}, ...rows.map(r => h("div",{class:"pf-line"}, icon(PLATFORMS[r.p].icon, 14), h("b",{}, r.p),
      r.score == null ? h("span",{class:"muted small"}, r.m?.views24 != null ? `${r.m.views24} views at 24 h · 7-day numbers not in yet` : "No numbers yet")
        : [h("span",{class:"small"}, `${r.index ? r.index.toFixed(1) + "× the engagement of a usual post" : "first post of its kind"}`), r.winner ? h("span",{class:"pill ok"},"Winner") : null,
          h("span",{class:"pf-why"}, explainIndex(r))]))));
}

/* ---------- winners → newsletter ---------- */
// newsletter issues are the Newsletter posts on the calendar; the features picked for an issue live on that issue
const issues = () => posts().filter(c => c.platform === "Newsletter" && c.publishDate).sort((a, b) => a.publishDate.localeCompare(b.publishDate));
export const nextIssue = () => issues().find(c => c.publishDate >= today());
const lastIssueBefore = d => issues().filter(c => c.publishDate < d).pop();
const pickedIn = c => (c.features || []).map(f => f.postId);
async function pickFor(issue, postId, add){
  const raw = S.content.find(x => x.id === issue.id), cur = raw.features || [];
  const features = add ? [...cur.filter(f => f.postId !== postId), {postId, pickedBy:S.meId, at:new Date().toISOString()}] : cur.filter(f => f.postId !== postId);
  try{ await db.collection("content").doc(issue.id).update({features}); toast(add ? `Added to ${issue.title} · ${fmtShort(issue.publishDate)}.` : "Taken out of the newsletter."); }
  catch(e){ toast(dbErr(e)); }
}
const canPick = issue => isAdmin() || ownersFor(issue).includes(S.meId);

// a post that went to Instagram and LinkedIn: one entry with both results, starred when it won on both
function crossPosts(rows){
  const by = new Map();
  for (const r of rows) if (r.score != null){ if (!by.has(r.c.id)) by.set(r.c.id, {c:r.c, date:r.date}); by.get(r.c.id)[r.p] = r; }
  return [...by.values()].filter(x => TRACKED.every(p => x[p]));
}
// days since the post went up; the 7-day numbers (and the winner call) come on day 7
const ageOf = r => Math.round((parse(today()) - parse(r.date)) / 864e5);
export const verdict = r => r.winner ? ["win", "Winner"] : r.index == null ? (r.score == null && ageOf(r) < 7 ? ["wait", `Day ${ageOf(r)} of 7`] : ["none", r.score == null ? "No numbers yet" : "First of its kind"]) : r.index >= 1 ? ["mid", "Above usual"] : ["low", "Below usual"];
const resultPill = r => { const [tone, label] = verdict(r);
  const why = tone === "wait" ? `The week isn't over yet. The 7-day numbers land on ${fmtShort(ymd(addDays(parse(r.date), 7)))}; then this shows whether it won.` : explainIndex(r);
  return h("span",{class:"res " + tone, title:why}, label, r.index ? h("small",{}, ` ${r.index.toFixed(1)}×`) : null); };
/* ---------- the page ---------- */
const pct = (a, b) => b ? Math.round(a / b * 100) : 0;
const PERIODS = [["30","Last 30 days"],["90","Last 90 days"],["year","This year"],["all","All time"]];
// "more than usual": how a post's engagement compares with the middle post of its platform's last 30 days
const times = r => r.index ? `${r.index.toFixed(1)}×` : "—";
// period and platform filters shared by both tabs
export function filterBar(rows){
  normalizeFilters();
  const pick = (id, list, cur, set) => { const el = select(id, list, cur); el.className = "an-sel"; el.onchange = () => { set(el.value); renderMain(); }; return el; };
  const menu = h("div",{class:"an-menu", hidden:true},
    h("button",{type:"button", onclick:() => { menu.hidden = true; downloadCsv(rows); }},"Download for Excel"),
    isAdmin() ? h("button",{type:"button", onclick:() => { menu.hidden = true; openImport(); }},"Import a tracker file") : null,
    isAdmin() ? h("button",{type:"button", onclick:() => { menu.hidden = true; openSettings(); }},"Rules & tags") : null);
  const more = h("button",{class:"icon-btn an-more", type:"button", "aria-label":"More", onclick:ev => { ev.stopPropagation(); menu.hidden = !menu.hidden;
    if (!menu.hidden) setTimeout(() => document.addEventListener("click", () => { menu.hidden = true; }, {once:true}), 0); }}, "⋯");
  return h("div",{class:"an-filters"},
    pick("an-plat", [["all","All platforms"], ...TRACKED.map(p => [p, p])], S.fnPlat, v => { S.fnPlat = v; }),
    pick("an-period", PERIODS, S.fnPeriod, v => { S.fnPeriod = v; }),
    h("div",{class:"an-more-wrap"}, more, menu));
}
function normalizeFilters(){
  if (!["all", ...TRACKED].includes(S.fnPlat)) S.fnPlat = "all";
  if (!PERIODS.some(([k]) => k === S.fnPeriod)) S.fnPeriod = "year";
}
function filtered(){
  normalizeFilters();
  const from = S.fnPeriod === "all" ? "" : S.fnPeriod === "year" ? today().slice(0, 4) + "-01-01" : ymd(addDays(parse(today()), -+S.fnPeriod));
  const all = funnelRows(), rows = all.filter(r => (S.fnPlat === "all" || r.p === S.fnPlat) && r.date >= from);
  return {all, rows, scored:rows.filter(r => r.score != null)};
}
const engaged = m => m ? (m.likes || 0) + (m.comments || 0) + (m.shares || 0) + (m.saves || 0) : 0;
const big = n => n >= 10000 ? `${(n / 1000).toFixed(0)}K` : n >= 1000 ? `${(n / 1000).toFixed(1)}K` : n.toLocaleString("en-US");
// simple monthly bars; the newest month in full colour
function monthBars(title, sub, rows, valueOf){
  const g = new Map(); for (const r of rows){ const k = r.date.slice(0, 7); g.set(k, (g.get(k) || 0) + valueOf(r)); }
  const months = [...g].sort((a, b) => a[0].localeCompare(b[0])).slice(-12), hi = Math.max(1, ...months.map(([, v]) => v));
  return h("section",{class:"card pv-chart"}, h("div",{class:"card-h"}, h("h3",{}, title), h("span",{class:"small muted"}, sub)),
    months.length < 2 ? h("div",{class:"empty"},"Shows once there are two months of numbers.")
      : h("div",{class:"pv-bars"}, ...months.map(([k, v], i) => h("div",{class:"pv-col" + (i === months.length - 1 ? " end" : ""), title:`${parse(k + "-01").toLocaleDateString("en-US",{month:"long"})}: ${v.toLocaleString("en-US")}`},
        h("span",{class:"pv-v"}, big(v)), h("div",{class:"pv-track"}, h("i",{style:`height:${Math.max(3, v / hi * 100)}%`})),
        h("span",{class:"pv-m"}, parse(k + "-01").toLocaleDateString("en-US",{month:"short"}))))));
}

// Performance: how our posts are doing, for anyone on the team
// "What wins": one line per tag group with the tag that wins most often, and the pillar to avoid
function whatWins(scored){
  const base = pct(scored.filter(r => r.winner).length, scored.length);
  const rank = keyFn => { const g = new Map(); for (const r of scored){ const k = keyFn(r); if (!k) continue; if (!g.has(k)) g.set(k, []); g.get(k).push(r); }
    return [...g].filter(([, rs]) => rs.length >= 3).map(([k, rs]) => ({k, n:rs.length, w:rs.filter(r => r.winner).length})).map(x => ({...x, rate:pct(x.w, x.n)}))
      .sort((a, b) => b.rate - a.rate || b.n - a.n); };
  const lines = [["Pillar", r => r.c.pillar], ["Format", r => r.c.format], ["Hook", r => r.c.hook], ["Call to action", r => r.c.cta],
    ["Day", r => parse(r.date).toLocaleDateString("en-US",{weekday:"long"})]].map(([label, fn]) => { const g = rank(fn); return g[0] && g[0].rate > base ? [label, g[0]] : null; }).filter(Boolean);
  const pil = rank(r => r.c.pillar), weak = pil.length > 1 ? pil[pil.length - 1] : null;
  if (weak && weak.rate < base) lines.push(["Post less", weak]);
  return {base, lines};
}

// Dashboard: one screen for the meeting and for whoever posts: the summary, your to-do, the winners and what wins
export function viewFunnel(){
  const {rows, scored} = filtered(), mine = needsNumbers(true), all = isAdmin() ? needsNumbers(false) : mine;
  const winners = [...new Map(scored.filter(r => r.winner).sort((a, b) => (b.index || 0) - (a.index || 0)).map(r => [r.c.id, r])).values()];
  const {base, lines} = whatWins(scored);
  const issue = nextIssue(), picked = issue ? pickedIn(issue) : [];
  const recent = scored.slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8);
  const fanCount = new Map(); for (const r of scored) for (const u of r.m?.commenters || []) fanCount.set(u, (fanCount.get(u) || 0) + 1);
  const fans = [...fanCount].sort((a, b) => b[1] - a[1]).slice(0, 3);
  const toSheet = () => { S.anTab = "sheet"; renderMain(); };
  const nlBtn = r => issue && canPick(issue) ? (picked.includes(r.c.id)
    ? h("button",{class:"db-nl on", type:"button", title:"In the next newsletter (click to take out)", onclick:ev => { ev.stopPropagation(); pickFor(issue, r.c.id, false); }},"✓ Newsletter")
    : h("button",{class:"db-nl", type:"button", title:`Add to the ${fmtShort(issue.publishDate)} newsletter`, onclick:ev => { ev.stopPropagation(); pickFor(issue, r.c.id, true); }},"+ Newsletter")) : null;
  // winners as pictures: the post itself, its multiplier on top
  const tile = (r, i) => { const pic = r.c.igThumb || firstThumb(r.c);
    const img = pic ? h("img",{src:pic, alt:"", loading:"lazy", referrerpolicy:"no-referrer"}) : null;
    if (img) img.onerror = () => img.replaceWith(h("span",{class:"db-ph"}, icon(PLATFORMS[r.p].icon, 22)));
    return h("div",{class:"db-tile"},
      h("button",{class:"db-pic", type:"button", onclick:() => openPerf(r.c.id), title:explainIndex(r)}, img || h("span",{class:"db-ph"}, icon(PLATFORMS[r.p].icon, 22)),
        h("span",{class:"db-rank"}, i + 1), h("span",{class:"db-mult"}, `${r.index ? r.index.toFixed(1) : "★"}×`.replace("★×","★")), nlBtn(r)),
      h("button",{class:"db-cap", type:"button", onclick:() => openPerf(r.c.id)}, h("span",{class:"db-t"}, r.c.title),
        h("span",{class:"db-m"}, `${fmtShort(r.date)} · ${(r.m?.views || 0).toLocaleString("en-US")} views`))); };
  // share of posts that won, month by month (one series: no legend; hover for the numbers)
  const months = (() => { const g = new Map();
    for (const r of scored){ const k = r.date.slice(0, 7); if (!g.has(k)) g.set(k, {n:0, w:0}); const x = g.get(k); x.n++; if (r.winner) x.w++; }
    return [...g].sort((a, b) => a[0].localeCompare(b[0])).slice(-12).map(([k, x]) => ({k, ...x, rate:pct(x.w, x.n)})); })();
  const hi = Math.max(50, ...months.map(m => m.rate));
  const mLabel = (k, long) => parse(k + "-01").toLocaleDateString("en-US", long ? {month:"long", year:"numeric"} : {month:"short"});
  const tip = h("div",{class:"db-tip", hidden:true});
  const chart = h("div",{class:"db-chart", role:"img", "aria-label":`Share of posts that won each month: ${months.map(m => `${mLabel(m.k, true)} ${m.rate}%`).join(", ")}`},
    h("div",{class:"db-base", style:`bottom:${base / hi * 100}%`}, h("span",{}, `avg ${base}%`)),
    ...months.map((m, i) => { const col = h("div",{class:"db-col" + (i === months.length - 1 ? " end" : "")},
        h("div",{class:"db-bar", style:`height:${Math.max(2, m.rate / hi * 100)}%`}), h("span",{class:"db-ml"}, mLabel(m.k)));
      col.addEventListener("pointerenter", () => { tip.replaceChildren(h("div",{class:"small muted"}, mLabel(m.k, true)), h("b",{}, `${m.rate}% won`), h("div",{class:"small muted"}, `${m.w} of ${m.n} posts`));
        tip.hidden = false; tip.style.left = `${(i + .5) / months.length * 100}%`; });
      col.addEventListener("pointerleave", () => { tip.hidden = true; });
      return col; }), tip);
  // what wins: each finding as a bar of its win share, with the overall average marked
  const ww = ([label, x]) => h("div",{class:"ww" + (label === "Post less" ? " less" : "")},
    h("div",{class:"ww-h"}, h("span",{class:"ww-l"}, label), h("b",{}, x.k), h("span",{class:"ww-n"}, h("b",{}, `${x.rate}%`), ` ${x.w} of ${x.n}`)),
    h("div",{class:"ww-track"}, h("div",{class:"ww-fill", style:`width:${x.rate}%`}), h("i",{class:"ww-avg", style:`left:${base}%`, title:`Average: ${base}%`})));
  return [
    h("div",{class:"db-hero"},
      h("div",{class:"db-big"}, h("span",{class:"db-kicker"},"Win rate"), h("div",{class:"db-num"}, `${base}%`),
        h("p",{}, h("b",{}, winners.length), ` of ${scored.length} posts with numbers won`, h("br"), h("span",{class:"muted"}, `${rows.length} posts in this period`)),
        h("p",{class:"db-def"}, "A winner gets 1.5× the engagement of a usual post or more.")),
      months.length > 1 ? h("div",{class:"db-trend"}, h("span",{class:"db-kicker"},"Share that won, by month"), chart) : null),
    all.length ? h("button",{class:"db-todo", type:"button", onclick:() => { fillNumbers(mine.length ? mine : all); renderMain(); }},
      h("b",{}, mine.length ? `You have ${mine.length} post${mine.length === 1 ? "" : "s"} to add numbers to` : `${all.length} post${all.length === 1 ? " needs" : "s need"} numbers`),
      h("span",{}, (mine.length ? mine : all).slice(0, 3).map(d => d.c.title.slice(0, 32)).join(" · ")), h("span",{class:"db-go"},"Open the sheet →")) : null,
    h("section",{class:"card db-winners"}, h("div",{class:"card-h"}, h("h3",{},"Winners"), winners.length > 6 ? h("button",{class:"link", type:"button", onclick:() => { S.clWinners = true; toSheet(); }}, `See all ${winners.length}`) : null),
      winners.length ? h("div",{class:"db-gal"}, ...winners.slice(0, 6).map(tile)) : h("div",{class:"empty"},"No winners in this period yet.")),
    h("div",{class:"db-grid"},
      h("section",{class:"card"}, h("div",{class:"card-h"}, h("h3",{},"What wins"), h("span",{class:"small muted"},"share of posts that won · ┆ average")),
        lines.length ? h("div",{class:"ww-list"}, ...lines.map(ww))
          : h("div",{class:"empty"},"Tag posts (pillar, hook, call to action) in the sheet; patterns show up after about six posts."),
        fans.length ? h("p",{class:"db-foot"}, h("b",{},"Comments most: "), fans.map(([u, n]) => `@${u} (${n})`).join(", ")) : null),
      h("section",{class:"card"}, h("div",{class:"card-h"}, h("h3",{},"Latest posts"), h("button",{class:"link", type:"button", onclick:toSheet},"Open the full sheet →")),
        recent.length ? h("div",{class:"list"}, ...recent.slice(0, 6).map(r => h("button",{class:"db-row", type:"button", onclick:() => openPerf(r.c.id)},
          h("span",{class:"db-rd"}, fmtShort(r.date)), h("span",{class:"db-t1"}, r.c.title),
          h("span",{class:"db-v"}, r.m?.views == null ? "—" : `${r.m.views.toLocaleString("en-US")} views`), h("span",{class:"db-res"}, resultPill(r)))))
          : h("div",{class:"empty"},"Posts with numbers show up here.")))
  ];
}

/* ---------- Sheet: the tracker, readable, editable in place ---------- */
// one line per post per platform, grouped by month. The main columns show by default; "All columns" adds every
// other column of the Google Sheet tracker, all editable here (the sheet copies the hub every 5 minutes).
const SHEET_MAIN = [["views","Views"],["likes","Likes"],["comments","Comments"],["shares","Shares"],["saves","Saves"]];
const SHEET_MORE = [["views24","Views 24h"],["followers","Followers"],["clicks","Clicks"]];
const SHEET_TAIL = ["Format","Founder","Event date","Pillar","Hook","Call to action","Link","Mark winner","Repurpose to","Repurpose status","Notes"];
// what each header means, shown on hover
const SHEET_TIPS = {Views:"Views 7 days after it went up", "Views 24h":"Views the day after it went up", Likes:"Likes after 7 days", Comments:"Comments after 7 days",
  Shares:"Shares after 7 days", Saves:"Saves after 7 days (Instagram only)", Followers:"Account followers on the day you checked", Clicks:"Link clicks after 7 days",
  Result:"Winner = 1.5× the engagement of a usual post or more", "Event date":"The FIESTA event the post came from",
  "Mark winner":"Tick to count it as a winner even if the score is lower", "Repurpose to":"Where this post gets reused next", Notes:"What worked or didn't"};
// hold re-renders only while a cell is being typed in (a clicked button like "All columns" must still redraw)
setHoldRender(() => S.view === "analytics" && !!document.activeElement?.matches?.(".sheet input:not([type=checkbox]), .sheet select, .sheet textarea"));
export function viewSheet(){
  const {rows} = filtered(), cfg = funnelCfg(), wide = !!S.shAll;
  const term = (S.clQuery || "").toLowerCase();
  const list = rows.filter(r => (!S.clWinners || r.winner) && (!term || [r.c.title, r.c.founder, r.c.pillar, r.c.hook, r.c.cta, r.c.format, r.p].join(" ").toLowerCase().includes(term)))
    .sort((a, b) => b.date.localeCompare(a.date));
  const canEdit = () => !!S.access;   // anyone on the team; each change is in the edit history
  // every edit saves on its own; the cell flashes green so it's clear it went through
  // log = [cell label, old value, new value, platform-specific?] for the edit history
  const save = async (r, patch, el, log) => {
    const td = el?.closest("td");
    try{ await db.collection("content").doc(r.c.id).update({...patch, updatedAt:new Date().toISOString()});
      if (td){ td.classList.remove("saved"); void td.offsetWidth; td.classList.add("saved"); }
      if (log) logEdit(r.c, log[3] === false ? "" : r.p, log[0], log[1], log[2]); }
    catch(e){ toast(dbErr(e)); }
  };
  const tip = (td, r, label, perPlatform = true) => { const t = lastEditTip(r.c.id, perPlatform ? r.p : null, label); if (t){ td.title = t; td.classList.add("edited"); } return td; };
  const LABEL = Object.fromEntries(FIELDS);
  const numCell = (r, k) => {
    const td = numCell0(r, k), f = needOf(r);
    if (f && r.m?.[k] == null && (f.step === "24" ? k === "views24" : SHEET_MAIN.some(([x]) => x === k)) && !td.classList.contains("na")) td.classList.add("need");
    return td;
  };
  // the posts to fill in, when you came from "Add numbers" (Home or the dashboard)
  const fx = S.shFocus && Date.now() < S.shFocus.until ? S.shFocus : null;
  const needOf = r => fx && fx.list.find(x => x.id === r.c.id && x.p === r.p);
  const numCell0 = (r, k) => {
    const v = r.m?.[k];
    if (k === "saves" && r.p !== "Instagram") return h("td",{class:"num na", title:"LinkedIn doesn't show saves"},"");
    // the first week: Instagram's running number, greyed, until the 7-day number lands
    const lv = v == null ? r.m?.live?.[k] : null, soFar = lv == null ? "—" : lv.toLocaleString("en-US");
    const liveTip = lv == null ? null : `So far: ${soFar} (from Instagram, updates every hour). The 7-day number lands on ${fmtShort(ymd(addDays(parse(r.date), 7)))} and counts toward winners.`;
    if (!canEdit(r.c)) return h("td",{class:"num" + (lv != null ? " live" : ""), title:liveTip}, v == null ? soFar : v.toLocaleString("en-US"));
    const i = h("input",{class:"sh-in", inputmode:"numeric", placeholder:soFar, title:liveTip, "aria-label":`${k} for ${r.c.title}`}); i.value = v == null ? "" : v.toLocaleString("en-US");
    i.onfocus = () => { i.value = v == null ? "" : String(v); i.select(); };
    i.onchange = () => { const t = i.value.replace(/[,\s]/g, ""); if (t !== "" && isNaN(+t)){ i.value = v == null ? "" : String(v); toast("Numbers only."); return; }
      save(r, {perf:{[r.p]:{[k]:t === "" ? null : +t, recordedAt:new Date().toISOString()}}}, i, [LABEL[k], v ?? null, t === "" ? null : +t]); };
    return tip(h("td",{class:"num ed"}, i), r, LABEL[k]);
  };
  const tagCell = (r, key, opts) => {
    if (!canEdit(r.c)) return h("td",{}, r.c[key] || "");
    const sel = select(null, [["","—"], ...opts.map(x => [x, x])], r.c[key] || ""); sel.className = "sh-sel"; sel.setAttribute("aria-label", `${key} for ${r.c.title}`);
    const label = {pillar:"Content pillar", hook:"Hook", cta:"Call to action"}[key];
    sel.onchange = () => save(r, {[key]:sel.value}, sel, [label, r.c[key] || "", sel.value, false]);
    return tip(h("td",{class:"ed"}, sel), r, label, false);
  };
  // free text: saved when the box loses focus; an emptied box clears the field
  const textCell = (r, value, label, patchOf, opts = {}) => {
    if (!canEdit(r.c)) return h("td",{class:opts.cls || null}, opts.show ? opts.show(value) : value || "");
    const i = h("input",{class:"sh-in sh-tx" + (opts.wide ? " wide" : ""), type:opts.type || "text", placeholder:"—", "aria-label":`${label} for ${r.c.title}`}); i.value = value || "";
    i.onchange = () => { const v = i.value.trim(); if (opts.check && v && !opts.check(v)){ i.value = value || ""; toast(opts.bad); return; } save(r, patchOf(v), i, [label, value || "", v, !!opts.perPlatform]); };
    return tip(h("td",{class:"ed"}, i), r, label, !!opts.perPlatform);
  };
  const listCell = (r, value, label, opts, patchOf, perPlatform) => {
    if (!canEdit(r.c)) return h("td",{}, value || "");
    const sel = select(null, [["","—"], ...[...new Set([...opts, ...(value ? [value] : [])])].map(x => [x, x])], value || ""); sel.className = "sh-sel"; sel.setAttribute("aria-label", `${label} for ${r.c.title}`);
    sel.onchange = () => save(r, patchOf(sel.value), sel, [label, value || "", sel.value, !!perPlatform]);
    return tip(h("td",{class:"ed"}, sel), r, label, !!perPlatform);
  };
  const winCell = r => {
    const on = !!r.c.perfWinner?.[r.p];
    if (!canEdit(r.c)) return h("td",{class:"ctr"}, on ? "✓" : "");
    const cb = h("input",{type:"checkbox", class:"sh-cb", "aria-label":`Count ${r.c.title} as a winner`}); cb.checked = on;
    cb.onchange = () => save(r, {perfWinner:{[r.p]:cb.checked}}, cb, ["Mark winner", on, cb.checked]);
    return tip(h("td",{class:"ed ctr", title:"Count it as a winner even if the score is lower"}, cb), r, "Mark winner");
  };
  const tail = r => [
    listCell(r, r.c.formats?.[r.p] || r.c.format, "Format", PLATFORMS[r.p].formats, v => v ? {formats:{[r.p]:v}} : {}, true),
    textCell(r, r.c.founder, "Founder featured", v => ({founder:v})),
    textCell(r, r.c.eventDate, "Event date", v => ({eventDate:v}), {type:"date", show:v => v ? fmtShort(v) : ""}),
    tagCell(r, "pillar", cfg.pillars), tagCell(r, "hook", cfg.hooks), tagCell(r, "cta", cfg.ctas),
    textCell(r, r.c.postUrls?.[r.p], "Link", v => ({postUrls:{[r.p]:v}}), {wide:true, perPlatform:true, check:v => !!safeUrl(v), bad:"Paste the full link (https://…).",
      show:v => safeUrl(v) ? h("a",{href:safeUrl(v), target:"_blank", rel:"noopener"},"Open ↗") : "—"}),
    winCell(r),
    listCell(r, r.c.repurposeTo, "Repurpose to", REPURPOSE_TO, v => ({repurposeTo:v})),
    listCell(r, r.c.repurposeStatus, "Repurpose status", REPURPOSE_STATUS, v => ({repurposeStatus:v})),
    textCell(r, r.c.learned, "Notes", v => ({learned:v}), {wide:true})
  ];
  const q = input("sh-q", S.clQuery || "", {placeholder:"Search posts…", "aria-label":"Search the sheet"});
  q.onchange = () => { S.clQuery = q.value; renderMain(); };
  const chip = (label, on, flip) => h("button",{class:"fchip sh-chip", type:"button", "aria-pressed":String(on), onclick:() => { flip(); renderMain(); }}, label);
  const head = ["Date","Post", ...SHEET_MAIN.map(([, l]) => l), "Result", ...(wide ? [...SHEET_MORE.map(([, l]) => l), ...SHEET_TAIL] : [])];
  const numCols = new Set([...SHEET_MAIN, ...SHEET_MORE].map(([, l]) => l));
  const body = [];
  let month = "";
  for (const r of list){
    if (r.date.slice(0, 7) !== month){ month = r.date.slice(0, 7);
      const inMonth = list.filter(x => x.date.slice(0, 7) === month), w = inMonth.filter(x => x.winner).length;
      body.push(h("tr",{class:"sh-month"}, h("td",{colspan:String(head.length)}, h("b",{}, parse(month + "-01").toLocaleDateString("en-US",{month:"long", year:"numeric"})),
        h("span",{}, `${inMonth.length} post${inMonth.length === 1 ? "" : "s"} · ${w} winner${w === 1 ? "" : "s"}`)))); }
    body.push(h("tr",{class:"sh-row" + (r.winner ? " win" : "") + (needOf(r) ? " need" : ""), onclick:ev => { if (!ev.target.closest("input, select, a, button")) openPerf(r.c.id); }},
      h("td",{class:"sh-date"}, fmtShort(r.date)),
      h("td",{class:"sh-post"}, h("button",{class:"sh-title", type:"button", title:"Open the post's numbers", onclick:() => openPerf(r.c.id)}, icon(PLATFORMS[r.p].icon, 13), h("span",{}, r.c.title)),
        h("span",{class:"sh-sub"}, [r.c.format, r.c.pillar].filter(Boolean).join(" · "))),
      ...SHEET_MAIN.map(([k]) => numCell(r, k)),
      h("td",{class:"sh-res"}, resultPill(r)),
      ...(wide ? [...SHEET_MORE.map(([k]) => numCell(r, k)), ...tail(r)] : [])));
  }
  const box = h("section",{class:"card sheet"},
    h("div",{class:"sh-tools"}, q, chip("Winners only", !!S.clWinners, () => { S.clWinners = !S.clWinners; }), chip("All columns", wide, () => { S.shAll = !S.shAll; }),
      h("span",{class:"sh-hint"}, `${list.length} rows`),
      h("button",{class:"btn sm", type:"button", title:"Who changed what, newest first", onclick:openHistory},"History")),
    h("div",{class:"sh-scroll"}, h("table",{class:"sh-tbl" + (wide ? " wide" : "")},
      h("thead",{}, h("tr",{}, ...head.map(c => h("th",{class:numCols.has(c) ? "num" : null, title:SHEET_TIPS[c] || null}, c)))),
      h("tbody",{}, ...(body.length ? body : [h("tr",{}, h("td",{colspan:String(head.length), class:"empty"},"Nothing matches."))])))),
    h("p",{class:"sh-foot"}, h("b",{},"Editing: "), "click any cell and type; it saves when you leave the cell (it flashes green). Every change is kept in History; hover a cell to see who changed it last. Posts come in from the calendar (and the Instagram sync). ",
      wide ? null : "Turn on All columns for format, event date, pillar, link, repurpose and notes. ", "The Google Sheet copies this every 5 minutes.",
      h("br",{}), h("b",{},"Result: "), "Winner = 1.5× the engagement of a usual post or more (a usual post is the middle one from the 30 days before). Engagement counts likes, comments twice, shares and saves three times. Hover a result for the math."));
  // when the cursor leaves the sheet, catch up on any updates that arrived while typing
  box.addEventListener("focusout", ev => { if (!box.contains(ev.relatedTarget)) setTimeout(releaseRender, 0); });
  if (fx){
    const first = !fx.scrolled; fx.scrolled = true;
    setTimeout(() => {
      const row = box.querySelector("tr.need");
      if (!first || !row) return;
      const r = row.getBoundingClientRect();   // bring it to the middle of the window only if it's out of sight
      if (r.top < 80 || r.bottom > innerHeight) window.scrollTo({top:scrollY + r.top - innerHeight / 2, behavior:"smooth"});
    }, 60);
    // the light fades by itself
    setTimeout(() => box.querySelectorAll(".need").forEach(e => e.classList.remove("need")), Math.max(0, fx.until - Date.now()));
  }
  return [box];
}

// posts' views and engagement per month (shown on the Monthly tab, above the account totals)
export function postMonthCharts(){
  const {scored} = filtered();
  return h("div",{class:"pv-two"},
    monthBars("Post views by month", "All posts that month", scored, r => r.m?.views || 0),
    monthBars("Post engagement by month", "Likes + comments + shares + saves", scored, r => engaged(r.m)));
}

// Newsletter picks: the winners since the last issue, ready to choose from at the Wednesday meeting
export function viewNewsletterPicks(){
  const {all} = filtered();
  const issue = nextIssue(), since = issue ? (lastIssueBefore(issue.publishDate)?.publishDate || ymd(addDays(parse(issue.publishDate), -21))) : ymd(addDays(parse(today()), -30));
  const picked = issue ? pickedIn(issue) : [];
  const cycle = all.filter(r => r.date > since && r.date <= today());
  const bothWon = new Set(crossPosts(all).filter(x => x.Instagram.winner && x.LinkedIn.winner).map(x => x.c.id));
  const ranked = [...new Map(cycle.filter(r => r.score != null).sort((a, b) => (b.index || 0) - (a.index || 0)).map(r => [r.c.id, r])).values()];
  const cands = ranked.filter(r => r.winner), waiting = cycle.filter(r => r.score == null).length;
  const pickCard = r => h("article",{class:"nl-card" + (picked.includes(r.c.id) ? " in" : "")},
    h("div",{class:"nl-top"}, icon(PLATFORMS[r.p].icon, 15), h("span",{}, `${r.p} · ${fmtShort(r.date)}`), bothWon.has(r.c.id) ? h("span",{class:"nl-both"},"⭐ Won on both") : null),
    h("button",{class:"nl-title", type:"button", onclick:() => openPerf(r.c.id)}, r.c.title),
    h("div",{class:"nl-big", title:explainIndex(r)}, h("b",{}, times(r)), h("span",{}, "the engagement of a usual post ⓘ")),
    h("div",{class:"nl-stats"}, ...[["likes","likes"],["comments","comments"],["shares","shares"],["views","views"]].filter(([k]) => r.m?.[k] != null).map(([k, l]) => h("span",{}, h("b",{}, r.m[k].toLocaleString("en-US")), " " + l))),
    issue && canPick(issue) ? (picked.includes(r.c.id)
      ? h("button",{class:"btn sm nl-btn in", type:"button", onclick:() => pickFor(issue, r.c.id, false)},"✓ In the newsletter")
      : h("button",{class:"btn sm primary nl-btn", type:"button", onclick:() => pickFor(issue, r.c.id, true)},"+ Add to newsletter"))
      : picked.includes(r.c.id) ? h("span",{class:"pill ok"},"In the newsletter") : null);
  return [
    h("section",{class:"card nl"},
      h("div",{class:"nl-head"},
        h("div",{}, h("h3",{}, issue ? `Picks for the ${fmtShort(issue.publishDate)} newsletter` : "Picks for the next newsletter"),
          h("p",{class:"muted small"}, `Instagram is where we test; the posts people engaged with most since ${fmtShort(since)} are the candidates to feature in the newsletter, with a sponsor right after. Decide at the Wednesday meeting.`)),
        h("div",{class:"nl-count"}, h("b",{}, cands.length), h("span",{}, cands.length === 1 ? "winner" : "winners"), h("small",{}, `${picked.length} picked`))),
      cands.length ? h("div",{class:"nl-grid"}, ...cands.map(pickCard))
        : h("div",{class:"empty"}, waiting ? `No winners yet. ${waiting} post${waiting === 1 ? " is" : "s are"} still waiting for their 7-day numbers.` : "No posts with numbers since the last newsletter yet."),
      !issue ? h("p",{class:"small muted nl-foot"},"Add the next newsletter (Platform: Newsletter) to the calendar and you can add winners to it from here.") : null),
    newsletterNumbers()
  ];
}

/* ---------- newsletter numbers (Mailchimp), the tracker's Newsletter tab ---------- */
// one row per issue on the calendar; typed here, copied to the Google Sheet's Newsletter tab by the sheet sync
export const NL_FIELDS = [["subject","Subject line","t"],["sponsor","Sponsor","t"],["recipients","Recipients"],["hardBounces","Hard bounces"],["softBounces","Soft bounces"],
  ["opens","Unique opens"],["clicks","Unique clicks"],["leadClicks","Clicks on lead feature"],["topLink","Top link","t"],["unsubscribes","Unsubscribes"],
  ["spam","Spam complaints"],["forwards","Forwards"],["replies","Replies"],["newSubs","New subscribers"],["notes","Notes","t"]];
function newsletterNumbers(){
  const list = issues().filter(c => c.publishDate <= ymd(addDays(parse(today()), 14))).reverse();
  const rate = (a, b) => a != null && b ? `${(a / b * 100).toFixed(1)}%` : "—";
  const cell = (c, k, l, text) => {
    const v = c.nl?.[k];
    if (!S.access) return h("td",{class:text ? null : "num"}, v == null || v === "" ? "—" : text ? v : v.toLocaleString("en-US"));
    const i = h("input",{class:"sh-in" + (text ? " sh-tx" : ""), inputmode:text ? null : "numeric", placeholder:"—", "aria-label":`${l}, ${fmtShort(c.publishDate)} newsletter`});
    i.value = v == null ? "" : String(v);
    i.onchange = async () => {
      let t = i.value.trim();
      if (!text){ t = t.replace(/[,\s]/g, ""); if (t !== "" && isNaN(+t)){ i.value = v == null ? "" : String(v); toast("Numbers only."); return; } }
      const nv = text ? t : t === "" ? null : +t;
      try{ await db.collection("content").doc(c.id).update({nl:{[k]:nv}, updatedAt:new Date().toISOString()});
        const td = i.closest("td"); td.classList.remove("saved"); void td.offsetWidth; td.classList.add("saved");
        logEdit(c, "Newsletter", l, v ?? null, nv); }catch(e){ toast(dbErr(e)); }
    };
    const td = h("td",{class:"ed" + (text ? "" : " num")}, i), last = lastEditTip(c.id, "Newsletter", l);
    if (last){ td.title = last; td.classList.add("edited"); }
    return td;
  };
  const delivered = c => c.nl?.recipients == null ? null : c.nl.recipients - (c.nl.hardBounces || 0) - (c.nl.softBounces || 0);
  const box = h("section",{class:"card sheet"},
    h("div",{class:"card-h"}, h("h3",{},"Newsletter numbers"), h("span",{class:"small muted"},"From Mailchimp after each send · the Google Sheet's Newsletter tab copies this")),
    list.length ? h("div",{class:"sh-scroll"}, h("table",{class:"sh-tbl wide"},
      h("thead",{}, h("tr",{}, h("th",{},"Issue"), h("th",{},"Lead feature"), ...NL_FIELDS.map(([k, l, t]) => h("th",{class:t ? null : "num"}, l)), h("th",{class:"num"},"Open rate"), h("th",{class:"num"},"Click rate"))),
      h("tbody",{}, ...list.map(c => { const lead = S.content.find(x => x.id === (c.features || [])[0]?.postId);
        return h("tr",{class:"sh-row"}, h("td",{class:"sh-date"}, fmtShort(c.publishDate)), h("td",{class:"sh-post"}, lead ? h("button",{class:"sh-title", type:"button", onclick:() => openPerf(lead.id)}, h("span",{}, lead.title)) : h("span",{class:"muted"}, c.id === nextIssue()?.id ? "Pick a winner above" : "—")),
          ...NL_FIELDS.map(([k, l, t]) => cell(c, k, l, !!t)), h("td",{class:"num"}, rate(c.nl?.opens, delivered(c))), h("td",{class:"num"}, rate(c.nl?.clicks, delivered(c)))); }))))
      : h("div",{class:"empty"},"Newsletters on the calendar show up here."));
  box.addEventListener("focusout", ev => { if (!box.contains(ev.relatedTarget)) setTimeout(releaseRender, 0); });
  return box;
}
// the content log as a spreadsheet file, same columns as the old tracker (opens in Excel or Google Sheets)
function downloadCsv(rows){
  const cols = ["Post date","Channel","Format","Title or hook","Founder featured","Event date","Content pillar","Hook","Call to action","Link","Views (24 hrs)","Views (7 days)","Followers",
    "Likes","Comments","Shares","Saves","Clicks","Score","Typical score","vs typical","Winner","Repurpose to","Repurpose status","What we learned"];
  const q = v => { const s = v == null ? "" : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const lines = [cols, ...rows.slice().reverse().map(r => [r.date, r.p, r.c.formats?.[r.p] || r.c.format, r.c.title, r.c.founder, r.c.eventDate, r.c.pillar, r.c.hook, r.c.cta, r.c.postUrls?.[r.p],
    r.m?.views24, r.m?.views, r.m?.followers, r.m?.likes, r.m?.comments, r.m?.shares, r.m?.saves, r.m?.clicks,
    r.score == null ? "" : (r.score * 100).toFixed(2), r.typical == null ? "" : (r.typical * 100).toFixed(2), r.index == null ? "" : r.index.toFixed(2), r.winner ? "WINNER" : "", r.c.repurposeTo, r.c.repurposeStatus, r.c.learned])];
  const blob = new Blob(["﻿" + lines.map(l => l.map(q).join(",")).join("\r\n")], {type:"text/csv;charset=utf-8"});
  const a = h("a",{href:URL.createObjectURL(blob), download:`FIESTA content log ${today()}.csv`}); document.body.append(a); a.click(); a.remove();
}

/* ---------- admin: rules, tags and import ---------- */
function openSettings(){
  const c = funnelCfg(), msg = h("div",{class:"cmp-status"});
  const n = (id, v) => input(id, String(v), {inputmode:"decimal"});
  const wC = n("fs-wc", c.weights.comments), wS = n("fs-ws", c.weights.shares), wV = n("fs-wv", c.weights.saves), bar = n("fs-bar", c.winnerBar), win = n("fs-win", c.windowDays);
  const list = (id, v) => textarea(id, v.join("\n"), 5, "One per line");
  const pil = list("fs-pil", c.pillars), hk = list("fs-hook", c.hooks), ct = list("fs-cta", c.ctas);
  const who = h("div",{class:"owners"}, ...S.team.map(t => { const cb = h("input",{type:"checkbox", id:"fs-n-" + t.id, value:t.id}); cb.checked = c.notifyOnPublish.includes(t.id); return h("label",{for:cb.id}, cb, t.name); }));
  openDrawer("Rules & tags", [
    h("div",{class:"form-sec"},"Score"),
    h("div",{class:"fields"}, field("A comment counts as … likes", wC), field("A share counts as … likes", wS), field("A save counts as … likes", wV),
      field("Winner when the score is at least … × typical", bar), field("Typical = median of the last … days", win)),
    h("div",{class:"form-sec"},"Tags"),
    h("div",{class:"fields"}, field("Content pillars", pil, true), field("Hooks", hk, true), field("Calls to action", ct, true)),
    h("div",{class:"form-sec"},"Who hears when a post goes up"),
    who,
    h("div",{class:"d-actions"}, msg, h("button",{class:"btn primary", type:"button", onclick:async () => {
      const nums = [wC, wS, wV, bar, win].map(i => +i.value);
      if (nums.some(x => isNaN(x) || x <= 0)){ msg.textContent = "The rules need numbers above zero."; return; }
      const lines = t => t.value.split("\n").map(x => x.trim()).filter(Boolean);
      try{ await db.doc("config/funnel").set({weights:{comments:nums[0], shares:nums[1], saves:nums[2]}, winnerBar:nums[3], windowDays:Math.round(nums[4]),
        pillars:lines(pil), hooks:lines(hk), ctas:lines(ct), notifyOnPublish:[...who.querySelectorAll("input:checked")].map(x => x.value)}); closeDrawer(); toast("Saved."); }
      catch(e){ msg.textContent = dbErr(e); }
    }},"Save"))
  ]);
}
// rows exported from the Content Funnel Tracker spreadsheet: each one joins the calendar post from the same day
// (same link, or the one Instagram post of the right format), or becomes a new published post
function openImport(){
  const pick = h("input",{type:"file", id:"fi-file", accept:"application/json,.json"}), msg = h("div",{class:"cmp-status"}), out = h("div",{class:"preview"});
  let plan = null;
  pick.onchange = async () => {
    try{
      const rows = JSON.parse(await pick.files[0].text()).rows || [];
      const used = new Set();
      plan = rows.map(r => {
        const same = posts().filter(c => c.publishDate === r.date && c.platforms.includes(r.platform) && !used.has(c.id));
        const hit = posts().find(c => c.id === r.id) || same.find(c => c.postUrls?.[r.platform] === r.link) || same.find(c => c.format === r.format && !c.perf?.[r.platform]) || (same.length === 1 && !same[0].perf?.[r.platform] ? same[0] : null);
        if (hit) used.add(hit.id);
        return {r, hit};
      });
      const joins = plan.filter(x => x.hit).length;
      out.replaceChildren(h("p",{style:"margin:0"}, h("b",{}, `${rows.length} posts in the file.`), ` ${joins} join a post already on the calendar; ${rows.length - joins} are added as published posts.`));
      go.disabled = !rows.length;
    }catch(e){ msg.textContent = "That file isn't a tracker export."; }
  };
  const go = h("button",{class:"btn primary", type:"button", disabled:true, onclick:async () => {
    go.disabled = true; let done = 0;
    try{
      for (const {r, hit} of plan){
        const perf = {[r.platform]:{...r.perf, recordedAt:r.recordedAt || new Date().toISOString()}};
        const tags = {pillar:r.pillar || "", founder:r.founder || "", learned:r.notes || "", eventDate:r.eventDate || ""};
        if (hit){
          // a post already in the hub keeps everything it has; the file only fills what's missing
          const raw = S.content.find(x => x.id === hit.id), patch = {};
          if (!raw.perf?.[r.platform]) patch.perf = {[r.platform]:perf[r.platform]};
          for (const [k, v] of Object.entries(tags)) if (v && !raw[k]) patch[k] = v;
          if (!raw.postUrls?.[r.platform] && r.link) patch.postUrls = {[r.platform]:r.link};
          if (Object.keys(patch).length) await db.collection("content").doc(hit.id).update({...patch, updatedAt:new Date().toISOString()});
        } else {
          const c = {title:r.title, brand:"FIESTA", platform:r.platform, platforms:[r.platform], format:r.format, formats:{[r.platform]:r.format}, publishDate:r.date,
            status:"published", postUrls:{[r.platform]:r.link}, postUrl:r.link, perf, ...tags, notes:"", driveUrl:"", importedFrom:"tracker"};
          await db.collection("content").doc(r.id).set({...c, ownerIds:ownersFor(normItem(c)), createdAt:new Date().toISOString(), updatedAt:new Date().toISOString()});
        }
        msg.textContent = `Imported ${++done} of ${plan.length}…`;
      }
      closeDrawer(); toast(`Imported ${done} posts.`);
    }catch(e){ msg.textContent = dbErr(e); go.disabled = false; }
  }},"Import");
  openDrawer("Import the tracker", [
    h("p",{class:"muted", style:"margin:0"},"Choose the tracker export (a .json file made from the Content Funnel Tracker spreadsheet). Posts already in the hub keep everything they have and only gain what's missing, so it's safe to import the same file again."),
    h("div",{class:"field"}, h("label",{for:"fi-file"},"Export file"), pick), out,
    h("div",{class:"d-actions"}, msg, go)
  ]);
}
