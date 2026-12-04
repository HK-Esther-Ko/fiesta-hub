// Content funnel: how each post did after a day and a week, which posts won, and what tends to win
// (pillar, format, hook, call to action, weekday). Winners are the candidates for the newsletter.
// Rules follow the team's Content Funnel Tracker:
//   score  = (likes + 2 × comments + 3 × shares + 3 × saves) ÷ followers on the day it was recorded
//   winner = score ≥ 1.5 × the median score of that platform's posts from the 30 days up to it (or marked by hand)
// Weights, the bar, the window and the tag lists live in config/funnel and are edited on the page (admins).
import { S, db, h, icon, isAdmin, realAdmin, renderMain, parse, ymd, today, addDays, daysUntil, fmtShort, safeUrl, BRANDS, PLATFORMS,
  posts, ownersFor, normItem, nameOf, toast, dbErr, openDrawer, closeDrawer, field, input, select, textarea } from "./core.js";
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
      if (age >= 7 && !hasWeek(m)) out.push({c, p, step:"7", age});
      else if (age < 7 && m.views24 == null && !hasWeek(m)) out.push({c, p, step:"24", age});
    }
  }
  return out;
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
      h("div",{class:"pf-head"}, icon(PLATFORMS[p].icon, 16), h("b",{}, p), link ? h("a",{class:"small", href:link, target:"_blank", rel:"noopener"},"Open the post ↗") : h("span",{class:"small muted"},"No post link yet")),
      h("div",{class:"pf-grid"}, ...ins.map(([k, l, i]) => h("div",{class:"field"}, h("label",{for:i.id}, l), i))),
      h("label",{class:"check-row", for:win.id}, win, h("span",{class:"small"},"Count it as a winner even if the score is lower")))};
  });
  const opt = (id, list, v) => select(id, [["","Not set"], ...list.map(x => [x, x])], v || "");
  const pillar = opt("pf-pillar", cfg.pillars, c.pillar), hook = opt("pf-hook", cfg.hooks, c.hook), cta = opt("pf-cta", cfg.ctas, c.cta);
  const founder = input("pf-founder", c.founder, {placeholder:"e.g. Sarah Dooley"}), learn = textarea("pf-learn", c.learned, 2, "What worked or didn't: the hook, the length, the call to action…");
  const msg = h("div",{class:"cmp-status"});
  openDrawer(`Numbers · ${c.title}`, [
    h("p",{class:"small muted", style:"margin:0"},"Check the post the day after it goes up, and again a week later. Type what the post shows; leave a box empty if it's hidden."),
    ...boxes.map(b => b.el),
    h("div",{class:"form-sec"},"What it was"),
    h("div",{class:"fields"}, field("Content pillar", pillar), field("Hook", hook), field("Call to action", cta), field("Founder featured", founder), field("What we learned", learn, true)),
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
        try{
          await db.collection("content").doc(id).update({perf, perfWinner,
            pillar:pillar.value, hook:hook.value, cta:cta.value, founder:founder.value.trim(), learned:learn.value.trim(), updatedAt:new Date().toISOString()});
          closeDrawer(); toast("Numbers saved.");
        }catch(e){ msg.textContent = dbErr(e); }
      }},"Save numbers")), msg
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
// the community's most active voices: commenters the Instagram sync recorded, across the posts in view
function commentersCard(scored){
  const n = new Map();
  for (const r of scored) for (const u of r.m?.commenters || []) n.set(u, (n.get(u) || 0) + 1);
  const top = [...n].sort((a, b) => b[1] - a[1]).slice(0, 10);
  return h("section",{class:"card fn-break"}, h("div",{class:"card-h"}, h("h3",{},"Who comments most"), h("span",{class:"small muted"},"From the Instagram sync")),
    top.length ? h("div",{class:"fn-bars"}, ...top.map(([u, c]) => h("div",{class:"fn-bar"}, h("span",{class:"fn-k"}, "@" + u),
      h("span",{class:"fn-track"}, h("i",{style:`width:${c / top[0][1] * 100}%`})), h("span",{class:"fn-v"}, h("b",{}, c), ` post${c === 1 ? "" : "s"}`))))
      : h("div",{class:"empty"},"Appears once the Instagram sync is running."));
}

