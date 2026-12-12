// Analytics · LinkedIn: the FIESTA company page, from LinkedIn's content export (Page › Analytics › Content › Export, past 365 days).
// Stored in the linkedin collection: one doc per post (p-<activity id>) and one per month of daily totals (m-YYYY-MM, days.dNN).
// Import only adds or updates; a shorter export never wipes other days.
import { S, db, h, isAdmin, renderMain, toast, dbErr, parse, safeUrl } from "./core.js";

const BLUE = "#0A66C2";
const num = v => v == null ? "—" : Number(v).toLocaleString("en-US");
const pct = v => v == null ? "—" : `${(+v).toFixed(1)}%`;
const day = d => parse(d).toLocaleDateString("en-US", {month:"short", day:"numeric"});
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export const liPosts = () => (S.linkedin || []).filter(r => r.kind === "post").sort((a, b) => b.date.localeCompare(a.date));
export function liDays(){
  const out = [];
  for (const m of (S.linkedin || []).filter(r => r.kind === "month"))
    for (const [k, v] of Object.entries(m.days || {})) out.push({date:`${m.month}-${k.slice(1)}`, ...v});
  return out.sort((a, b) => a.date.localeCompare(b.date));
}
const eng = t => t.imp ? (t.clicks + t.react + t.comm + t.repost) / t.imp * 100 : null;
const total = a => { const t = {imp:0, clicks:0, react:0, comm:0, repost:0}; a.forEach(d => { for (const k in t) t[k] += d[k] || 0; }); t.er = eng(t); return t; };
const window_ = (days, back) => { const end = new Date(); end.setHours(0, 0, 0, 0); end.setDate(end.getDate() - days * back);
  const start = new Date(end); start.setDate(start.getDate() - days); return [iso(start), iso(end)]; };
const inWin = (list, [a, b]) => list.filter(r => r.date > a && r.date <= b);

/* ---------- import: LinkedIn's .xls (read with SheetJS, loaded only when someone imports) ---------- */
async function importXls(){
  const pick = h("input",{type:"file", accept:".xls,.xlsx", style:"display:none"});
  pick.onchange = async () => {
    const f = pick.files[0]; if (!f) return;
    try{
      const XLSX = await import("https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs");
      const wb = XLSX.read(await f.arrayBuffer());
      const rows = name => { const sh = wb.Sheets[name]; if (!sh) throw new Error("not linkedin");
        return XLSX.utils.sheet_to_json(sh, {range:1, defval:"", raw:false}); };
      const n = v => { const t = String(v ?? "").replace(/[,\s]/g, ""); return t === "" || isNaN(+t) ? null : +t; };
      const ymd = s => { const [m, d, y] = String(s).split("/"); return y ? `${y.length === 2 ? "20" + y : y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}` : ""; };
      const at = new Date().toISOString(), months = {};
      for (const x of rows("Metrics")){
        const d = ymd(x["Date"]); if (!d) continue;
        (months[d.slice(0, 7)] ||= {})["d" + d.slice(8)] = {imp:n(x["Impressions (total)"]) || 0, uniq:n(x["Unique impressions (organic)"]) || 0, clicks:n(x["Clicks (total)"]) || 0,
          react:n(x["Reactions (total)"]) || 0, comm:n(x["Comments (total)"]) || 0, repost:n(x["Reposts (total)"]) || 0};
      }
      for (const [m, days] of Object.entries(months))
        await db.collection("linkedin").doc("m-" + m).set({kind:"month", month:m, days, source:"linkedin-export", importedAt:at, updatedAt:at}, {merge:true});
      let p = 0;
      for (const x of rows("All posts")){
        const link = String(x["Post link"] || "").trim(), id = (link.match(/\d{8,}/g) || []).pop(); if (!id) continue;
        await db.collection("linkedin").doc("p-" + id).set({kind:"post", date:ymd(x["Created date"]), title:String(x["Post title"] || "").replace(/\s+/g, " ").trim().slice(0, 600), link,
          postedBy:String(x["Posted by"] || "").trim(), audience:String(x["Audience"] || "").trim(), contentType:String(x["Content Type"] || "").trim(), postType:String(x["Post type"] || "").trim(),
          impressions:n(x["Impressions"]), views:n(x["Views"]), clicks:n(x["Clicks"]), likes:n(x["Likes"]), comments:n(x["Comments"]), reposts:n(x["Reposts"]), follows:n(x["Follows"]),
          ctr:n(x["Click through rate (CTR)"]), er:n(x["Engagement rate"]), source:"linkedin-export", importedAt:at, updatedAt:at}, {merge:true});
        p++;
      }
      toast(`LinkedIn updated: ${Object.keys(months).length} months of daily numbers, ${p} posts.`);
    }catch(e){ toast(e.message === "not linkedin" ? "That isn't LinkedIn's content export (it needs the Metrics and All posts sheets)." : dbErr(e)); }
  };
  document.body.append(pick); pick.click(); setTimeout(() => pick.remove(), 60e3);
}

