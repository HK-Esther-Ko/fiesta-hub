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
        : [h("span",{class:"small"}, `${(r.score * 100).toFixed(1)} score · ${r.index ? r.index.toFixed(1) + "× typical" : "first of its kind"}`), r.winner ? h("span",{class:"pill ok"},"Winner") : null]))));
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
// what the numbers say, in plain sentences, recomputed every time the data changes
function autoInsights(scored){
  const out = [], cfg = funnelCfg();
  if (scored.length < 6) return ["Add 7-day numbers to at least six posts and the hub will start spotting patterns."];
  const groups = keyFn => { const g = new Map(); for (const r of scored){ const k = keyFn(r); if (!k) continue; if (!g.has(k)) g.set(k, []); g.get(k).push(r); }
    return [...g].filter(([, rs]) => rs.length >= 3).map(([k, rs]) => ({k, n:rs.length, rate:pct(rs.filter(r => r.winner).length, rs.length)})).sort((a, b) => b.rate - a.rate); };
  const base = pct(scored.filter(r => r.winner).length, scored.length);
  for (const [label, fn] of [["pillar", r => r.c.pillar], ["format", r => r.c.format], ["hook", r => r.c.hook], ["call to action", r => r.c.cta],
    ["day", r => parse(r.date).toLocaleDateString("en-US",{weekday:"long"}) + "s"]]){
    const g = groups(fn); if (g.length < 2) continue;
    const best = g[0], worst = g[g.length - 1];
    if (best.rate >= base + 10) out.push(`**${best.k}** is the strongest ${label}: ${best.rate}% of ${best.n} posts won, against ${base}% overall.`);
    if (worst.rate <= base - 10 && worst.k !== best.k) out.push(`**${worst.k}** rarely wins (${worst.rate}% of ${worst.n}). Rethink it or post it less.`);
  }
  const both = crossPosts(scored);
  if (both.length >= 3){
    const ig = both.filter(x => x.Instagram.winner).length, li = both.filter(x => x.LinkedIn.winner).length, two = both.filter(x => x.Instagram.winner && x.LinkedIn.winner).length;
    out.push(`Of ${both.length} posts on both platforms, ${ig} won on Instagram, ${li} on LinkedIn and **${two} on both** (the surest newsletter picks).`);
  }
  const reels = scored.filter(r => r.c.format === "Reel" && r.m?.views);
  if (reels.length >= 4) out.push(`A typical reel reaches **${Math.round(median(reels.map(r => r.m.views))).toLocaleString("en-US")} views** in its first week.`);
  return out.length ? out.slice(0, 6) : [`No single pillar, format or day stands out yet: ${base}% of posts beat ${cfg.winnerBar}× typical.`];
}
const rich = s => s.split("**").map((part, i) => i % 2 ? h("b",{}, part) : part);

