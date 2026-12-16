// Analytics pages built on the funnel (js/funnel.js): the Overview (all channels, light) and Instagram's Wins tab
// (win rate, winners and why each one won). Instagram's Sheet and Account tabs live in funnel.js / analytics.js.
import { nlCardBody, nlIssues, NL_BRANDS } from "./newsletter.js";
import { liCardBody, liDays, liPosts } from "./linkedin.js";
import { S, h, icon, renderMain, parse, ymd, today, addDays, fmtShort, PLATFORMS, posts, firstThumb, chOf, nlIssueOf } from "./core.js";
const BRAND = {Instagram:"#E1306C", LinkedIn:"#0A66C2", Newsletter:"#1b1d22"};
import { openItem } from "./calendar.js";
import { funnelRows, filtered, whatWins, explainIndex, needsNumbers, fillNumbers, nlButton, funnelCfg } from "./funnel.js";

const pct = (a, b) => b ? Math.round(a / b * 100) : 0;
const big = n => n == null ? "—" : n >= 10000 ? `${Math.round(n / 1000)}K` : n >= 1000 ? `${(n / 1000).toFixed(1)}K` : Math.round(n).toLocaleString("en-US");
// a number from the 7-day set, or Instagram's running number during the first week
const val = (r, k) => r.m?.[k] ?? r.m?.live?.[k] ?? null;
const since = days => ymd(addDays(parse(today()), -days));
const median = a => { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y), i = s.length >> 1; return s.length % 2 ? s[i] : (s[i - 1] + s[i]) / 2; };
export const goAn = (tab, sub, pick) => { S.anTab = tab; if (sub) S.igSub = sub; if (pick) S.igPick = pick; renderMain(); window.scrollTo({top:0}); };

// the post's picture (the Instagram thumbnail, or the first uploaded file), else a soft colour block with its name
const GRADS = ["#ea7136,#e1578c","#1d5075,#4f8fbf","#e1578c,#f2a3c0","#2f8a57,#9fd3b1","#f0b429,#ea7136","#6b4fbf,#e1578c"];
function pic(r, i){
  const src = r.c.igThumb || firstThumb(r.c), fall = () => h("span",{class:"ax-ph", style:`background:linear-gradient(150deg,${GRADS[i % GRADS.length]})`}, h("span",{}, r.c.title.split(":")[0]));
  if (!src) return fall();
  const img = h("img",{src, alt:"", loading:"lazy", referrerpolicy:"no-referrer"}); img.onerror = () => img.replaceWith(fall()); return img;
}
function tile(r, i, on, onclick){
  return h("div",{class:"ax-tile" + (on ? " on" : "")},
    h("button",{class:"ax-img", type:"button", onclick, title:explainIndex(r)}, pic(r, i),
      h("span",{class:"ax-rank"}, i + 1), h("span",{class:"ax-win"}, "WIN"), r.index ? h("span",{class:"ax-x"}, `${r.index.toFixed(1)}×`) : null, nlButton(r)),
    h("button",{class:"ax-cap", type:"button", onclick}, h("span",{class:"ax-t"}, r.c.title),
      h("span",{class:"ax-m"}, `${fmtShort(r.date)} · ${big(val(r, "views"))} views`, r.manual && !r.auto ? " · by hand" : "")));
}
const uniqWinners = rows => [...new Map(rows.filter(r => r.winner).sort((a, b) => (b.index || 0) - (a.index || 0)).map(r => [r.c.id, r])).values()];