/* ---------- content log: the tracker as a clean table ---------- */
// the same columns as the spreadsheet, one line per post; the result column says how it did in plain words
const LOG_SORTS = [["new","Newest"],["best","Best result"],["views","Most views"]];
export const verdict = r => r.winner ? ["win", "Winner"] : r.index != null && r.index >= 1 ? ["mid", "Above usual"] : r.index != null ? ["low", "Below usual"] : ["none", "First of its kind"];
function contentLog(scored){
  if (!scored.length) return null;
  const q = input("cl-q", S.clQuery || "", {placeholder:"Search posts, founders, tags…", "aria-label":"Search the content log"});
  const body = h("tbody",{}), count = h("span",{class:"small muted"});
  const num = (r, k) => h("td",{class:"num"}, r.m?.[k] == null ? "—" : r.m[k].toLocaleString("en-US"));
  const draw = () => {
    const term = (S.clQuery || "").toLowerCase(), sort = S.clSort || "new";
    let list = scored.filter(r => (!S.clWinners || r.winner) && (!term || [r.c.title, r.c.founder, r.c.pillar, r.c.hook, r.c.cta, r.c.format, r.p].join(" ").toLowerCase().includes(term)));
    list = list.slice().sort(sort === "best" ? (a, b) => (b.index || 0) - (a.index || 0) : sort === "views" ? (a, b) => (b.m?.views || 0) - (a.m?.views || 0) : (a, b) => b.date.localeCompare(a.date));
    const out = []; let month = "";
    for (const r of list){
      if (sort === "new" && r.date.slice(0, 7) !== month){ month = r.date.slice(0, 7);
        out.push(h("tr",{class:"cl-mrow"}, h("td",{colspan:"8"}, parse(month + "-01").toLocaleDateString("en-US",{month:"long", year:"numeric"})))); }
      const [tone, label] = verdict(r);
      out.push(h("tr",{class:"cl-tr " + tone, tabindex:"0", onclick:() => openPerf(r.c.id), onkeydown:ev => { if (ev.key === "Enter") openPerf(r.c.id); }},
        h("td",{class:"cl-d"}, fmtShort(r.date)),
        h("td",{class:"cl-p"}, h("span",{class:"cl-pt"}, icon(PLATFORMS[r.p].icon, 13), h("span",{}, r.c.title)), h("span",{class:"cl-sub"}, [r.c.format, r.c.pillar].filter(Boolean).join(" · "))),
        num(r, "views"), num(r, "likes"), num(r, "comments"), num(r, "shares"), r.p === "Instagram" ? num(r, "saves") : h("td",{class:"num muted"},"n/a"),
        h("td",{class:"cl-res", title:explainIndex(r)}, h("span",{class:"res " + tone}, label), r.index ? h("small",{}, `${r.index.toFixed(1)}× usual`) : null)));
    }
    body.replaceChildren(...(out.length ? out : [h("tr",{}, h("td",{colspan:"8", class:"empty"},"Nothing matches."))]));
    count.textContent = `${list.length} posts`;
  };
  q.addEventListener("input", () => { S.clQuery = q.value; draw(); });
  const sortSel = select("cl-sort", LOG_SORTS, S.clSort || "new"); sortSel.setAttribute("aria-label","Sort");
  sortSel.onchange = () => { S.clSort = sortSel.value; draw(); };
  const winBtn = h("button",{class:"fchip cl-wf", type:"button", "aria-pressed":String(!!S.clWinners), onclick:() => { S.clWinners = !S.clWinners; winBtn.setAttribute("aria-pressed", String(S.clWinners)); draw(); }}, "Winners only");
  draw();
  return h("section",{class:"card cl"},
    h("div",{class:"card-h"}, h("h3",{},"All posts"), count),
    h("div",{class:"cl-tools"}, q, sortSel, winBtn),
    h("div",{class:"tbl-scroll"}, h("table",{class:"cl-tbl"},
      h("thead",{}, h("tr",{}, ...["Date","Post","Views","Likes","Comments","Shares","Saves","Result"].map((x, i) => h("th",{class:i > 1 && i < 7 ? "num" : null}, x)))), body)),
    h("p",{class:"cl-what small"},"Result compares each post with a usual post from the 30 days before it (likes, plus comments counted twice, shares and saves three times). Winner = 1.5× usual or more. Hover a result for the math; click a post to see or edit its numbers."));
}