// score per week as bars (winners in full color), so the trend reads at a glance
function weeklyChart(scored){
  const wk = d => { const x = parse(d); return ymd(addDays(x, -((x.getDay() + 6) % 7))); };
  const g = new Map(); for (const r of scored){ const k = wk(r.date); if (!g.has(k)) g.set(k, []); g.get(k).push(r); }
  const weeks = [...g].sort((a, b) => a[0].localeCompare(b[0])).slice(-16);
  if (weeks.length < 2) return h("div",{class:"empty"},"The weekly chart appears after two weeks of numbers.");
  const vals = weeks.map(([, rs]) => median(rs.map(r => r.score))), hi = Math.max(...vals) || 1;
  return h("div",{class:"fn-week"}, ...weeks.map(([k, rs], i) => h("div",{class:"fn-col", title:`Week of ${fmtShort(k)}: ${rs.length} posts, ${rs.filter(r => r.winner).length} won`},
    h("div",{class:"fn-colbar"}, h("i",{class:rs.some(r => r.winner) ? "won" : "", style:`height:${Math.max(4, vals[i] / hi * 100)}%`})),
    h("span",{}, fmtShort(k).replace(/ /, " ")))));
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

/* ---------- content log: the tracker, made readable ---------- */
// every post with numbers, grouped by month; numbers as bars, the score as a colour, winners tinted green (as in the sheet)
const LOG_SORTS = [["new","Newest"],["score","Best score"],["views","Most views"]];
function contentLog(scored){
  const box = h("section",{class:"card cl"});
  const q = input("cl-q", S.clQuery || "", {placeholder:"Search titles, founders, tags…", "aria-label":"Search the content log"});
  const draw = () => {
    const term = (S.clQuery || "").toLowerCase(), sort = S.clSort || "new";
    let list = scored.filter(r => (!S.clWinners || r.winner) && (!term || [r.c.title, r.c.founder, r.c.pillar, r.c.hook, r.c.cta, r.c.format, r.p].join(" ").toLowerCase().includes(term)));
    list = list.slice().sort(sort === "score" ? (a, b) => (b.index || 0) - (a.index || 0) : sort === "views" ? (a, b) => (b.m?.views || 0) - (a.m?.views || 0) : (a, b) => b.date.localeCompare(a.date));
    // bar lengths compare each number with the biggest in view
    const max = Object.fromEntries(["views","likes","comments","shares","saves"].map(k => [k, Math.max(1, ...list.map(r => r.m?.[k] || 0))]));
    const row = r => {
      const tone = r.winner ? "win" : r.index != null && r.index >= 1 ? "mid" : "low";
      const d = parse(r.date);
      return h("button",{class:"cl-row " + tone, type:"button", onclick:() => openPerf(r.c.id)},
        h("div",{class:"cl-date"}, h("b",{}, d.getDate()), h("span",{}, d.toLocaleDateString("en-US",{month:"short"})), h("small",{}, d.toLocaleDateString("en-US",{weekday:"short"}))),
        h("div",{class:"cl-main"},
          h("div",{class:"cl-title"}, icon(PLATFORMS[r.p].icon, 14), h("span",{}, r.c.title)),
          h("div",{class:"cl-tags"}, ...[r.c.format, r.c.pillar, r.c.hook, r.c.cta, r.c.founder && "★ " + r.c.founder].filter(Boolean).map(t => h("span",{class:"cl-tag"}, t)))),
        h("div",{class:"cl-nums"}, ...[["views","Views"],["likes","Likes"],["comments","Comments"],["shares","Shares"],["saves","Saves"]].filter(([k]) => k !== "saves" || r.p === "Instagram").map(([k, l]) =>
          h("div",{class:"cl-num"}, h("span",{class:"cl-l"}, l), h("b",{}, r.m?.[k] == null ? "—" : r.m[k].toLocaleString("en-US")),
            h("i",{class:"cl-bar"}, h("i",{style:`width:${(r.m?.[k] || 0) / max[k] * 100}%`}))))),
        h("div",{class:"cl-score"}, h("b",{}, r.index ? r.index.toFixed(1) + "×" : "—"), h("span",{}, "vs typical"),
          r.winner ? h("span",{class:"pill ok"}, "Winner") : null));
    };
    // newest-first lists are grouped by month, with a one-line summary of each
    const groups = new Map();
    if (sort === "new") for (const r of list){ const k = r.date.slice(0, 7); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
    body.replaceChildren(...(!list.length ? [h("div",{class:"empty"},"Nothing matches.")] : sort !== "new" ? list.map(row)
      : [...groups].flatMap(([k, rs]) => [h("div",{class:"cl-month"}, h("b",{}, parse(k + "-01").toLocaleDateString("en-US",{month:"long", year:"numeric"})),
          h("span",{}, `${rs.length} posts · ${rs.filter(r => r.winner).length} winners · typical score ${(median(rs.map(r => r.score)) * 100).toFixed(1)}`)), ...rs.map(row)])));
    count.textContent = `${list.length} of ${scored.length}`;
  };
  const body = h("div",{class:"cl-body"}), count = h("span",{class:"small muted"});
  q.addEventListener("input", () => { S.clQuery = q.value; draw(); });
  const sortSeg = h("div",{class:"seg"}, ...LOG_SORTS.map(([k, l]) => h("button",{type:"button", "aria-pressed":String((S.clSort || "new") === k), onclick:ev => {
    S.clSort = k; sortSeg.querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", String(b === ev.currentTarget))); draw(); }}, l)));
  const winBtn = h("button",{class:"fchip cl-wf", type:"button", "aria-pressed":String(!!S.clWinners), onclick:() => { S.clWinners = !S.clWinners; winBtn.setAttribute("aria-pressed", String(S.clWinners)); draw(); }}, "Winners only");
  box.append(h("div",{class:"card-h"}, h("h3",{},"Content log"), count),
    h("div",{class:"cl-tools"}, q, sortSeg, winBtn),
    h("div",{class:"cl-key small muted"}, h("span",{class:"cl-sw win"}), "Winner (1.5× typical or more)", h("span",{class:"cl-sw mid"}), "Above typical", h("span",{class:"cl-sw low"}), "Below typical", " · Click a post to see or edit its numbers"),
    body);
  if (!scored.length) return null;
  draw();
  return box;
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
export function viewFunnel(){
  const plat = ["all", ...TRACKED].includes(S.fnPlat) ? S.fnPlat : "all", period = PERIODS.some(([k]) => k === S.fnPeriod) ? S.fnPeriod : "90";
  const from = period === "all" ? "" : period === "year" ? today().slice(0, 4) + "-01-01" : ymd(addDays(parse(today()), -+period));
  const all = funnelRows(), rows = all.filter(r => (plat === "all" || r.p === plat) && r.date >= from), scored = rows.filter(r => r.score != null);
  const wins = scored.filter(r => r.winner), due = needsNumbers(!isAdmin());
  const weekday = r => parse(r.date).toLocaleDateString("en-US",{weekday:"long"});
  const seg = (list, cur, set) => h("div",{class:"seg"}, ...list.map(([k, l]) => h("button",{type:"button", "aria-pressed":String(k === cur), onclick:() => { set(k); renderMain(); }}, l)));
  // the newsletter cycle: winners since the last issue are the candidates for the next one
  const issue = nextIssue(), since = issue ? (lastIssueBefore(issue.publishDate)?.publishDate || ymd(addDays(parse(issue.publishDate), -21))) : "";
  const picked = issue ? pickedIn(issue) : [];
  const cycle = issue ? all.filter(r => r.date > since && r.date <= today()) : [];
  const bothWon = new Set(crossPosts(all).filter(x => x.Instagram.winner && x.LinkedIn.winner).map(x => x.c.id));
  const cand = [...new Map(cycle.filter(r => r.winner).sort((a, b) => (b.index || 0) - (a.index || 0)).map(r => [r.c.id, r])).values()];
  const stage = (n, label, sub) => h("div",{class:"fn-stage"}, h("b",{}, n), h("span",{}, label), sub ? h("small",{}, sub) : null);
  const winRow = r => h("div",{class:"item fn-win"},
    h("span",{class:"pf", style:`--c:${BRANDS[r.c.brand].c}`}, icon(PLATFORMS[r.p].icon, 16)),
    h("button",{class:"item-b fn-open", type:"button", onclick:() => openPerf(r.c.id)}, h("div",{class:"t"}, bothWon.has(r.c.id) ? "⭐ " : "", r.c.title),
      h("div",{class:"meta"}, [fmtShort(r.date), r.c.format, r.c.pillar].filter(Boolean).join(" · "))),
    h("div",{class:"when"}, h("span",{class:"pill ok"}, r.index ? `${r.index.toFixed(1)}× typical` : "Winner"),
      issue && canPick(issue) ? (picked.includes(r.c.id) ? h("button",{class:"link", type:"button", onclick:() => pickFor(issue, r.c.id, false)},"✓ In newsletter")
        : h("button",{class:"link", type:"button", onclick:() => pickFor(issue, r.c.id, true)},"+ Newsletter")) : picked.includes(r.c.id) ? h("span",{class:"small muted"},"In newsletter") : null));
  const both = crossPosts(scored), insights = autoInsights(scored);
  return [
    h("div",{class:"spread"}, h("div",{class:"row"}, seg([["all","All platforms"], ...TRACKED.map(p => [p, p])], plat, v => { S.fnPlat = v; }), seg(PERIODS, period, v => { S.fnPeriod = v; })),
      h("div",{class:"row tight"}, h("button",{class:"btn sm", type:"button", onclick:() => downloadCsv(rows)},"Download for Excel"),
        isAdmin() ? h("button",{class:"btn sm", type:"button", onclick:openImport},"Import tracker") : null, isAdmin() ? h("button",{class:"btn sm", type:"button", onclick:openSettings},"Rules & tags") : null)),
    h("section",{class:"card fn-flow"},
      h("div",{class:"card-h"}, h("h3",{}, issue ? `Road to the next newsletter · ${issue.title}, ${fmtShort(issue.publishDate)}` : "Road to the newsletter"),
        h("span",{class:"small muted"}, issue ? `Posts since ${fmtShort(since)}` : "Add the next newsletter to the calendar to start a cycle")),
      issue ? h("div",{class:"fn-stages"},
        stage(cycle.length, "Posts up", "Instagram + LinkedIn"), stage(cycle.filter(r => r.score != null).length, "With 7-day numbers"),
        stage(cand.length, "Winners", `${cand.filter(r => bothWon.has(r.c.id)).length} won on both`), stage(picked.length, "Picked", "for this issue"),
        stage(fmtShort(issue.publishDate), "Newsletter", "sponsor goes right after the lead feature")) : null,
      issue ? h("div",{class:"list"}, ...(cand.length ? cand.map(winRow) : [h("div",{class:"empty"},"No winners in this cycle yet. They appear here once posts have their 7-day numbers.")])) : null),
    h("section",{class:"card fn-say"}, h("div",{class:"card-h"}, h("h3",{},"What the numbers say"), h("span",{class:"small muted"},"Written by the hub from the posts below; updates itself")),
      h("ul",{}, ...insights.map(s => h("li",{}, ...rich(s))))),
    due.length ? h("section",{class:"card"}, h("div",{class:"card-h"}, h("h3",{},"Needs numbers"), h("span",{class:"count bad"}, due.length)),
      h("div",{class:"list"}, ...due.map(d => h("button",{class:"item", type:"button", onclick:() => openPerf(d.c.id)},
        h("span",{class:"pf", style:`--c:${BRANDS[d.c.brand].c}`}, icon(PLATFORMS[d.p].icon, 16)),
        h("div",{class:"item-b"}, h("div",{class:"t"}, d.c.title), h("div",{class:"meta"}, `${d.p} · up ${fmtShort(d.c.publishDate)} · ${ownersFor(d.c).map(nameOf).join(", ")}`)),
        h("div",{class:"when"}, h("span",{class:"pill " + (d.step === "7" ? "bad" : "warn")}, d.step === "7" ? "Add 7-day numbers" : "Add 24-hour numbers")))))) : null,
    h("div",{class:"kts"},
      h("div",{class:"kt"}, h("span",{class:"kt-l"},"Posts with numbers"), h("div",{class:"kt-n"}, scored.length), h("div",{class:"kt-s"}, `of ${rows.length} posts in this period`)),
      h("div",{class:"kt"}, h("span",{class:"kt-l"},"Winners"), h("div",{class:"kt-n"}, wins.length), h("div",{class:"kt-s"}, `${pct(wins.length, scored.length)}% of posts beat ${funnelCfg().winnerBar}× typical`)),
      h("div",{class:"kt"}, h("span",{class:"kt-l"},"Typical score"), h("div",{class:"kt-n"}, scored.length ? (median(scored.map(r => r.score)) * 100).toFixed(1) : "—"),
        h("div",{class:"kt-s"},"Weighted engagement per 100 followers"))),
    h("section",{class:"card"}, h("div",{class:"card-h"}, h("h3",{},"Score by week"), h("span",{class:"small muted"},"Typical score each week; orange weeks had a winner")),
      h("div",{class:"pad-x", style:"padding-bottom:14px"}, weeklyChart(scored))),
    h("section",{class:"card"}, h("div",{class:"card-h"}, h("h3",{},"All winners"), h("span",{class:"small muted"},"In this period, newest first · ⭐ won on both platforms")),
      h("div",{class:"list"}, ...(wins.length ? wins.slice(0, 15).map(winRow) : [h("div",{class:"empty"},"No winners in this period yet. Add 7-day numbers to posts to find them.")]))),
    both.length ? h("section",{class:"card"}, h("div",{class:"card-h"}, h("h3",{},"Instagram and LinkedIn, side by side"), h("span",{class:"small muted"}, `${both.length} posts that went to both`)),
      h("div",{class:"tbl-scroll"}, h("table",{class:"tbl"},
        h("thead",{}, h("tr",{}, h("th",{},"Post"), h("th",{},"Instagram"), h("th",{},"LinkedIn"), h("th",{},"Verdict"))),
        h("tbody",{}, ...both.map(x => { const cell = r => h("td",{class:"mono"}, `${(r.score * 100).toFixed(1)}${r.index ? ` · ${r.index.toFixed(1)}×` : ""}`, r.winner ? " ✓" : "");
          const v = x.Instagram.winner && x.LinkedIn.winner ? "⭐ Won on both" : x.Instagram.winner ? "Instagram only" : x.LinkedIn.winner ? "LinkedIn only" : "—";
          return h("tr",{}, h("td",{}, h("button",{class:"link", type:"button", onclick:() => openPerf(x.c.id)}, x.c.title.slice(0, 50))), cell(x.Instagram), cell(x.LinkedIn), h("td",{}, v)); }))))) : null,
    h("div",{class:"sec-h"}, h("h3",{},"What wins"), h("span",{class:"muted small"},"Share of posts that won, by each tag")),
    h("div",{class:"fn-grid"},
      breakdown("Content pillar", scored, r => r.c.pillar), breakdown("Format", scored, r => r.c.format),
      breakdown("Hook", scored, r => r.c.hook), breakdown("Call to action", scored, r => r.c.cta),
      breakdown("Weekday", scored, weekday), plat === "all" ? breakdown("Platform", scored, r => r.p) : null, commentersCard(scored)),
    contentLog(scored)
  ];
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