/* ---------- one chart per channel, many measures ---------- */
// arrows (or a swipe) move between Instagram, Newsletter and LinkedIn; tabs switch the measure;
// the solid line is the last 12 weeks, the dashed line the 12 weeks before (same scale)
function weekly(rows, k, weeksBack){
  const end = addDays(parse(today()), -6 - 7 * weeksBack);   // up to last week: this week's posts don't have their 7-day numbers yet
  return Array.from({length:12}, (_, i) => {
    const from = ymd(addDays(end, -7 * (12 - i))), to = ymd(addDays(end, -7 * (11 - i)));
    const inWeek = rows.filter(r => r.date >= from && r.date < to);
    if (k === "followers"){ const f = inWeek.map(r => r.m?.followers).filter(v => v); return f.length ? Math.max(...f) : null; }
    return inWeek.reduce((s, r) => s + (val(r, k) || 0), 0);
  });
}
// any dated rows, added up week by week (same weeks as above); rate = [numerator keys, denominator key]
function weeks(rows, sumKey, back, rate){
  const end = addDays(parse(today()), -6 - 7 * back);
  return Array.from({length:12}, (_, i) => {
    const from = ymd(addDays(end, -7 * (12 - i))), to = ymd(addDays(end, -7 * (11 - i)));
    const w = rows.filter(r => r.date >= from && r.date < to), add = k => w.reduce((s, r) => s + (r[k] || 0), 0);
    if (rate){ const d = add(rate[1]); return d ? rate[0].reduce((s, k) => s + add(k), 0) / d * 100 : null; }
    return add(sumKey);
  });
}
function channels(ig){
  const days = liDays(), nl = nlIssues().map(r => ({...r, opensReal:r.opensNoMpp ?? r.opens}));
  return [
    {p:"Instagram", title:"Instagram posts, week by week", measures:[["views","Views"],["likes","Likes"],["saves","Saves"],["shares","Shares"],["followers","Followers"]],
      series:(k, back) => weekly(ig, k, back), carry:k => k === "followers", empty:"Shows once a few posts have numbers."},
    {p:"Newsletter", title:"Newsletter, week by week", measures:[["openRate","Open rate","%"],["clickRate","Click rate","%"],["opensReal","Opens"],["clicks","Clicks"],["unsubs","Unsubscribes"]],
      series:(k, back) => k === "openRate" ? weeks(nl, null, back, [["opensReal"], "delivered"]) : k === "clickRate" ? weeks(nl, null, back, [["clicks"], "delivered"]) : weeks(nl, k, back),
      carry:k => k === "openRate" || k === "clickRate", empty:"Shows once Mailchimp's file is imported."},
    {p:"LinkedIn", title:"LinkedIn page, week by week", measures:[["imp","Impressions"],["clicks","Clicks"],["react","Reactions"],["er","Engagement rate","%"]],
      series:(k, back) => k === "er" ? weeks(days, null, back, [["clicks","react","comm","repost"], "imp"]) : weeks(days, k, back),
      carry:() => false, empty:"Shows once LinkedIn's file is imported."}
  ];
}
function trendChart(ig){
  const chans = channels(ig), box = h("section",{class:"ax-panel ax-trend"});
  S.axM = S.axM || {};
  const draw = () => {
    const ci = Math.max(0, Math.min(chans.length - 1, S.axCh || 0)), ch = chans[ci];
    box.className = `ax-panel ax-trend ch-${ch.p.toLowerCase()}`;
    const go = d => { S.axCh = (ci + d + chans.length) % chans.length; draw(); };
    const title = h("div",{class:"ax-ptitle"}, h("span",{class:"ax-ico", style:`background:${BRAND[ch.p]}`}, icon(PLATFORMS[ch.p].icon, 12)), h("h3",{}, ch.title),
      h("div",{class:"ax-chnav"}, h("button",{class:"ax-arrow sm", type:"button", "aria-label":"Previous channel", onclick:() => go(-1)}, "‹"),
        ...chans.map((c, i) => h("button",{class:"ax-cdot", type:"button", "aria-label":c.p, "aria-current":i === ci ? "true" : null, title:c.p, onclick:() => { S.axCh = i; draw(); }})),
        h("button",{class:"ax-arrow sm", type:"button", "aria-label":"Next channel", onclick:() => go(1)}, "›")));
    const [k, label, unit] = ch.measures.find(x => x[0] === S.axM[ch.p]) || ch.measures[0], isPct = unit === "%", flat = ch.carry(k);
    const fill = a => { let last = null; return a.map(v => v == null ? last : (last = v)); };   // carry the last known value over empty weeks
    let cur = ch.series(k, 0), prev = ch.series(k, 12);
    if (flat){ cur = fill(cur); prev = fill(prev); }
    const labels = Array.from({length:12}, (_, i) => fmtShort(ymd(addDays(parse(today()), -6 - 7 * (12 - i)))));
    const nums = [...cur, ...prev].filter(v => v != null);
    const fmt = v => isPct ? `${v.toFixed(1)}%` : Math.round(v).toLocaleString("en-US");
    const tabs = h("div",{class:"ax-tabs", role:"group", "aria-label":"Measure"}, ...ch.measures.map(([mk, l]) =>
      h("button",{type:"button", "aria-pressed":String(mk === k), onclick:() => { S.axM[ch.p] = mk; draw(); }}, l)),
      h("div",{class:"ax-legend"}, h("span",{}, h("i"), "Last 12 weeks"), h("span",{}, h("i",{class:"prev"}), "12 weeks before")));
    if (nums.length < 2 || !Math.max(...nums)){ box.replaceChildren(title, tabs, h("div",{class:"empty"}, ch.empty)); return; }
    const W = matchMedia("(max-width:640px)").matches ? 420 : 720, H = 220, L = 46, R = 10, T = 10, B = 24;
    let lo = flat ? Math.min(...nums) : 0, hi = Math.max(...nums);
    const step = [.5,1,2,5,10,20,50,100,200,250,500,1000,2000,2500,5000,10000,20000,50000].find(s => (hi - lo) / s <= 4) || 100000;
    lo = Math.floor(lo / step) * step; hi = Math.max(lo + step, Math.ceil(hi / step) * step);
    const x = i => L + (W - L - R) * i / 11, y = v => T + (H - T - B) * (1 - (v - lo) / (hi - lo));
    const line = a => a.map((v, i) => v == null ? "" : `${a.slice(0, i).some(u => u != null) ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
    const ticks = []; for (let t = lo; t <= hi + 1e-9; t += step) ticks.push(t);
    const axis = t => isPct ? `${step < 1 ? t.toFixed(1) : Math.round(t)}%` : big(t);
    const wrap = h("div",{class:"ax-chart"});
    wrap.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${ch.p} ${label} by week">
      ${ticks.map(t => `<line x1="${L}" x2="${W-R}" y1="${y(t)}" y2="${y(t)}" class="ax-grid"/><text x="${L-8}" y="${y(t)+4}" text-anchor="end" class="ax-axis">${axis(t)}</text>`).join("")}
      ${[0,3,6,9,11].map(i => `<text x="${x(i)}" y="${H-6}" text-anchor="${i === 0 ? "start" : i === 11 ? "end" : "middle"}" class="ax-axis">${labels[i]}</text>`).join("")}
      <path d="${line(prev)}" class="ax-prev"/>
      ${flat || cur.some(v => v == null) ? "" : `<path d="${line(cur)} L${x(11)},${y(lo)} L${x(0)},${y(lo)} Z" class="ax-area"/>`}
      <path d="${line(cur)}" class="ax-line"/>
      <line class="ax-cross" y1="${T}" y2="${H-B}" visibility="hidden"/><circle class="ax-dot" r="5" visibility="hidden"/>
      <rect x="${L}" y="0" width="${W-L-R}" height="${H}" fill="transparent" class="ax-hit"/></svg>`;
    const tip = h("div",{class:"ax-tip", hidden:true}); wrap.append(tip);
    const svg = wrap.querySelector("svg"), cross = wrap.querySelector(".ax-cross"), dot = wrap.querySelector(".ax-dot");
    wrap.querySelector(".ax-hit").addEventListener("pointermove", ev => {
      const rc = svg.getBoundingClientRect(), sx = (ev.clientX - rc.left) * W / rc.width, i = Math.max(0, Math.min(11, Math.round((sx - L) / ((W - L - R) / 11))));
      if (cur[i] == null) return;
      cross.setAttribute("x1", x(i)); cross.setAttribute("x2", x(i)); cross.setAttribute("visibility", "visible");
      dot.setAttribute("cx", x(i)); dot.setAttribute("cy", y(cur[i])); dot.setAttribute("visibility", "visible");
      const d = prev[i] == null ? null : isPct ? cur[i] - prev[i] : prev[i] ? Math.round((cur[i] - prev[i]) / prev[i] * 100) : null;
      tip.replaceChildren(h("div",{class:"small"}, `Week of ${labels[i]}`), h("b",{}, `${fmt(cur[i])} ${label.toLowerCase()}`),
        d == null ? null : h("span",{class:"small"}, isPct ? ` · ${d >= 0 ? "+" : ""}${d.toFixed(1)} pts vs before` : ` · ${d >= 0 ? "+" : ""}${d}% vs before`));
      tip.hidden = false; tip.style.left = `${x(i) / W * 100}%`; tip.style.top = `${y(cur[i]) / H * 100}%`;
    });
    wrap.querySelector(".ax-hit").addEventListener("pointerleave", () => { tip.hidden = true; cross.setAttribute("visibility", "hidden"); dot.setAttribute("visibility", "hidden"); });
    // swipe left / right on the chart to change channel
    let sx0 = null;
    wrap.addEventListener("touchstart", e => { sx0 = e.touches[0].clientX; }, {passive:true});
    wrap.addEventListener("touchend", e => { if (sx0 == null) return; const dx = e.changedTouches[0].clientX - sx0; sx0 = null; if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1); });
    box.replaceChildren(title, tabs, wrap);
  };
  draw(); return box;
}

