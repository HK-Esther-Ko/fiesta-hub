// FIESTA Media Hub → Content Funnel Tracker (Google Sheet). Setup: docs/SHEET-SYNC.md
//
// Runs inside the tracker (Extensions → Apps Script) and adds the "Fiesta Hub" menu its Start here tab describes:
//   • Preview the sync  lists what would change on a "Sync preview" tab, without touching anything else
//   • Sync now          copies the hub's posts and numbers into Content Log, and its monthly totals into Instagram Monthly
//   • Sync every 5 minutes / Stop syncing
// The hub is the source; the sheet follows it. To keep Tayo's work safe it never deletes a row, never writes an empty
// value over a filled cell, never replaces text someone typed (title, pillar, owner…), and leaves every formula alone.
// It reads the hub as the Google account that runs it, so run it from an account that owns the Firebase project.

const HUB_PROJECT = "fiesta-hub-68418";
const HUB_DOCS = `https://firestore.googleapis.com/v1/projects/${HUB_PROJECT}/databases/(default)/documents`;
const HUB_TRACKED = ["Instagram", "LinkedIn"];
// Content Log columns (1-based) the sync may write; everything else (scores, winners, ranks, notes) stays the sheet's
const COL = {date:1, channel:2, format:3, title:4, founder:5, pillar:7, link:8, views24:9, views:10, followers:11,
  likes:12, comments:13, shares:14, saves:15, clicks:16, owner:27, hubId:30};
const TEXT_ONLY_IF_EMPTY = ["channel", "format", "title", "founder", "pillar", "owner", "link", "hubId"];
const NUMBERS = ["views24", "views", "followers", "likes", "comments", "shares", "saves", "clicks"];

function onOpen(){
  SpreadsheetApp.getUi().createMenu("Fiesta Hub")
    .addItem("Preview the sync", "previewHubSync")
    .addItem("Sync now", "syncHubToSheet")
    .addSeparator()
    .addItem("Sync every 5 minutes", "startHubSync")
    .addItem("Stop syncing", "stopHubSync")
    .addToUi();
}
function previewHubSync(){ const r = runHubSync(false); SpreadsheetApp.getActive().toast(`${r.summary} Nothing was written; see the Sync preview tab.`, "Fiesta Hub", 10); }
function syncHubToSheet(){ const r = runHubSync(true); SpreadsheetApp.getActive().toast(r.summary, "Fiesta Hub", 8); }
function startHubSync(){
  stopHubSync();
  ScriptApp.newTrigger("syncHubToSheet").timeBased().everyMinutes(5).create();
  SpreadsheetApp.getActive().toast("The sheet now follows the hub every 5 minutes.", "Fiesta Hub", 6);
}
function stopHubSync(){ ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === "syncHubToSheet").forEach(t => ScriptApp.deleteTrigger(t)); }

function runHubSync(apply){
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return {summary:"Another sync is running; try again in a minute."};
  try{
    const ss = SpreadsheetApp.getActive(), tz = ss.getSpreadsheetTimeZone();
    const team = Object.fromEntries(hubList("team").map(t => [t.id, String(t.name || "").split(/\s+/)[0]]));
    const changes = [];
    const added = syncContentLog(ss, tz, team, apply, changes);
    syncMonthly(ss, tz, apply, changes);
    const cells = changes.filter(c => c.kind === "cell").length;
    if (!apply) writePreview(ss, changes);
    return {summary:`${added} new row${added === 1 ? "" : "s"}, ${cells} cell${cells === 1 ? "" : "s"} ${apply ? "updated" : "to update"}.`};
  } finally { lock.releaseLock(); }
}

