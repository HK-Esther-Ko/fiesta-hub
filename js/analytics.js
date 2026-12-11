// Analytics: Overview, Instagram (Wins, the Sheet, the monthly account totals), LinkedIn and Newsletter (coming soon).
import { S, db, h, icon, isAdmin, registerView, renderMain, pad, toast, dbErr, openDrawer, closeDrawer, deleteButton, field, input, textarea } from "./core.js";
import { viewSheet, viewNewsletterPicks, filterBar, funnelRows, filtered } from "./funnel.js";
import { viewNewsletter } from "./newsletter.js";
import { viewLinkedIn } from "./linkedin.js";
import { viewOverview, viewWins } from "./insights.js";

export const METRICS = [
  ["igNewFollowers","New followers","Insights → Followers → follows minus unfollows for the month"],
  ["igShares","Shares","Insights → Interactions → Shares"],
  ["igSaves","Saves","Insights → Interactions → Saves"],
  ["igProfileVisits","Profile visits","Insights → Profile activity → Profile visits"],
  ["igLinkClicks","Bio link clicks","Insights → Profile activity → External link taps"],
  ["igViews","Total views","Insights → Views"],
  ["igInteractions","Total interactions","Insights → Interactions"]
];
export const monthLabel = (ym, long) => new Date(+ym.slice(0, 4), +ym.slice(5, 7) - 1, 1).toLocaleDateString("en-US", long ? {month:"long", year:"numeric"} : {month:"short"});
export const num = v => v == null ? "—" : Math.round(v).toLocaleString("en-US");
export const signed = v => v == null ? "—" : `${v > 0 ? "+" : ""}${Math.round(v).toLocaleString("en-US")}`;
export function kpiRows(){
  return (S.kpis || []).map(r => {
    const x = {...r};
    if (x.igNewFollowers == null && x.igGrowth != null) x.igNewFollowers = x.igGrowth;
    if (x.igLinkClicks != null && x.igProfileVisits) x.igClickRate = +((x.igLinkClicks / x.igProfileVisits) * 100).toFixed(1);
    return x;
  }).sort((a, b) => a.id.localeCompare(b.id));
}
export function change(cur, prev){
  if (cur == null || prev == null || !prev) return null;
  const p = (cur - prev) / Math.abs(prev) * 100; return {up:p >= 0, text:`${p >= 0 ? "+" : ""}${p.toFixed(1)}%`};
}
const deltaEl = (cur, prev, label) => { const d = change(cur, prev); return d ? h("div",{class:"kpi-d " + (d.up ? "up" : "down")}, `${d.up ? "▲" : "▼"} ${d.text} vs ${label}`) : h("div",{class:"kpi-d muted"}, label ? `No ${label} number to compare` : "Pick a month to compare"); };