/* ---------- Overview: every channel at a glance (Instagram first) ---------- */
export function viewOverview(){
  const ig = funnelRows().filter(r => r.p === "Instagram");
  const now = ig.filter(r => r.date >= since(30)), before = ig.filter(r => r.date >= since(60) && r.date < since(30));
  const scoredNow = now.filter(r => r.score != null), scoredBefore = before.filter(r => r.score != null);
  const wins = uniqWinners(now), rate = pct(scoredNow.filter(r => r.winner).length, scoredNow.length), ratePrev = pct(scoredBefore.filter(r => r.winner).length, scoredBefore.length);
  const top = whatWins(ig.filter(r => r.score != null && r.date >= since(90))).lines.find(([l]) => l !== "Post less");
  // views per post: a total would just follow how many posts went up
  const avgV = a => { const k = a.filter(r => val(r, "views") != null); return k.length ? Math.round(k.reduce((s, r) => s + +val(r, "views"), 0) / k.length) : 0; };
  const views = avgV(now), viewsPrev = avgV(before);
  const dv = viewsPrev ? Math.round((views - viewsPrev) / viewsPrev * 100) : null;
  const spark = weekly(ig, "views", 0).slice(-8), sHi = Math.max(1, ...spark);
  const mine = needsNumbers(true);
  const card = (p, body) => h("button",{class:`ax-chan ch-${p.toLowerCase()}` + (body ? "" : " off"), type:"button", disabled:!body, onclick:body ? () => goAn(p.toLowerCase(), p === "Instagram" ? "wins" : null) : null},
    h("div",{class:"ax-chan-h"}, h("span",{class:"ax-ico", style:`background:${BRAND[p]}`}, icon(PLATFORMS[p].icon, 12)), p,
      body ? h("span",{class:"ax-more"},"Details") : h("span",{class:"ax-soon"},"Coming soon")),
    body || h("p",{class:"ax-soon-p"}, `Numbers for ${p} come later. Its posts still show on the calendar and under Just published.`));
  const just = posts().filter(c => c.publishDate && c.publishDate <= today() && c.platforms.some(p => chOf(c, p).state === "published"))
    .sort((a, b) => b.publishDate.localeCompare(a.publishDate)).slice(0, 4);
  return [
    h("section",{class:"ax-hero"},
      h("span",{class:"ax-k"}, h("span",{class:"ax-ico", style:`background:#fff; color:${BRAND.Instagram}`}, icon("instagram", 12)), "Instagram · last 30 days"),
      h("h1",{}, wins.length ? `${wins.length} Instagram winner${wins.length === 1 ? "" : "s"} this month.` : "No Instagram winners yet this month.", top ? ` ${top[1].k} wins most often.` : ""),
      h("p",{}, scoredNow.length ? `${rate}% of posts won · ${ratePrev}% the month before` : "Numbers show up here a week after posts go up.")),
    mine.length ? h("button",{class:"db-todo", type:"button", onclick:() => { fillNumbers(mine); renderMain(); }},
      h("b",{}, `You have ${mine.length} post${mine.length === 1 ? "" : "s"} to add numbers to`), h("span",{}, mine.slice(0, 3).map(d => d.c.title.slice(0, 32)).join(" · ")), h("span",{class:"db-go"},"Open the sheet →")) : null,
    h("div",{class:"ax-chans"},
      card("Instagram", [
        h("div",{class:"ax-chan-v"}, h("b",{}, big(views)), dv == null ? null : h("span",{class:dv >= 0 ? "up" : "down"}, `${dv >= 0 ? "+" : ""}${dv}%`)),
        h("div",{class:"ax-sub"}, `views per post, last 30 days · ${now.length} posts`),
        h("div",{class:"ax-spark", "aria-hidden":"true"}, ...spark.map(v => h("i",{style:`height:${Math.max(6, v / sHi * 100)}%`}))),
        h("div",{class:"ax-chan-w"}, h("b",{}, `${wins.length} winner${wins.length === 1 ? "" : "s"}`), ` · win rate ${rate}%`)]),
      card("Newsletter", nlCardBody()), card("LinkedIn", liCardBody())),
    h("div",{class:"ax-mid"},
      trendChart(ig),
      h("aside",{class:"ax-panel"}, h("h3",{},"Just published"),
        just.length ? h("ul",{class:"ax-feed"}, ...just.map(c => h("li",{}, h("button",{type:"button", onclick:() => openItem(c.id)},
          h("span",{class:"ax-th"}, (() => { const s = c.igThumb || firstThumb(c); return s ? h("img",{src:s, alt:"", loading:"lazy", referrerpolicy:"no-referrer"}) : icon(PLATFORMS[c.platforms[0]]?.icon || "calendar", 14); })()),
          h("span",{}, h("b",{}, c.title), h("small",{}, `${c.platforms.join(" · ")} · ${fmtShort(c.publishDate)}`))))))
          : h("div",{class:"empty"},"Nothing went up in the last while."))),
    h("div",{class:"ax-sec-h"}, h("h3",{},"Best this month"), h("span",{class:"ax-sub"},"one from each channel · last 30 days")),
    h("div",{class:"ax-best3"}, ...bestOf(wins))
  ];
}

