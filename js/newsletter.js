// Analytics · Newsletter: every Mailchimp issue (FIESTA Focus and FoundHERs HERald) from the newsletters collection.
// Filled from Mailchimp's "Detailed message performance" CSV (Analytics › Marketing dashboard › Compare message performance › Export)
// until the API is connected. Import only adds or updates issues; it never deletes one.
import { S, db, h, isAdmin, renderMain, toast, dbErr, parse } from "./core.js";

export const NL_BRANDS = {"FIESTA Focus":"#e0622a", "FoundHERs HERald":"#c2477f"};
const short = k => k === "FIESTA Focus" ? "ff" : "fh";
export const nlIssues = () => (S.newsletters || []).slice().sort((a, b) => a.date.localeCompare(b.date));
const pct = v => v == null ? "—" : `${(+v).toFixed(1)}%`;
const num = v => v == null ? "—" : Number(v).toLocaleString("en-US");
const day = d => parse(d).toLocaleDateString("en-US", {month:"short", day:"numeric"});
const avg = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : null;
const unsubRate = r => r.delivered ? r.unsubs / r.delivered * 100 : null;

// Mailchimp's CSV → issues (the 5-person re-sends and tests are skipped)
function parseCsv(text){
  const rows = []; let row = [], cur = "", q = false;
  for (let i = 0; i < text.length; i++){
    const ch = text[i];
    if (q){ if (ch === '"' && text[i + 1] === '"'){ cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
    else if (ch === '"') q = true; else if (ch === ","){ row.push(cur); cur = ""; }
    else if (ch === "\n" || ch === "\r"){ if (ch === "\r" && text[i + 1] === "\n") i++; row.push(cur); rows.push(row); row = []; cur = ""; }
    else cur += ch;
  }
  if (cur || row.length){ row.push(cur); rows.push(row); }
  const head = (rows.shift() || []).map(x => x.replace(/^﻿/, "").trim());
  const col = name => head.findIndex(x => x.toLowerCase() === name.toLowerCase());
  const need = ["Title","Send Date","Total Sends","Successful Deliveries","Unique Opens (MPP included)","Unique Clicks","Unsubscribes"];
  if (need.some(n => col(n) < 0)) throw new Error("not mailchimp");
  const n = s => { const t = String(s || "").replace(/[,%\s]/g, ""); return t === "" || isNaN(+t) ? null : +t; };
  const unesc = s => { const el = document.createElement("textarea"); el.innerHTML = s; return el.value.replace(/\s+/g, " ").trim(); };
  return rows.filter(r => r.length >= head.length - 1).map(r => {
    const g = k => r[col(k)], title = unesc(g("Title") || ""), [m, d, y] = String(g("Send Date") || "").split("/");
    if (!y || /^\[re-sent\]/i.test(title) || (n(g("Total Sends")) || 0) < 50) return null;
    const date = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`, brand = /foundhers/i.test(title) ? "FoundHERs HERald" : "FIESTA Focus";
    return {id:`${date}-${short(brand)}`, date, brand, title, subject:unesc(g("Subject") || ""), sends:n(g("Total Sends")), delivered:n(g("Successful Deliveries")),
      bounces:n(g("Total Bounces")), opens:n(g("Unique Opens (MPP included)")), opensNoMpp:n(g("Unique Opens (MPP excluded)")), openRate:n(g("Open Rate (MPP included)")),
      clicks:n(g("Unique Clicks")), clickRate:n(g("Click Rate")), unsubs:n(g("Unsubscribes")), spam:n(g("Abuse Reports")) || 0, source:"mailchimp-csv"};
  }).filter(Boolean);
}
function importCsv(){
  const pick = h("input",{type:"file", accept:".csv,text/csv", style:"display:none"});
  pick.onchange = async () => {
    const f = pick.files[0]; if (!f) return;
    try{
      const list = parseCsv(await f.text()), at = new Date().toISOString();
      for (const {id, ...r} of list) await db.collection("newsletters").doc(id).set({...r, importedAt:at}, {merge:true});
      toast(`${list.length} issue${list.length === 1 ? "" : "s"} updated from Mailchimp.`);
    }catch(e){ toast(e.message === "not mailchimp" ? "That isn't Mailchimp's message performance file." : dbErr(e)); }
  };
  document.body.append(pick); pick.click(); setTimeout(() => pick.remove(), 60e3);
}

// one line per newsletter, issue by issue
const METRICS = [["openRate","Open rate", pct], ["clickRate","Click rate", pct], ["unsub","Unsubscribe rate", v => v == null ? "—" : `${v.toFixed(2)}%`], ["delivered","Delivered", num]];
const valOf = (r, k) => k === "unsub" ? unsubRate(r) : r[k];
function chart(list, key){
  const W = 900, H = 230, L = 46, R = 16, T = 14, B = 28;
  const from = list.length ? list[0].date : "", to = list.length ? list[list.length - 1].date : "";
  const t = d => parse(d).getTime(), t0 = from ? t(from) : 0, t1 = to ? t(to) : 1;
  const vals = list.map(r => valOf(r, key)).filter(v => v != null);
  let lo = Math.min(...vals), hi = Math.max(...vals); if (lo === hi){ lo -= 1; hi += 1; }
  const pad = (hi - lo) * .15; lo = Math.max(0, lo - pad); hi += pad;
  const x = d => L + (W - L - R) * ((t(d) - t0) / Math.max(1, t1 - t0)), y = v => T + (H - T - B) * (1 - (v - lo) / (hi - lo));
  const fmtv = METRICS.find(m => m[0] === key)[2], axis = v => key === "delivered" ? `${(v / 1000).toFixed(1)}K` : `${v.toFixed(key === "unsub" ? 1 : 0)}%`;
  const months = []; if (from){ const d = parse(from); d.setDate(1); while (d.getTime() <= t1){ if (d.getTime() >= t0) months.push(new Date(d)); d.setMonth(d.getMonth() + 1); } }
  const svg = [`<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Newsletter ${key} by issue">`];
  [0, 1, 2, 3].forEach(i => { const v = lo + (hi - lo) * i / 3; svg.push(`<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="lc-grid"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end" class="lc-axis">${axis(v)}</text>`); });
  months.forEach(m => { const d = m.toISOString().slice(0, 10), mx = L + (W - L - R) * ((m.getTime() - t0) / Math.max(1, t1 - t0)); svg.push(`<text x="${mx}" y="${H - 8}" text-anchor="middle" class="lc-axis">${m.toLocaleDateString("en-US",{month:"short"})}</text>`); });
  for (const [brand, c] of Object.entries(NL_BRANDS)){
    const pts = list.filter(r => r.brand === brand && valOf(r, key) != null);
    if (!pts.length) continue;
    svg.push(`<path d="${pts.map((r, i) => `${i ? "L" : "M"}${x(r.date).toFixed(1)},${y(valOf(r, key)).toFixed(1)}`).join(" ")}" fill="none" stroke="${c}" stroke-width="2" stroke-linejoin="round"/>`);
    pts.forEach(r => svg.push(`<g class="nl-pt"><circle cx="${x(r.date)}" cy="${y(valOf(r, key))}" r="9" fill="transparent"/><circle cx="${x(r.date)}" cy="${y(valOf(r, key))}" r="4" fill="${c}" stroke="#fff" stroke-width="2"/><title>${day(r.date)} · ${brand} · ${fmtv(valOf(r, key))}\n${r.subject.replace(/[<&]/g, "")}</title></g>`));
  }
  svg.push("</svg>");
  const wrap = h("div",{class:"lc"}); wrap.innerHTML = svg.join(""); return wrap;
}

export function viewNewsletter(){
  const all = nlIssues();
  const right = isAdmin() ? h("button",{class:"btn", type:"button", onclick:importCsv, title:"Mailchimp › Analytics › Marketing dashboard › Compare message performance › Export"},"Import Mailchimp CSV") : null;
  if (!all.length) return [h("section",{class:"ax-panel ax-soonbox"}, h("h3",{},"No issues yet"),
    h("p",{},"In Mailchimp: Analytics › Marketing dashboard › Compare message performance › Export. Then import that file here."), right)];
  const b = S.nlBrand && NL_BRANDS[S.nlBrand] ? S.nlBrand : null, list = all.filter(r => !b || r.brand === b);
  const key = METRICS.some(([k]) => k === S.nlKey) ? S.nlKey : "openRate";
  // the latest issue of each newsletter against that newsletter's last six
  const strip = Object.keys(NL_BRANDS).filter(k => !b || k === b).map(brand => {
    const mine = all.filter(r => r.brand === brand); if (!mine.length) return null;
    const last = mine[mine.length - 1], prev = mine.slice(-7, -1);
    const vs = (v, base, lowerBetter) => { if (v == null || base == null) return null; const d = v - base; return h("small",{class:(lowerBetter ? d <= 0 : d >= 0) ? "up" : "down"}, `${d >= 0 ? "+" : ""}${d.toFixed(1)} pts vs usual`); };
    return h("section",{class:"ax-panel nl-last"},
      h("div",{class:"nl-last-h"}, h("i",{style:`background:${NL_BRANDS[brand]}`}), h("b",{}, brand), h("span",{class:"ax-sub"}, `Latest · ${day(last.date)}`)),
      h("p",{class:"nl-subj"}, last.subject),
      h("div",{class:"nl-kpis"},
        h("div",{}, h("span",{class:"ax-sub"},"Open rate"), h("b",{}, pct(last.openRate)), vs(last.openRate, avg(prev.map(r => r.openRate).filter(v => v != null)))),
        h("div",{}, h("span",{class:"ax-sub"},"Click rate"), h("b",{}, pct(last.clickRate)), vs(last.clickRate, avg(prev.map(r => r.clickRate).filter(v => v != null)))),
        h("div",{}, h("span",{class:"ax-sub"},"Delivered"), h("b",{}, num(last.delivered)), h("small",{class:"ax-sub"}, `${num(last.unsubs)} unsubscribed`))));
  });
  const filt = h("nav",{class:"ax-subnav", "aria-label":"Newsletter"}, ...[[null,"Both"], ...Object.keys(NL_BRANDS).map(k => [k, k])].map(([k, l]) =>
    h("button",{type:"button", "aria-current":k === b ? "page" : null, onclick:() => { S.nlBrand = k; renderMain(); }}, l)));
  const latest = all[all.length - 1];
  return [
    h("div",{class:"ax-subrow"}, filt, h("span",{class:"ax-sub"}, `${all.length} issues from Mailchimp · last import ${latest.importedAt ? day(latest.importedAt.slice(0, 10)) : "—"}`), right),
    h("div",{class:"nl-strip"}, ...strip),
    h("section",{class:"ax-panel"},
      h("div",{class:"nl-ch-h"},
        h("div",{class:"ax-tabs", role:"group", "aria-label":"Measure"}, ...METRICS.map(([k, l]) => h("button",{type:"button", "aria-pressed":String(k === key), onclick:() => { S.nlKey = k; renderMain(); }}, l))),
        h("div",{class:"nl-legend"}, ...Object.entries(NL_BRANDS).filter(([k]) => !b || k === b).map(([k, c]) => h("span",{}, h("i",{style:`background:${c}`}), k)))),
      chart(list, key)),
    h("details",{class:"ax-fold"}, h("summary",{}, `All issues (${list.length})`),
      h("div",{class:"tbl-scroll"}, h("table",{class:"tbl"},
        h("thead",{}, h("tr",{}, h("th",{},"Sent"), h("th",{},"Newsletter"), h("th",{},"Subject"), h("th",{class:"num"},"Delivered"), h("th",{class:"num"},"Open rate"), h("th",{class:"num"},"Click rate"), h("th",{class:"num"},"Clicks"), h("th",{class:"num"},"Unsubscribed"))),
        h("tbody",{}, ...list.slice().reverse().map(r => h("tr",{}, h("td",{}, day(r.date)), h("td",{}, h("span",{class:"nl-dot", style:`background:${NL_BRANDS[r.brand]}`}), r.brand), h("td",{}, r.subject),
          h("td",{class:"mono"}, num(r.delivered)), h("td",{class:"mono"}, pct(r.openRate)), h("td",{class:"mono"}, pct(r.clickRate)), h("td",{class:"mono"}, num(r.clicks)), h("td",{class:"mono"}, num(r.unsubs)))))))),
  ];
}
// the Overview card: the latest FIESTA Focus
export function nlCardBody(){
  const ff = nlIssues().filter(r => r.brand === "FIESTA Focus"); if (!ff.length) return null;
  const last = ff[ff.length - 1], prev = ff.slice(-7, -1), base = avg(prev.map(r => r.openRate).filter(v => v != null)), d = base == null ? null : last.openRate - base;
  return [h("div",{class:"ax-chan-v"}, h("b",{}, pct(last.openRate)), d == null ? null : h("span",{class:d >= 0 ? "up" : "down"}, `${d >= 0 ? "+" : ""}${d.toFixed(1)} pts`)),
    h("div",{class:"ax-sub"}, `open rate · FIESTA Focus ${day(last.date)}`),
    h("div",{class:"ax-spark", "aria-hidden":"true"}, ...ff.slice(-8).map(r => h("i",{style:`height:${Math.max(6, (r.openRate || 0) / 70 * 100)}%`}))),
    h("div",{class:"ax-chan-w"}, h("b",{}, pct(last.clickRate)), ` click rate · ${num(last.delivered)} delivered`)];
}