/* ---------- chart: one line, week by week ---------- */
const METRICS = [["imp","Impressions", num], ["clicks","Clicks", num], ["react","Reactions", num], ["er","Engagement rate", pct]];
function weekly(days){
  const w = new Map();
  for (const d of days){ const t = parse(d.date); t.setDate(t.getDate() - ((t.getDay() + 6) % 7)); const k = iso(t); if (!w.has(k)) w.set(k, []); w.get(k).push(d); }
  return [...w.entries()].map(([date, a]) => ({date, ...total(a)}));
}
function chart(rows, key){
  const W = matchMedia("(max-width:640px)").matches ? 420 : 900, H = 230, L = 50, R = 16, T = 14, B = 28;
  if (rows.length < 2) return h("p",{class:"ax-sub"},"Not enough days yet.");
  const vals = rows.map(r => r[key] ?? 0); let hi = Math.max(...vals) * 1.15 || 1;
  const x = i => L + (W - L - R) * (i / (rows.length - 1)), y = v => T + (H - T - B) * (1 - v / hi);
  const fmtv = METRICS.find(m => m[0] === key)[2], axis = v => key === "er" ? `${v.toFixed(0)}%` : v >= 1000 ? `${(v / 1000).toFixed(1)}K` : v.toFixed(0);
  const svg = [`<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="LinkedIn ${key} by week">`];
  [0, 1, 2, 3].forEach(i => { const v = hi * i / 3; svg.push(`<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="lc-grid"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end" class="lc-axis">${axis(v)}</text>`); });
  let lastM = "";
  rows.forEach((r, i) => { const m = r.date.slice(0, 7); if (m !== lastM){ lastM = m; svg.push(`<text x="${x(i)}" y="${H - 8}" text-anchor="middle" class="lc-axis">${parse(r.date).toLocaleDateString("en-US",{month:"short"})}</text>`); } });
  svg.push(`<path d="${rows.map((r, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(r[key] ?? 0).toFixed(1)}`).join(" ")}" fill="none" stroke="${BLUE}" stroke-width="2" stroke-linejoin="round"/>`);
  rows.forEach((r, i) => svg.push(`<g class="nl-pt"><circle cx="${x(i)}" cy="${y(r[key] ?? 0)}" r="8" fill="transparent"/><circle cx="${x(i)}" cy="${y(r[key] ?? 0)}" r="3" fill="${BLUE}" stroke="#fff" stroke-width="1.5"/><title>Week of ${day(r.date)} · ${fmtv(r[key])}</title></g>`));
  svg.push("</svg>");
  const wrap = h("div",{class:"lc"}); wrap.innerHTML = svg.join(""); return wrap;
}

const RANGES = [["30","Last 30 days",30],["90","Last 90 days",90],["365","Last 12 months",365]];
const postLink = (r, text) => safeUrl(r.link) ? h("a",{href:r.link, target:"_blank", rel:"noopener", title:"Open on LinkedIn"}, text, " ↗") : h("span",{}, text);
const short = (t, n) => t.length > n ? t.slice(0, n - 1).trimEnd() + "…" : t;