// the best piece of the last 30 days on each channel, as three cards of the same size
function bestOf(wins){
  const from = since(30), nl = nlIssues().filter(r => r.date >= from).sort((a, b) => (b.openRate || 0) - (a.openRate || 0))[0];
  const li = liPosts().filter(r => r.date >= from).sort((a, b) => (b.impressions || 0) - (a.impressions || 0))[0], ig = wins[0];
  const card = (p, kind, thumb, title, v, vl, meta, onclick, href) => {
    const body = [h("div",{class:"bx-h"}, h("span",{class:"ax-ico", style:`background:${BRAND[p]}`}, icon(PLATFORMS[p].icon, 12)), p, h("span",{class:"ax-sub"}, kind)),
      h("div",{class:"bx-b"}, h("span",{class:"bx-th"}, thumb), h("span",{class:"bx-t"}, title)),
      h("div",{class:"bx-v"}, h("b",{}, v), h("span",{class:"ax-sub"}, vl)), h("div",{class:"ax-sub bx-m"}, meta)];
    return href ? h("a",{class:"ax-panel bx", href, target:"_blank", rel:"noopener"}, ...body) : h("button",{class:"ax-panel bx", type:"button", onclick}, ...body);
  };
  const none = (p, text) => h("div",{class:"ax-panel bx off"}, h("div",{class:"bx-h"}, h("span",{class:"ax-ico", style:`background:${BRAND[p]}`}, icon(PLATFORMS[p].icon, 12)), p), h("p",{class:"ax-sub"}, text));
  const nlLink = nl && (nl.url || posts().find(c => c.platforms?.includes("Newsletter") && c.postUrls?.Newsletter && nlIssueOf(c)?.id === nl.id)?.postUrls?.Newsletter);
  return [
    ig ? card("Instagram", "Top winner", pic(ig, 0), ig.c.title, ig.index ? `${ig.index.toFixed(1)}×` : big(val(ig, "views")), ig.index ? "a usual post" : "views",
      `${fmtShort(ig.date)} · ${big(val(ig, "views"))} views`, () => goAn("instagram", "wins", ig.c.id)) : none("Instagram", "No winners in the last 30 days yet."),
    nl ? card("Newsletter", "Best open rate", h("span",{class:"bx-ph", style:`background:${NL_BRANDS[nl.brand] || BRAND.Newsletter}`}, icon("newsletter", 18)), nl.subject,
      `${(nl.openRate || 0).toFixed(1)}%`, "opened", `${nl.brand} · ${fmtShort(nl.date)} · ${big(nl.delivered)} delivered`, () => goAn("newsletter"), nlLink || null) : none("Newsletter", "No issues in the last 30 days."),
    li ? card("LinkedIn", "Most seen", h("span",{class:"bx-ph", style:`background:${BRAND.LinkedIn}`}, icon("linkedin", 18)), li.title.length > 110 ? li.title.slice(0, 109).trimEnd() + "…" : li.title,
      big(li.impressions), "impressions", `${fmtShort(li.date)} · ${li.postedBy} · ${big(li.clicks)} clicks`, () => goAn("linkedin"), li.link || null) : none("LinkedIn", "No posts in the last 30 days.")
  ];
}