/* ---------- the page ---------- */
const pct = (a, b) => b ? Math.round(a / b * 100) : 0;
function breakdown(title, rows, keyFn, note){
  const g = new Map();
  for (const r of rows){ const k = keyFn(r); if (!k) continue; if (!g.has(k)) g.set(k, []); g.get(k).push(r); }
  const list = [...g].map(([k, rs]) => ({k, n:rs.length, wins:rs.filter(r => r.winner).length, idx:median(rs.map(r => r.index).filter(x => x != null))}))
    .sort((a, b) => pct(b.wins, b.n) - pct(a.wins, a.n) || b.n - a.n);
  const top = Math.max(1, ...list.map(x => pct(x.wins, x.n)));
  return h("section",{class:"card fn-break"}, h("div",{class:"card-h"}, h("h3",{}, title), note ? h("span",{class:"small muted"}, note) : null),
    list.length ? h("div",{class:"fn-bars"}, ...list.map(x => h("div",{class:"fn-bar"},
      h("span",{class:"fn-k"}, x.k), h("span",{class:"fn-track"}, h("i",{style:`width:${pct(x.wins, x.n) / top * 100}%`})),
      h("span",{class:"fn-v"}, h("b",{}, `${pct(x.wins, x.n)}%`), ` won · ${x.n} post${x.n === 1 ? "" : "s"}`))))
      : h("div",{class:"empty"},"Tag posts with this to see what wins."));
}
const PERIODS = [["30","30 days"],["90","90 days"],["year","This year"],["all","All"]];
// "more than usual": how a post's engagement compares with the middle post of its platform's last 30 days
const times = r => r.index ? `${r.index.toFixed(1)}×` : "—";
// plain-language takeaways: the strongest and weakest tag in each group, only when there's enough to go on
function takeaways(scored){
  const base = pct(scored.filter(r => r.winner).length, scored.length), out = [];
  const best = (keyFn, min = 3) => { const g = new Map(); for (const r of scored){ const k = keyFn(r); if (!k) continue; if (!g.has(k)) g.set(k, []); g.get(k).push(r); }
    return [...g].filter(([, rs]) => rs.length >= min).map(([k, rs]) => ({k, n:rs.length, w:rs.filter(r => r.winner).length, rate:pct(rs.filter(r => r.winner).length, rs.length)}))
      .sort((a, b) => b.rate - a.rate || b.n - a.n); };
  const card = (kind, head, big, why) => ({kind, head, big, why});
  const combo = best(r => r.c.pillar && r.c.format ? `${r.c.pillar} · ${r.c.format}` : null);
  if (combo[0] && combo[0].rate > base) out.push(card("do", "Post more of", combo[0].k, `${combo[0].w} of ${combo[0].n} were winners (${combo[0].rate}%), against ${base}% for everything.`));
  const pil = best(r => r.c.pillar), weak = pil[pil.length - 1];
  if (weak && pil.length > 1 && weak.rate < base) out.push(card("dont", "Rethink or post less", weak.k, `Only ${weak.w} of ${weak.n} won (${weak.rate}%).`));
  const hook = best(r => r.c.hook);
  if (hook[0] && hook[0].rate > base) out.push(card("do", "Hook that works", hook[0].k, `${hook[0].rate}% of posts that opened this way won.`));
  const cta = best(r => r.c.cta);
  if (cta[0] && cta[0].rate > base) out.push(card("do", "Call to action that works", cta[0].k, `${cta[0].rate}% of posts that asked for this won.`));
  const day = best(r => parse(r.date).toLocaleDateString("en-US",{weekday:"long"}), 4);
  if (day[0] && day[0].rate > base) out.push(card("when", "Best day to post", day[0].k, `${day[0].rate}% of ${day[0].k} posts won.`));
  const fans = new Map(); for (const r of scored) for (const u of r.m?.commenters || []) fans.set(u, (fans.get(u) || 0) + 1);
  const top = [...fans].sort((a, b) => b[1] - a[1]).slice(0, 3);
  if (top.length) out.push(card("fans", "Biggest fans", top.map(([u]) => "@" + u).join(", "), "They comment the most. Thank them, tag them, feature them."));
  return out;
}