export function viewLinkedIn(extra){
  const days = liDays(), posts = liPosts();
  const right = isAdmin() ? h("button",{class:"btn", type:"button", onclick:importXls, title:"LinkedIn page › Analytics › Content › Export (past 365 days)"},"Import LinkedIn file") : null;
  if (!days.length && !posts.length) return [h("div",{class:"ax-subrow"}, h("span"), h("span"), right), h("section",{class:"ax-panel ax-soonbox"}, h("h3",{},"No LinkedIn numbers yet"),
    h("p",{},"On the FIESTA LinkedIn page: Analytics › Content › Export, past 365 days. Then import that file here."), right), ...(extra || [])];
  const rk = RANGES.some(r => r[0] === S.fnPeriod) ? S.fnPeriod : S.fnPeriod === "all" ? "365" : "90", n = RANGES.find(r => r[0] === rk)[2];
  const key = METRICS.some(([k]) => k === S.liKey) ? S.liKey : "imp";
  const range = h("select",{class:"an-sel", "aria-label":"Period", onchange:e => { S.fnPeriod = e.target.value; renderMain(); }}, ...RANGES.map(([k, l]) => h("option",{value:k}, l))); range.value = rk;
  const cw = window_(n, 0), pw = window_(n, 1), cur = total(inWin(days, cw)), prev = total(inWin(days, pw)), hasPrev = inWin(days, pw).length > n * .8;
  const curPosts = inWin(posts, cw), prevPosts = inWin(posts, pw);
  const ch = (a, b, isRate) => { if (!hasPrev || a == null || !b) return h("small",{class:"ax-sub"}, hasPrev ? "—" : "no earlier numbers");
    const d = isRate ? a - b : (a - b) / b * 100;
    return h("small",{class:d >= 0 ? "up" : "down"}, isRate ? `${d >= 0 ? "+" : ""}${d.toFixed(1)} pts vs the ${n} days before` : `${d >= 0 ? "▲" : "▼"} ${Math.abs(d).toFixed(0)}% vs the ${n} days before`); };
  const tile = (l, v, c, tip) => h("div",{title:tip || null}, h("span",{class:"ax-sub"}, l), h("b",{}, v), c);
  const top = curPosts.slice().sort((a, b) => (b.impressions || 0) - (a.impressions || 0)).slice(0, 3);
  const last = (S.linkedin || []).map(r => r.importedAt || "").sort().pop();
  return [
    h("div",{class:"ax-subrow"}, h("span",{class:"ax-sub"}, `FIESTA company page · ${posts.length} posts · last import ${last ? day(last.slice(0, 10)) : "—"}`), h("span"), h("div",{class:"row"}, range, right)),
    h("section",{class:"ax-strip"},
      tile("Posts", num(curPosts.length), h("small",{class:"ax-sub"}, hasPrev ? `${prevPosts.length} the ${n} days before` : "")),
      tile("Impressions", num(cur.imp), ch(cur.imp, prev.imp), "How many times the page's posts were shown"),
      tile("Clicks", num(cur.clicks), ch(cur.clicks, prev.clicks)),
      tile("Reactions", num(cur.react), ch(cur.react, prev.react), `${num(cur.comm)} comments · ${num(cur.repost)} reposts`),
      tile("Engagement rate", pct(cur.er), ch(cur.er, prev.er, true), "Clicks, reactions, comments and reposts ÷ impressions")),
    h("section",{class:"ax-panel"},
      h("div",{class:"nl-ch-h"},
        h("div",{class:"ax-tabs", role:"group", "aria-label":"Measure"}, ...METRICS.map(([k, l]) => h("button",{type:"button", "aria-pressed":String(k === key), onclick:() => { S.liKey = k; renderMain(); }}, l))),
        h("span",{class:"ax-sub"}, "week by week")),
      chart(weekly(inWin(days, cw)), key)),
    top.length ? h("section",{class:"ax-panel"}, h("h3",{},"Top posts in this period"), h("span",{class:"ax-sub"}, "by impressions"),
      h("div",{class:"li-top"}, ...top.map((r, i) => h("div",{class:"li-post"},
        h("div",{class:"li-post-h"}, h("b",{}, `#${i + 1}`), h("span",{class:"ax-sub"}, `${day(r.date)} · ${r.postedBy}`)),
        h("p",{class:"li-txt"}, postLink(r, short(r.title, 140))),
        h("div",{class:"li-kpis"}, h("span",{}, h("b",{}, num(r.impressions)), " impressions"), h("span",{}, h("b",{}, num(r.clicks)), " clicks"),
          h("span",{}, h("b",{}, r.er == null ? "—" : `${(r.er * 100).toFixed(1)}%`), " engagement")))))) : null,
    h("details",{class:"ax-fold"}, h("summary",{}, `All posts (${posts.length})`),
      h("div",{class:"tbl-scroll"}, h("table",{class:"tbl"},
        h("thead",{}, h("tr",{}, h("th",{},"Posted"), h("th",{},"Post"), h("th",{},"By"), h("th",{class:"num"},"Impressions"), h("th",{class:"num"},"Clicks"), h("th",{class:"num"},"Likes"), h("th",{class:"num"},"Comments"), h("th",{class:"num"},"Reposts"), h("th",{class:"num"},"Engagement"))),
        h("tbody",{}, ...posts.map(r => h("tr",{}, h("td",{}, day(r.date)), h("td",{class:"li-cell"}, postLink(r, short(r.title, 90))), h("td",{}, r.postedBy),
          h("td",{class:"mono"}, num(r.impressions)), h("td",{class:"mono"}, num(r.clicks)), h("td",{class:"mono"}, num(r.likes)), h("td",{class:"mono"}, num(r.comments)), h("td",{class:"mono"}, num(r.reposts)),
          h("td",{class:"mono"}, r.er == null ? "—" : `${(r.er * 100).toFixed(1)}%`))))))),
    ...(extra || [])
  ];
}
// Overview card: impressions in the last 30 days
export function liCardBody(){
  const days = liDays(); if (!days.length) return null;
  const cur = total(inWin(days, window_(30, 0))), prev = total(inWin(days, window_(30, 1)));
  const d = prev.imp ? (cur.imp - prev.imp) / prev.imp * 100 : null;
  const weeks = weekly(inWin(days, window_(56, 0))).slice(-8), hi = Math.max(1, ...weeks.map(w => w.imp));
  return [h("div",{class:"ax-chan-v"}, h("b",{}, num(cur.imp)), d == null ? null : h("span",{class:d >= 0 ? "up" : "down"}, `${d >= 0 ? "▲" : "▼"} ${Math.abs(d).toFixed(0)}%`)),
    h("div",{class:"ax-sub"}, "impressions · last 30 days"),
    h("div",{class:"ax-spark", "aria-hidden":"true"}, ...weeks.map(w => h("i",{style:`height:${Math.max(6, w.imp / hi * 100)}%`}))),
    h("div",{class:"ax-chan-w"}, h("b",{}, pct(cur.er)), ` engagement · ${num(cur.clicks)} clicks`)];
}