/* ---------- Content Log ---------- */
function syncContentLog(ss, tz, team, apply, changes){
  const sh = ss.getSheetByName("Content Log");
  const maxRows = sh.getMaxRows(), width = 30;
  const range = sh.getRange(2, 1, maxRows - 1, width), values = range.getValues(), formulas = range.getFormulas();
  const ymd = v => v instanceof Date ? Utilities.formatDate(v, tz, "yyyy-MM-dd") : String(v || "");
  const norm = s => String(s || "").toLowerCase().replace(/\s+/g, " ").trim();
  const used = r => values[r][COL.date - 1] !== "" || values[r][COL.title - 1] !== "";
  const byHub = {}, byLink = {}, byDayTitle = {};
  values.forEach((row, r) => {
    if (!used(r)) return;
    if (row[COL.hubId - 1]) byHub[row[COL.hubId - 1]] = r;
    if (row[COL.link - 1]) byLink[row[COL.link - 1]] = r;
    const key = ymd(row[COL.date - 1]) + "|" + norm(row[COL.title - 1]);
    (byDayTitle[key] = byDayTitle[key] || []).push(r);
  });
  let nextFree = values.findIndex((row, r) => !used(r) && values.slice(r).every((x, i) => !used(r + i)));
  let added = 0;
  const claimed = new Set();
  const today = Utilities.formatDate(new Date(), tz, "yyyy-MM-dd");
  for (const c of hubList("content")){
    const plats = (c.platforms && c.platforms.length ? c.platforms : [c.platform]).filter(p => HUB_TRACKED.includes(p));
    if (!c.publishDate || c.publishDate > today || c.platform === "Newsletter") continue;
    for (const p of plats){
      const m = (c.perf || {})[p] || {}, link = (c.postUrls || {})[p] || (p === plats[0] ? c.postUrl : "") || "";
      const hubId = p === "Instagram" ? c.id : `${c.id}:${p}`;
      const fmt = ((c.formats || {})[p] || c.format || "");
      const want = {date:hubDate(c.publishDate), channel:p, format:fmt === "Photo" ? "Photo post" : fmt, title:c.title, founder:c.founder || "",
        pillar:c.pillar || "", link, owner:team[(c.ownerIds || [])[0]] || "", hubId};
      NUMBERS.forEach(k => { if (typeof m[k] === "number") want[k] = m[k]; });
      // a row already tied to another post (or another channel of the same post) is never taken over
      const free = x => x !== undefined && !claimed.has(x) && (!values[x][COL.hubId - 1] || values[x][COL.hubId - 1] === hubId)
        && (!values[x][COL.channel - 1] || values[x][COL.channel - 1] === p);
      let r = byHub[hubId];
      if (r === undefined && link && free(byLink[link])) r = byLink[link];
      if (r === undefined) r = (byDayTitle[c.publishDate + "|" + norm(c.title)] || []).find(free);
      if (r !== undefined) claimed.add(r);
      const isNew = r === undefined;
      if (isNew){
        if (nextFree < 0 || nextFree >= values.length) break;    // the sheet is full; the rest waits for more rows
        r = nextFree++; added++;
        byHub[hubId] = r; claimed.add(r);
        changes.push({kind:"row", row:r + 2, what:`${c.publishDate} · ${p} · ${c.title}`});
      }
      for (const [k, v] of Object.entries(want)){
        if (v === "" || v === null || v === undefined) continue;
        const col = COL[k] - 1, cur = values[r][col];
        if (formulas[r][col]) continue;                                   // never over a formula
        if (!isNew && TEXT_ONLY_IF_EMPTY.includes(k) && cur !== "") continue;  // keep what someone typed
        const same = k === "date" ? ymd(cur) === c.publishDate : String(cur) === String(v);
        if (same) continue;
        values[r][col] = v;
        if (!isNew) changes.push({kind:"cell", row:r + 2, column:k, from:cur instanceof Date ? ymd(cur) : cur, to:k === "date" ? c.publishDate : v});
        else changes.push({kind:"cell", row:r + 2, column:k, from:"", to:k === "date" ? c.publishDate : v});
      }
    }
  }
  if (!apply || !changes.length) return added;
  // a new channel like LinkedIn joins the Settings dropdown list so the cell isn't flagged
  addToChannelList(ss, ["LinkedIn"]);
  // write back only the sync's own columns, putting each formula back as a formula
  const blocks = [[COL.date, COL.founder], [COL.pillar, COL.clicks], [COL.owner, COL.owner], [COL.hubId, COL.hubId]];
  const last = Math.max(...values.map((row, r) => used(r) || row[COL.hubId - 1] ? r : -1)) + 1;
  if (last <= 0) return added;
  for (const [a, b] of blocks){
    const out = values.slice(0, last).map((row, r) => row.slice(a - 1, b).map((v, i) => formulas[r][a - 1 + i] || v));
    sh.getRange(2, a, last, b - a + 1).setValues(out);
  }
  return added;
}
function addToChannelList(ss, names){
  const st = ss.getSheetByName("Settings"); if (!st) return;
  const data = st.getRange("A1:A" + st.getLastRow()).getValues().map(r => r[0]);
  const head = data.indexOf("Channel"); if (head < 0) return;
  let end = head + 1; while (end < data.length && data[end] !== "") end++;
  const have = data.slice(head + 1, end);
  names.filter(n => !have.includes(n)).forEach((n, i) => st.getRange(end + 1 + i, 1).setValue(n));
}