/* ---------- Instagram · Wins ---------- */
// the same five-number row every channel opens with: this period against the one just before it
function igStrip(all, rows){
  const n = S.fnPeriod === "all" ? null : +S.fnPeriod, from = n ? ymd(addDays(parse(today()), -n)) : "", pfrom = n ? ymd(addDays(parse(today()), -2 * n)) : "";
  const prev = n ? all.filter(r => r.p === "Instagram" && r.date >= pfrom && r.date < from) : [];
  const sum = (a, k) => a.reduce((s, r) => s + (val(r, k) || 0), 0);
  const avg = (a, k) => { const x = a.filter(r => val(r, k) != null); return x.length ? Math.round(sum(x, k) / x.length) : 0; };
  const wr = a => { const sc = a.filter(r => r.score != null); return sc.length ? pct(sc.filter(r => r.winner).length, sc.length) : null; };
  const ch = (a, b, rate) => { if (!n || !prev.length || a == null || b == null || (!rate && !b)) return h("small",{class:"ax-sub"}, n ? "no earlier posts" : "all time");
    const d = rate ? a - b : Math.round((a - b) / b * 100);
    return h("small",{class:d >= 0 ? "up" : "down"}, rate ? `${d >= 0 ? "+" : ""}${d} pts vs the ${n} days before` : `${d >= 0 ? "▲" : "▼"} ${Math.abs(d)}% vs the ${n} days before`); };
  const tile = (l, v, c) => h("div",{}, h("span",{class:"ax-sub"}, l), h("b",{}, v), c);
  const w = wr(rows), wp = wr(prev);
  return h("section",{class:"ax-strip"},
    tile("Posts", rows.length.toLocaleString("en-US"), h("small",{class:"ax-sub"}, n && prev.length ? `${prev.length} the ${n} days before` : "")),
    tile("Views per post", big(avg(rows, "views")), ch(avg(rows, "views"), avg(prev, "views"))),
    tile("Saves", big(sum(rows, "saves")), ch(sum(rows, "saves"), sum(prev, "saves"))),
    tile("Shares", big(sum(rows, "shares")), ch(sum(rows, "shares"), sum(prev, "shares"))),
    tile("Win rate", w == null ? "—" : `${w}%`, ch(w, wp, true)));
}
export function viewWins(){
  const {all, rows, scored} = filtered(), wins = uniqWinners(scored);
  const {base, lines} = whatWins(scored);
  const winRate = pct(scored.filter(r => r.winner).length, scored.length);
  // share that won, month by month
  const g = new Map(); for (const r of all.filter(r => r.p === "Instagram" && r.score != null)){ const k = r.date.slice(0, 7); if (!g.has(k)) g.set(k, {n:0, w:0}); const x = g.get(k); x.n++; if (r.winner) x.w++; }
  const months = [...g].sort((a, b) => a[0].localeCompare(b[0])).slice(-6).map(([k, x]) => ({k, ...x, rate:pct(x.w, x.n)})), mHi = Math.max(10, ...months.map(m => m.rate));
  const pick = wins.find(r => r.c.id === S.igPick) || scored.find(r => r.c.id === S.igPick) || wins[0];
  return [
    igStrip(all, rows),
    h("section",{class:"ax-panel ax-winb"},
      h("div",{}, h("h3",{},"Win rate"), h("div",{class:"ax-wr"}, `${winRate}%`),
        h("p",{class:"ax-sub"}, h("b",{}, `${scored.filter(r => r.winner).length} of ${scored.length}`), " posts with numbers won.", h("br"), `A winner gets ${funnelCfg().winnerBar}× a usual post, or is ticked in the Sheet.`)),
      h("div",{}, h("h3",{},"By month"), h("span",{class:"ax-sub"},"share of posts that won"),
        months.length ? h("div",{class:"ax-months"}, ...months.map((m, i) => h("div",{class:"ax-mc" + (i === months.length - 1 ? " end" : ""), title:`${m.w} of ${m.n} posts`},
          h("b",{}, `${m.rate}%`), h("i",{style:`height:${Math.max(4, m.rate / mHi * 100)}%`}), h("span",{}, parse(m.k + "-01").toLocaleDateString("en-US",{month:"short"})))))
          : h("div",{class:"empty"},"Needs a month of numbers.")),
      h("div",{}, h("h3",{},"What wins"), h("span",{class:"ax-sub"},"win rate · ┆ average"),
        lines.length ? h("div",{class:"ax-bars"}, ...[...lines.filter(([l]) => l !== "Post less").slice(0, 4), ...lines.filter(([l]) => l === "Post less")].map(([label, x]) => h("div",{class:"ax-bar" + (label === "Post less" ? " less" : ""), title:`${label}: ${x.w} of ${x.n} posts won`},
          h("span",{}, x.k, h("small",{}, ` · ${label === "Post less" ? "post less" : label.toLowerCase()}`)), h("div",{class:"ax-track"}, h("i",{style:`width:${x.rate}%`}), h("u",{style:`left:${base}%`})), h("b",{}, `${x.rate}%`))))
          : h("div",{class:"empty"},"Tag posts in the Sheet (pillar, hook, call to action); patterns show after about six posts."))),
    // winners on the left, the picked one's story on the right: everything on one screen
    wins.length ? h("div",{class:"ax-wrow"},
      carousel(wins, pick),
      pick ? why(pick, all) : null)
      : h("div",{class:"ax-panel empty"},"No winners in this period yet. Tick a post in the Sheet to count it.")
  ];
}
// winners three at a time: arrows to move, dots underneath to show where you are
function carousel(wins, pick){
  const per = matchMedia("(max-width:640px)").matches ? 2 : 3, pages = Math.ceil(wins.length / per);
  if (S.igWinPage == null || S.igWinPage >= pages) S.igWinPage = Math.max(0, Math.floor(wins.indexOf(pick) / per));
  const track = h("div",{class:"ax-track3"}, ...wins.map((r, i) => tile(r, i, r === pick, () => { S.igPick = r.c.id; renderMain(); })));
  const prev = h("button",{class:"ax-arrow", type:"button", "aria-label":"Previous winners"}, "‹");
  const next = h("button",{class:"ax-arrow", type:"button", "aria-label":"Next winners"}, "›");
  const dots = h("div",{class:"ax-dots"}, ...Array.from({length:pages}, (_, i) => h("button",{type:"button", "aria-label":`Winners ${i * per + 1} to ${Math.min(wins.length, i * per + per)}`, onclick:() => go(i)})));
  const where = h("span",{class:"ax-sub"});
  function go(p){
    S.igWinPage = Math.max(0, Math.min(pages - 1, p));
    track.style.transform = `translateX(calc(${-S.igWinPage} * (100% + 16px)))`;
    prev.disabled = S.igWinPage === 0; next.disabled = S.igWinPage === pages - 1;
    [...dots.children].forEach((d, i) => d.classList.toggle("on", i === S.igWinPage));
    where.textContent = `${S.igWinPage * per + 1}–${Math.min(wins.length, S.igWinPage * per + per)} of ${wins.length} · highest score first · click one to see why it won`;
  }
  prev.onclick = () => go(S.igWinPage - 1); next.onclick = () => go(S.igWinPage + 1);
  const view = h("div",{class:"ax-view", tabindex:"0", "aria-label":"Winners", onkeydown:e => { if (e.key === "ArrowLeft") go(S.igWinPage - 1); if (e.key === "ArrowRight") go(S.igWinPage + 1); }}, track);
  let x0 = null; // swipe on touch screens
  view.addEventListener("pointerdown", e => { if (e.pointerType !== "mouse") x0 = e.clientX; });
  view.addEventListener("pointerup", e => { if (x0 != null && Math.abs(e.clientX - x0) > 40) go(S.igWinPage + (e.clientX < x0 ? 1 : -1)); x0 = null; });
  go(S.igWinPage);
  return h("div",{class:"ax-car"},
    h("div",{class:"ax-sec-h", style:"margin-top:4px"}, h("h3",{},"Winners"), where, pages > 1 ? h("span",{class:"ax-arrows"}, prev, next) : null),
    view, pages > 1 ? dots : null);
}
// why it won: the post against a usual Instagram post from the 30 days before it, its tags and the team's note
function why(r, all){
  const from = ymd(addDays(parse(r.date), -30)), peers = all.filter(o => o.p === r.p && o.m && o.date >= from && o.date <= r.date && o !== r);
  const keys = [["views","Views"],["likes","Likes"],["saves","Saves"],["shares","Shares"],["comments","Comments"]];
  const rows = keys.map(([k, l]) => { const v = val(r, k), avg = median(peers.map(o => val(o, k)).filter(x => x != null));
    if (v == null) return null; const mx = Math.max(v, avg || 0) * 1.2 || 1;
    return h("div",{class:"ax-cmp", title:avg == null ? "" : `A usual post: ${big(avg)}`}, h("span",{}, l),
      h("div",{class:"ax-track"}, h("i",{class:avg != null && v < avg ? "lo" : "", style:`width:${v / mx * 100}%`}), avg == null ? null : h("u",{style:`left:${avg / mx * 100}%`})), h("b",{}, big(v))); }).filter(Boolean);
  const tags = [["Pillar", r.c.pillar], ["Format", r.c.formats?.[r.p] || r.c.format], ["Hook", r.c.hook], ["Ask", r.c.cta]].filter(([, v]) => v);
  return h("section",{class:"ax-panel ax-why"},
    h("div",{class:"ax-why-h"}, h("div",{class:"ax-big" + (r.winner ? "" : " dim"), title:explainIndex(r)}, r.index ? `${r.index.toFixed(1)}×` : "—"),
      h("div",{}, h("b",{class:"ax-wt"}, r.c.title), h("div",{class:"ax-sub"}, `${fmtShort(r.date)} · ${r.index ? "against a usual post" : "no usual post to compare yet"}`, r.manual && !r.auto ? " · counted by hand" : ""))),
    h("div",{}, h("h4",{}, "Against a usual post ", h("span",{},"(the line)")), rows.length ? h("div",{}, ...rows) : h("div",{class:"empty"},"No numbers yet.")),
    h("div",{}, h("h4",{},"What it was"), tags.length ? h("div",{class:"ax-tags"}, ...tags.map(([l, v]) => h("span",{}, `${l} `, h("b",{}, v)))) : h("p",{class:"ax-sub"},"No tags yet. Add them in the Sheet."),
      h("h4",{}, r.winner ? "Why it won" : "Notes"), h("blockquote",{}, r.c.learned || "No note yet. Write one in the Sheet's Notes column."),
      r.c.repurposeTo ? h("p",{class:"ax-sub"}, `Reuse in: ${r.c.repurposeTo}${r.c.repurposeStatus ? ` · ${r.c.repurposeStatus}` : ""}`) : null,
      h("button",{class:"link", type:"button", onclick:() => openItem(r.c.id, r.p, "numbers")},"Open the post")));
}