// single-series line, 2px stroke, 8px markers, crosshair + tooltip
export function lineChart(rows, key, size){
  const pts = rows.filter(r => typeof r[key] === "number");
  if (pts.length < 2) return h("div",{class:"empty"},"Needs two months of numbers.");
  const W = size?.w || 680, H = size?.h || 220, L = 44, R = 14, T = 14, B = 28;
  const vals = pts.map(p => p[key]); let lo = Math.min(...vals), hi = Math.max(...vals);
  if (lo === hi){ lo -= 1; hi += 1; }
  const pv = (hi - lo) * 0.15; lo = lo < 0 ? lo - pv : Math.max(0, lo - pv); hi += pv;
  const x = i => L + (W - L - R) * (i / (pts.length - 1)), y = v => T + (H - T - B) * (1 - (v - lo) / (hi - lo));
  const ticks = [0, 1, 2, 3].map(i => lo + (hi - lo) * i / 3);
  const ax = v => Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(v >= 10000 ? 0 : 1)}K` : String(Math.round(v));
  const path = pts.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p[key]).toFixed(1)}`).join(" ");
  const wrap = h("div",{class:"lc"});
  wrap.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Monthly trend">
    ${ticks.map(t => `<line x1="${L}" x2="${W-R}" y1="${y(t).toFixed(1)}" y2="${y(t).toFixed(1)}" class="lc-grid"/><text x="${L-8}" y="${(y(t)+4).toFixed(1)}" text-anchor="end" class="lc-axis">${ax(t)}</text>`).join("")}
    ${pts.map((p, i) => `<text x="${x(i).toFixed(1)}" y="${H-8}" text-anchor="middle" class="lc-axis">${monthLabel(p.id)}</text>`).join("")}
    <path d="${path} L${x(pts.length-1).toFixed(1)},${H-B} L${x(0).toFixed(1)},${H-B} Z" class="lc-area"/><path d="${path}" class="lc-line"/>
    ${pts.map((p, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(p[key]).toFixed(1)}" r="4" class="lc-dot${i === pts.length-1 ? " end" : ""}"/>`).join("")}
    <line class="lc-cross" y1="${T}" y2="${H-B}" x1="0" x2="0" visibility="hidden"/>
    <rect x="${L}" y="${T}" width="${W-L-R}" height="${H-T-B}" fill="transparent" class="lc-hit"/></svg>`;
  const tip = h("div",{class:"lc-tip", hidden:true}); wrap.append(tip);
  const svg = wrap.querySelector("svg"), cross = wrap.querySelector(".lc-cross"), hit = wrap.querySelector(".lc-hit");
  hit.addEventListener("pointermove", ev => {
    const r = svg.getBoundingClientRect(), sx = (ev.clientX - r.left) * W / r.width;
    const i = Math.max(0, Math.min(pts.length - 1, Math.round((sx - L) / ((W - L - R) / (pts.length - 1)))));
    cross.setAttribute("x1", x(i)); cross.setAttribute("x2", x(i)); cross.setAttribute("visibility", "visible");
    tip.replaceChildren(h("div",{class:"small muted"}, monthLabel(pts[i].id, true)), h("b",{}, num(pts[i][key])));
    tip.hidden = false; tip.style.left = Math.min(Math.max(x(i) * r.width / W, 60), r.width - 60) + "px"; tip.style.top = (y(pts[i][key]) * r.height / H) + "px";
  });
  hit.addEventListener("pointerleave", () => { tip.hidden = true; cross.setAttribute("visibility", "hidden"); });
  return wrap;
}

// tabs: Overview (every channel, light), Instagram (Wins · Sheet · Account), LinkedIn and Newsletter (coming soon)
const AN_TABS = [["overview","Overview"],["instagram","Instagram"],["newsletter","Newsletter"],["linkedin","LinkedIn"]];
const SOON = new Set();
const BRAND = {instagram:["#E1306C","instagram"], linkedin:["#0A66C2","linkedin"], newsletter:["#1b1d22","newsletter"]};
// older links and buttons still say dashboard / sheet / picks / monthly
const LEGACY = {dashboard:["overview"], funnel:["overview"], sheet:["instagram","sheet"], picks:["newsletter"], monthly:["instagram","account"]};
export const anTab = () => {
  const old = LEGACY[S.anTab]; if (old){ S.anTab = old[0]; if (old[1]) S.igSub = old[1]; }
  return AN_TABS.some(([k]) => k === S.anTab) ? S.anTab : "overview";
};
const IG_SUBS = [["wins","Wins"],["sheet","Sheet"],["account","Account"]];
export const igSub = () => IG_SUBS.some(([k]) => k === S.igSub) ? S.igSub : "wins";
const chIcon = (k, size) => h("span",{class:"ax-ico" + (size ? " lg" : ""), style:`background:${BRAND[k][0]}`}, icon(BRAND[k][1], size || 12));
function viewAnalytics(){
  const tab = anTab();
  const nav = h("nav",{class:"ax-nav", "aria-label":"Channels"}, ...AN_TABS.map(([k, l]) =>
    h("button",{type:"button", "aria-current":k === tab ? "page" : null, onclick:() => { S.anTab = k; renderMain(); }},
      k === "overview" ? null : chIcon(k), l, SOON.has(k) ? h("span",{class:"ax-soon"},"Soon") : null)));
  const head = h("div",{class:"page-h"}, h("div",{}, h("h2",{},"Analytics")));
  const soon = (k, title, text) => h("section",{class:"ax-panel ax-soonbox"}, chIcon(k, 18), h("h3",{}, title), h("p",{}, text));
  if (tab === "overview"){ S.fnPlat = "Instagram"; return [head, nav, ...viewOverview()]; }
  if (tab === "linkedin"){ S.fnPlat = "LinkedIn";
    // the page's numbers from LinkedIn's export; the hand-typed sheet (calendar LinkedIn posts) stays folded below
    return [head, nav, ...viewLinkedIn([h("details",{class:"ax-fold"}, h("summary",{}, "Typed by hand on calendar posts (LinkedIn sheet)"),
      h("div",{class:"ax-head"}, h("span"), filterBar(funnelRows(), true)), ...viewSheet())])]; }
  if (tab === "newsletter"){
    // Results: how the issues did · Next issue: pick Instagram winners to feature (the writing itself happens in Mailchimp)
    const ns = S.nlSub === "next" ? "next" : "results";
    const nsub = h("nav",{class:"ax-subnav", "aria-label":"Newsletter"}, ...[["results","Results"],["next","Next issue"]].map(([k, l]) =>
      h("button",{type:"button", "aria-current":k === ns ? "page" : null, onclick:() => { S.nlSub = k; renderMain(); }}, l)));
    return ns === "results" ? [head, nav, ...viewNewsletter(nsub)]
      : [head, nav, h("div",{class:"ax-subrow"}, nsub, h("span",{class:"ax-sub"},"Instagram winners to feature in the next issue · decide at the Wednesday meeting, write it in Mailchimp"), h("span")), ...viewNewsletterPicks()];
  }
  // Instagram
  S.fnPlat = "Instagram";
  const sub = igSub(), {rows, scored} = filtered();
  const count = {wins:new Set(scored.filter(r => r.winner).map(r => r.c.id)).size, sheet:rows.length};
  const subnav = h("nav",{class:"ax-subnav", "aria-label":"Instagram"}, ...IG_SUBS.map(([k, l]) =>
    h("button",{type:"button", "aria-current":k === sub ? "page" : null, onclick:() => { S.igSub = k; renderMain(); }}, l, count[k] != null ? h("b",{}, count[k]) : null)));
  const right = sub === "account" ? h("div",{class:"row"}, monthSel(), isAdmin() ? h("button",{class:"btn", type:"button", onclick:() => openKpi(null)},"+ Add a month") : null) : filterBar(funnelRows(), true);
  const sub2 = {wins:"Winners get 1.5× a usual post, or are ticked in the Sheet", sheet:"Tick Winner to pick a win · edits save by themselves · the Google Sheet copies this every 5 minutes",
    account:"Whole-account totals from Instagram Insights, entered once a month"}[sub];
  return [head, nav, h("div",{class:"ax-subrow"}, subnav, h("span",{class:"ax-sub"}, sub2), right),
    ...(sub === "wins" ? viewWins() : sub === "sheet" ? viewSheet() : viewAccount())];
}
// which month the numbers at the top of Account show
function monthSel(){
  const rows = kpiRows(); if (!rows.length) return null;
  const cur = rows.find(r => r.id === S.kpiMonth) || rows[rows.length - 1];
  const sel = h("select",{class:"an-sel", "aria-label":"Month", onchange:ev => { S.kpiMonth = ev.target.value; renderMain(); }},
    ...rows.slice().reverse().map(r => h("option",{value:r.id}, monthLabel(r.id, true)))); sel.value = cur.id;
  return sel;
}
// Instagram · Account: the monthly Insights totals and one chart for every measure
const STRIP = [["igViews","Views"],["igInteractions","Interactions"],["igNewFollowers","New followers"],["igProfileVisits","Profile visits"],["igLinkClicks","Bio link clicks"]];
function viewAccount(){
  const rows = kpiRows();
  if (!rows.length) return [h("section",{class:"ax-panel ax-soonbox"}, h("h3",{},"No months yet"), h("p",{},"Add last month's numbers from Instagram Insights to start this page."),
    isAdmin() ? h("button",{class:"btn primary", type:"button", onclick:() => openKpi(null)},"+ Add a month") : null)];
  const cur = rows.find(r => r.id === S.kpiMonth) || rows[rows.length - 1], prev = rows[rows.indexOf(cur) - 1];
  const key = METRICS.some(([k]) => k === S.acKey) ? S.acKey : "igViews";
  return [
    h("section",{class:"ax-strip"}, ...STRIP.map(([k, l]) => { const d = change(cur[k], prev?.[k]);
      return h("div",{}, h("span",{class:"ax-sub"}, l), h("b",{}, k === "igNewFollowers" ? signed(cur[k]) : num(cur[k])),
        h("small",{class:d ? (d.up ? "up" : "down") : "ax-sub"}, d ? `${d.text} vs ${monthLabel(prev.id)}` : prev ? `no ${monthLabel(prev.id)} number` : "first month")); })),
    h("div",{},
      h("section",{class:"ax-panel"},
        h("div",{class:"ax-tabs", role:"group", "aria-label":"Measure"}, ...METRICS.map(([k, l]) => h("button",{type:"button", "aria-pressed":String(k === key), onclick:() => { S.acKey = k; renderMain(); }}, l))),
        lineChart(rows, key, {w:900, h:220}))),
    h("details",{class:"ax-fold"}, h("summary",{}, "All months"),
      h("div",{class:"tbl-scroll"}, h("table",{class:"tbl"},
        h("thead",{}, h("tr",{}, h("th",{},"Month"), ...METRICS.map(([, l]) => h("th",{}, l)), h("th",{},"Click rate"), isAdmin() ? h("th",{}) : null)),
        h("tbody",{}, ...rows.slice().reverse().map(r => h("tr",{}, h("td",{}, h("b",{}, monthLabel(r.id, true))),
          ...METRICS.map(([k]) => h("td",{class:"mono"}, k === "igNewFollowers" ? signed(r[k]) : num(r[k]))), h("td",{class:"mono"}, r.igClickRate == null ? "—" : r.igClickRate + "%"),
          isAdmin() ? h("td",{}, h("button",{class:"link", type:"button", onclick:() => openKpi(r.id)},"Edit")) : null))))))
  ];
}
function openKpi(id){
  const r = id ? (S.kpis || []).find(x => x.id === id) || {} : {};
  const now = new Date(), pm = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const month = input("kp-month", id || `${pm.getFullYear()}-${pad(pm.getMonth() + 1)}`, {type:"month"}); month.disabled = !!id;
  const inputs = METRICS.map(([k, l, hint]) => [k, l, hint, input("kp-" + k, r[k] == null ? "" : String(r[k]), {inputmode:"numeric", placeholder:"e.g. 120"})]);
  const msg = h("div",{class:"cmp-status"});
  openDrawer(id ? `Instagram · ${monthLabel(id, true)}` : "Add a month", [
    h("p",{class:"small muted", style:"margin:0"},"Set the Insights date range to the whole month, then copy each total."),
    h("div",{class:"fields"}, field("Month", month, true),
      ...inputs.map(([k, l, hint, i]) => h("div",{class:"field"}, h("label",{for:i.id}, l), i, h("span",{class:"hint"}, hint))),
),
    h("div",{class:"d-actions"}, id ? deleteButton(() => db.collection("kpis").doc(id).delete()) : h("span",{}),
      h("button",{class:"btn primary", type:"button", onclick:async () => {
        if (!/^\d{4}-\d{2}$/.test(month.value)){ msg.textContent = "Pick a month."; return; }
        if (month.value !== id && (S.kpis || []).some(x => x.id === month.value)){ msg.textContent = `${monthLabel(month.value, true)} already has numbers. Open that month to change it.`; return; }
        const data = {month:month.value, experiment:r.experiment || "", notes:r.notes || "", updatedAt:new Date().toISOString()};
        for (const [k, l, , i] of inputs){ const v = i.value.replace(/[,\s]/g, ""); if (v === "") continue; if (isNaN(+v)){ msg.textContent = `${l} needs a number.`; return; } data[k] = +v; }
        try{ await db.collection("kpis").doc(month.value).set(data); S.kpiMonth = month.value; closeDrawer(); toast("Saved."); }catch(e){ msg.textContent = dbErr(e); }
      }}, "Save"))
  ]);
}

registerView("analytics", viewAnalytics);