// period and platform filters shared by both tabs
function filterBar(rows){
  const plat = S.fnPlat, period = S.fnPeriod;
  const seg = (list, cur, set) => h("div",{class:"seg"}, ...list.map(([k, l]) => h("button",{type:"button", "aria-pressed":String(k === cur), onclick:() => { set(k); renderMain(); }}, l)));
  return h("div",{class:"spread fn-bar-top"}, h("div",{class:"row"}, seg([["all","Instagram + LinkedIn"], ...TRACKED.map(p => [p, p])], plat, v => { S.fnPlat = v; }), seg(PERIODS, period, v => { S.fnPeriod = v; })),
    h("div",{class:"row tight"}, h("button",{class:"btn sm", type:"button", onclick:() => downloadCsv(rows)},"Download for Excel"),
      isAdmin() ? h("button",{class:"btn sm", type:"button", onclick:openImport},"Import tracker") : null, isAdmin() ? h("button",{class:"btn sm", type:"button", onclick:openSettings},"Rules & tags") : null));
}
function filtered(){
  if (!["all", ...TRACKED].includes(S.fnPlat)) S.fnPlat = "all";
  if (!PERIODS.some(([k]) => k === S.fnPeriod)) S.fnPeriod = "year";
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
export function viewFunnel(){
  const {rows, scored} = filtered(), due = needsNumbers(!isAdmin());
  const views = scored.reduce((t, r) => t + (r.m?.views || 0), 0), eng = scored.reduce((t, r) => t + engaged(r.m), 0);
  const fol = rows.filter(r => r.p === "Instagram" && r.m?.followers).sort((a, b) => a.date.localeCompare(b.date));
  const folNow = fol.length ? fol[fol.length - 1].m.followers : null, folGain = fol.length > 1 ? folNow - fol[0].m.followers : null;
  const tile = (label, value, sub) => h("div",{class:"pv-kpi"}, h("span",{}, label), h("b",{}, value), h("small",{}, sub));
  const best = [...new Map(scored.filter(r => r.index).sort((a, b) => b.index - a.index).map(r => [r.c.id, r])).values()].slice(0, 5);
  const tips = takeaways(scored).slice(0, 3);
  return [
    filterBar(rows),
    h("div",{class:"pv-kpis"},
      tile("Posts", rows.length, `${scored.length} with numbers`),
      tile("Views", big(views), "how many times people saw them"),
      tile("Engagement", big(eng), "likes, comments, shares and saves"),
      tile("Instagram followers", folNow ? folNow.toLocaleString("en-US") : "—", folGain != null ? `${folGain >= 0 ? "+" : ""}${folGain.toLocaleString("en-US")} in this period` : "from the latest post")),
    h("div",{class:"pv-two"},
      monthBars("Views by month", "All posts that month", scored, r => r.m?.views || 0),
      monthBars("Engagement by month", "Likes + comments + shares + saves", scored, r => engaged(r.m))),
    h("div",{class:"pv-two"},
      h("section",{class:"card"}, h("div",{class:"card-h"}, h("h3",{},"Best posts"), h("span",{class:"small muted"},"Most engagement compared with a usual post")),
        h("div",{class:"list"}, ...(best.length ? best.map((r, i) => h("button",{class:"item pv-best", type:"button", onclick:() => openPerf(r.c.id), title:explainIndex(r)},
          h("span",{class:"pv-rank"}, i + 1),
          h("div",{class:"item-b"}, h("div",{class:"t"}, r.c.title), h("div",{class:"meta"}, `${r.p} · ${fmtShort(r.date)} · ${(r.m?.views || 0).toLocaleString("en-US")} views · ${engaged(r.m)} engagements`)),
          h("div",{class:"when"}, h("span",{class:"res win"}, `${r.index.toFixed(1)}× usual`)))) : [h("div",{class:"empty"},"Posts with numbers show up here.")]))),
      h("section",{class:"card"}, h("div",{class:"card-h"}, h("h3",{},"What's working"), h("span",{class:"small muted"},"Worked out from the posts below")),
        tips.length ? h("div",{class:"tip-list"}, ...tips.map(t => h("div",{class:"tip t-" + t.kind},
          h("span",{class:"tip-h"}, t.head), h("b",{}, t.big), h("p",{}, t.why))))
          : h("div",{class:"empty"},"Tag posts (pillar, hook, call to action) when you add their numbers; patterns show up after about six posts."))),
    due.length ? h("section",{class:"card"}, h("div",{class:"card-h"}, h("h3",{}, `${due.length} post${due.length === 1 ? " needs" : "s need"} numbers`), h("span",{class:"small muted"},"Check a post the day after, then a week after")),
      h("div",{class:"list"}, ...due.map(d => h("button",{class:"item", type:"button", onclick:() => openPerf(d.c.id)},
        h("span",{class:"pf", style:`--c:${BRANDS[d.c.brand].c}`}, icon(PLATFORMS[d.p].icon, 16)),
        h("div",{class:"item-b"}, h("div",{class:"t"}, d.c.title), h("div",{class:"meta"}, `${d.p} · up ${fmtShort(d.c.publishDate)} · ${ownersFor(d.c).map(nameOf).join(", ")}`)),
        h("div",{class:"when"}, h("span",{class:"pill " + (d.step === "7" ? "bad" : "warn")}, d.step === "7" ? "Add the week's numbers" : "Add the first day's views")))))) : null,
    contentLog(scored),
    scored.length ? h("details",{class:"card fold fn-detail"}, h("summary",{},"More detail: what wins by pillar, format, hook and day"),
      h("div",{class:"fn-detail-b"},
        h("div",{class:"fn-grid"},
          breakdown("Content pillar", scored, r => r.c.pillar), breakdown("Format", scored, r => r.c.format),
          breakdown("Hook", scored, r => r.c.hook), breakdown("Call to action", scored, r => r.c.cta),
          breakdown("Weekday", scored, r => parse(r.date).toLocaleDateString("en-US",{weekday:"long"})), S.fnPlat === "all" ? breakdown("Platform", scored, r => r.p) : null, commentersCard(scored)),
        crossTable(crossPosts(scored)))) : null
  ];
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
      !issue ? h("p",{class:"small muted nl-foot"},"Add the next newsletter (Platform: Newsletter) to the calendar and you can add winners to it from here.") : null)
  ];
}
function crossTable(both){
  if (!both.length) return null;
  const cell = r => h("td",{class:"mono"}, times(r), r.winner ? " ✓" : "");
  return h("section",{class:"card"}, h("div",{class:"card-h"}, h("h3",{},"Instagram and LinkedIn, side by side"), h("span",{class:"small muted"}, `${both.length} posts on both · × usual engagement`)),
    h("div",{class:"tbl-scroll"}, h("table",{class:"tbl"},
      h("thead",{}, h("tr",{}, h("th",{},"Post"), h("th",{},"Instagram"), h("th",{},"LinkedIn"), h("th",{},"Verdict"))),
      h("tbody",{}, ...both.map(x => h("tr",{}, h("td",{}, h("button",{class:"link", type:"button", onclick:() => openPerf(x.c.id)}, x.c.title.slice(0, 50))), cell(x.Instagram), cell(x.LinkedIn),
        h("td",{}, x.Instagram.winner && x.LinkedIn.winner ? "⭐ Won on both" : x.Instagram.winner ? "Instagram only" : x.LinkedIn.winner ? "LinkedIn only" : "—")))))));
}