/* ---------- Instagram Monthly ---------- */
// the hub's monthly account totals (Analytics → Monthly) into the tab's input columns; G and J stay formulas
const MONTH_COLS = {igNewFollowers:2, igShares:3, igSaves:4, igProfileVisits:5, igLinkClicks:6, igViews:8, igInteractions:9};
function syncMonthly(ss, tz, apply, changes){
  const sh = ss.getSheetByName("Instagram Monthly"); if (!sh) return;
  const n = Math.max(sh.getLastRow(), 2), range = sh.getRange(1, 1, n + 24, 10);
  const values = range.getValues(), formulas = range.getFormulas();
  const ym = v => v instanceof Date ? Utilities.formatDate(v, tz, "yyyy-MM") : "";
  let free = values.findIndex((row, r) => r >= 2 && row[0] === "");
  for (const k of hubList("kpis").sort((a, b) => a.id.localeCompare(b.id))){
    if (!/^\d{4}-\d{2}$/.test(k.id)) continue;
    let r = values.findIndex((row, i) => i >= 2 && ym(row[0]) === k.id);
    const isNew = r < 0;
    if (isNew){ if (free < 0) break; r = free++; values[r][0] = hubDate(k.id + "-01"); changes.push({kind:"row", row:r + 1, what:`Instagram Monthly · ${k.id}`}); }
    for (const [key, col] of Object.entries(MONTH_COLS)){
      const v = k[key]; if (typeof v !== "number" || formulas[r][col - 1]) continue;
      if (String(values[r][col - 1]) === String(v)) continue;
      changes.push({kind:"cell", row:r + 1, column:`Instagram Monthly · ${key}`, from:values[r][col - 1], to:v});
      values[r][col - 1] = v;
      if (apply) sh.getRange(r + 1, col).setValue(v);
    }
    if (apply && isNew) sh.getRange(r + 1, 1).setValue(values[r][0]);
  }
}

/* ---------- preview tab ---------- */
function writePreview(ss, changes){
  const sh = ss.getSheetByName("Sync preview") || ss.insertSheet("Sync preview");
  sh.clear();
  const rows = [["What", "Sheet row", "Column", "Now", "Will become"]];
  changes.slice(0, 2000).forEach(c => rows.push(c.kind === "row" ? ["New row", c.row, "", "", c.what] : ["Update", c.row, c.column, String(c.from), String(c.to)]));
  if (changes.length > 2000) rows.push(["…", "", "", "", `${changes.length - 2000} more`]);
  sh.getRange(1, 1, rows.length, 5).setValues(rows);
  sh.getRange(1, 1, 1, 5).setFontWeight("bold");
  sh.setFrozenRows(1);
}

/* ---------- reading the hub (Firestore REST, as the account running the script) ---------- */
function hubDate(s){ const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); }
function hubList(coll){
  const out = []; let token = "";
  do {
    const res = UrlFetchApp.fetch(`${HUB_DOCS}/${coll}?pageSize=300${token ? "&pageToken=" + token : ""}`,
      {muteHttpExceptions:true, headers:{Authorization:"Bearer " + ScriptApp.getOAuthToken()}});
    if (res.getResponseCode() >= 300) throw new Error(`Hub ${res.getResponseCode()}: ${res.getContentText().slice(0, 200)}`);
    const r = JSON.parse(res.getContentText() || "{}");
    for (const d of r.documents || []) out.push({id:d.name.split("/").pop(), ...hubFields(d.fields || {})});
    token = r.nextPageToken || "";
  } while (token);
  return out;
}
function hubValue(v){
  if ("stringValue" in v) return v.stringValue; if ("integerValue" in v) return +v.integerValue; if ("doubleValue" in v) return v.doubleValue;
  if ("booleanValue" in v) return v.booleanValue; if ("mapValue" in v) return hubFields(v.mapValue.fields || {});
  if ("arrayValue" in v) return (v.arrayValue.values || []).map(hubValue); if ("timestampValue" in v) return v.timestampValue; return null;
}
function hubFields(f){ const o = {}; for (const k in f) o[k] = hubValue(f[k]); return o; }