// the content log as a spreadsheet file, same columns as the old tracker (opens in Excel or Google Sheets)
function downloadCsv(rows){
  const cols = ["Post date","Channel","Format","Title or hook","Founder featured","Content pillar","Hook","Call to action","Link","Views (24 hrs)","Views (7 days)","Followers",
    "Likes","Comments","Shares","Saves","Clicks","Score","Typical score","vs typical","Winner","What we learned"];
  const q = v => { const s = v == null ? "" : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const lines = [cols, ...rows.slice().reverse().map(r => [r.date, r.p, r.c.format, r.c.title, r.c.founder, r.c.pillar, r.c.hook, r.c.cta, r.c.postUrls?.[r.p],
    r.m?.views24, r.m?.views, r.m?.followers, r.m?.likes, r.m?.comments, r.m?.shares, r.m?.saves, r.m?.clicks,
    r.score == null ? "" : (r.score * 100).toFixed(2), r.typical == null ? "" : (r.typical * 100).toFixed(2), r.index == null ? "" : r.index.toFixed(2), r.winner ? "WINNER" : "", r.c.learned])];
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
        const hit = same.find(c => c.postUrls?.[r.platform] === r.link) || same.find(c => c.format === r.format && !c.perf?.[r.platform]) || (same.length === 1 && !same[0].perf?.[r.platform] ? same[0] : null);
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
        const tags = {pillar:r.pillar || "", founder:r.founder || "", learned:r.notes || ""};
        if (hit){
          const raw = S.content.find(x => x.id === hit.id);
          await db.collection("content").doc(hit.id).update({perf:{...(raw.perf || {}), ...perf}, ...tags,
            postUrls:{...(raw.postUrls || {}), [r.platform]:raw.postUrls?.[r.platform] || r.link}, updatedAt:new Date().toISOString()});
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
    h("p",{class:"muted", style:"margin:0"},"Choose the tracker export (a .json file made from the Content Funnel Tracker spreadsheet). Posts already on the calendar keep their details and gain the numbers."),
    h("div",{class:"field"}, h("label",{for:"fi-file"},"Export file"), pick), out,
    h("div",{class:"d-actions"}, msg, go)
  ]);
}
