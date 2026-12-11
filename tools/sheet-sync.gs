// FIESTA Media Hub → Content Funnel Tracker (Google Sheet). Setup: docs/SHEET-SYNC.md
//
// Runs inside the tracker (Extensions → Apps Script) and adds the "Fiesta Hub" menu its Start here tab describes:
//   • Preview the sync  lists what would change on a "Sync preview" tab, without touching anything else
//   • Sync now          copies the hub into Content Log, Newsletter, Instagram Monthly, LinkedIn Posts and LinkedIn Monthly
//   • Sync every 5 minutes / Stop syncing
// The team edits everything on the hub (Analytics → Sheet / Newsletter / Monthly); this sheet is its copy. For a
// column the hub keeps, the hub's value wins. The sync still never deletes a row, never writes a blank over a filled
// cell (so anything only the sheet has stays), and never touches a formula (scores, winners, ranks, rates).
// One thing goes the other way: a Manual winner ticked here (TRUE) on a post the hub hasn't decided on is copied to the
// hub as a winner. Unticking happens on the hub (Analytics → Sheet), which then unticks it here too.
// It reads the hub as the Google account that runs it, so run it from an account that owns the Firebase project.

const HUB_PROJECT = "fiesta-hub-68418";
const HUB_DOCS = `https://firestore.googleapis.com/v1/projects/${HUB_PROJECT}/databases/(default)/documents`;
const HUB_TRACKED = ["Instagram", "LinkedIn"];
// Content Log columns (1-based) the sync writes; the rest (score, median, vs typical, winner, rank) are the sheet's formulas
const COL = {date:1, channel:2, format:3, title:4, founder:5, eventDate:6, pillar:7, link:8, views24:9, views:10, followers:11,
  likes:12, comments:13, shares:14, saves:15, clicks:16, manualWinner:24, repurposeTo:25, repurposeStatus:26, owner:27, notes:28, hubId:30};
const DATES = ["date", "eventDate"];
const NUMBERS = ["views24", "views", "followers", "likes", "comments", "shares", "saves", "clicks"];
// the Manual winner column starts as =FALSE(); ticking it on the hub replaces that with TRUE
const SWITCH_FORMULA = /^=(TRUE|FALSE)\(\)$/i;

function onOpen(){
  SpreadsheetApp.getUi().createMenu("Fiesta Hub")
    .addItem("Preview the sync", "previewHubSync")
    .addItem("Sync now", "syncHubToSheet")
    .addSeparator()
    .addItem("Sync every 5 minutes", "startHubSync")
    .addItem("Stop syncing", "stopHubSync")
    .addToUi();
}
// someone ticked Manual winner here: the next 5-minute sync sends it to the hub
function onEdit(e){
  try{
    const r = e && e.range;
    if (r && r.getSheet().getName() === "Content Log" && r.getColumn() <= COL.manualWinner && r.getLastColumn() >= COL.manualWinner)
      PropertiesService.getScriptProperties().setProperty("SHEET_WINNER_EDITED", "1");
  }catch(err){}
}
function previewHubSync(){ const r = runHubSync(false); SpreadsheetApp.getActive().toast(`${r.summary} Nothing was written; see the Sync preview tab.`, "Fiesta Hub", 10); }
function syncHubToSheet(){ const r = runHubSync(true); SpreadsheetApp.getActive().toast(r.summary, "Fiesta Hub", 8); }
// the 5-minute timer: first asks the hub whether anything changed since the last sync (one cheap query), and only
// then reads everything. Keeps the hub well inside Firestore's free daily reads (50,000).
function autoHubSync(){
  const props = PropertiesService.getScriptProperties(), last = props.getProperty("HUB_LAST_SYNC") || "";
  const started = new Date().toISOString();
  const edited = props.getProperty("SHEET_WINNER_EDITED") === "1";
  const changed = edited || !last || hubChangedSince("content", last) || hubChangedSince("kpis", last) || hubChangedSince("newsletters", last) || hubChangedSince("linkedin", last);
  if (changed){ props.deleteProperty("SHEET_WINNER_EDITED"); runHubSync(true); }
  props.setProperty("HUB_LAST_SYNC", started);
}
function startHubSync(){
  stopHubSync();
  PropertiesService.getScriptProperties().deleteProperty("HUB_LAST_SYNC");
  ScriptApp.newTrigger("autoHubSync").timeBased().everyMinutes(5).create();
  SpreadsheetApp.getActive().toast("The sheet now follows the hub every 5 minutes.", "Fiesta Hub", 6);
}
function stopHubSync(){ ScriptApp.getProjectTriggers().filter(t => ["syncHubToSheet", "autoHubSync"].includes(t.getHandlerFunction())).forEach(t => ScriptApp.deleteTrigger(t)); }

function runHubSync(apply){
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return {summary:"Another sync is running; try again in a minute."};
  try{
    const ss = SpreadsheetApp.getActive(), tz = ss.getSpreadsheetTimeZone();
    const team = Object.fromEntries(hubList("team").map(t => [t.id, String(t.name || "").split(/\s+/)[0]]));
    const content = hubList("content"), changes = [];
    const winners = [];
    const added = syncContentLog(ss, tz, team, content, apply, changes, winners) + syncNewsletter(ss, tz, content, hubList("newsletters"), apply, changes);
    if (apply) winners.forEach(w => hubPatch(`content/${w.id}`, {[`perfWinner.${w.p}`]:true, updatedAt:new Date().toISOString()}));
    syncMonthly(ss, tz, apply, changes);
    const li = syncLinkedIn(ss, tz, hubList("linkedin"), apply, changes);
    const cells = changes.filter(c => c.kind === "cell").length;
    if (!apply) writePreview(ss, changes);
    const back = winners.length ? ` ${winners.length} winner${winners.length === 1 ? "" : "s"} ticked here ${apply ? "sent" : "to send"} to the hub.` : "";
    return {summary:`${added + li} new row${added + li === 1 ? "" : "s"}, ${cells} cell${cells === 1 ? "" : "s"} ${apply ? "updated" : "to update"}.${back}`};
  } finally { lock.releaseLock(); }
}

// shared by the tabs: compare a sheet cell with the hub's value, note the change, and remember which cells to write
function setCell(ctx, r, key, col, v, tz){
  if (v === "" || v === null || v === undefined) return;
  const cur = ctx.values[r][col - 1], f = ctx.formulas[r][col - 1];
  if (f && !(key === "manualWinner" && SWITCH_FORMULA.test(f))) return;            // never over a formula
  const show = x => x instanceof Date ? Utilities.formatDate(x, tz, "yyyy-MM-dd") : x;
  const now = f ? /TRUE/i.test(f) : cur;
  if (String(show(now)) === String(show(v))) return;
  ctx.values[r][col - 1] = v; ctx.dirty.add(r + ":" + (col - 1));
  ctx.changes.push({kind:"cell", row:r + ctx.first, column:`${ctx.tab} · ${key}`, from:show(now), to:show(v)});
}
// write back only the given column blocks, keeping every other cell's formula as a formula
function writeBlocks(sh, ctx, blocks, last){
  for (const [a, b] of blocks){
    const out = ctx.values.slice(0, last).map((row, r) => row.slice(a - 1, b).map((v, i) => {
      const c = a - 1 + i; return ctx.dirty.has(r + ":" + c) ? v : ctx.formulas[r][c] || v; }));
    sh.getRange(ctx.first, a, last, b - a + 1).setValues(out);
  }
}
const sheetYmd = (v, tz) => v instanceof Date ? Utilities.formatDate(v, tz, "yyyy-MM-dd") : String(v || "");

/* ---------- Content Log ---------- */
function syncContentLog(ss, tz, team, content, apply, changes, winners){
  const sh = ss.getSheetByName("Content Log");
  const range = sh.getRange(2, 1, sh.getMaxRows() - 1, 30), values = range.getValues(), formulas = range.getFormulas();
  const ctx = {values, formulas, dirty:new Set(), changes, first:2, tab:"Content Log"};
  const norm = s => String(s || "").toLowerCase().replace(/\s+/g, " ").trim();
  const used = r => values[r][COL.date - 1] !== "" || values[r][COL.title - 1] !== "";
  const byHub = {}, byLink = {}, byDayTitle = {};
  values.forEach((row, r) => {
    if (!used(r)) return;
    if (row[COL.hubId - 1]) byHub[row[COL.hubId - 1]] = r;
    if (row[COL.link - 1]) byLink[row[COL.link - 1]] = r;
    const key = sheetYmd(row[COL.date - 1], tz) + "|" + norm(row[COL.title - 1]);
    (byDayTitle[key] = byDayTitle[key] || []).push(r);
  });
  let nextFree = values.findIndex((row, r) => !used(r) && values.slice(r).every((x, i) => !used(r + i)));
  let added = 0;
  const claimed = new Set(), lists = {Channel:new Set(), Format:new Set(), "Content pillar":new Set()};
  const today = Utilities.formatDate(new Date(), tz, "yyyy-MM-dd");
  for (const c of content){
    const plats = (c.platforms && c.platforms.length ? c.platforms : [c.platform]).filter(p => HUB_TRACKED.includes(p));
    if (!c.publishDate || c.publishDate > today || c.platform === "Newsletter") continue;
    for (const p of plats){
      const m = (c.perf || {})[p] || {}, link = (c.postUrls || {})[p] || (p === plats[0] ? c.postUrl : "") || "";
      const hubId = p === "Instagram" ? c.id : `${c.id}:${p}`;
      const fmt0 = (c.formats || {})[p] || c.format || "", fmt = fmt0 === "Photo" ? "Photo post" : fmt0;
      const want = {date:hubDate(c.publishDate), channel:p, format:fmt, title:c.title, founder:c.founder, eventDate:c.eventDate ? hubDate(c.eventDate) : "",
        pillar:c.pillar, link, manualWinner:!!(c.perfWinner || {})[p], repurposeTo:c.repurposeTo, repurposeStatus:c.repurposeStatus,
        owner:team[(c.ownerIds || [])[0]] || "", notes:c.learned};
      NUMBERS.forEach(k => { if (typeof m[k] === "number") want[k] = m[k]; });
      lists.Channel.add(p); if (fmt) lists.Format.add(fmt); if (c.pillar) lists["Content pillar"].add(c.pillar);
      // a row already tied to another post (or another channel of the same post) is never taken over
      const free = x => x !== undefined && !claimed.has(x) && (!values[x][COL.hubId - 1] || values[x][COL.hubId - 1] === hubId)
        && (!values[x][COL.channel - 1] || values[x][COL.channel - 1] === p);
      let r = byHub[hubId];
      if (r === undefined && link && free(byLink[link])) r = byLink[link];
      if (r === undefined) r = (byDayTitle[c.publishDate + "|" + norm(c.title)] || []).find(free);
      if (r === undefined){
        if (nextFree < 0 || nextFree >= values.length) break;    // the sheet is full; the rest waits for more rows
        r = nextFree++; added++;
        changes.push({kind:"row", row:r + 2, what:`${c.publishDate} · ${p} · ${c.title}`});
      }
      claimed.add(r); byHub[hubId] = r;
      // ticked here, and the hub hasn't decided (never ticked or unticked it there): it becomes a winner on the hub too
      const hubSays = (c.perfWinner || {})[p], mw = formulas[r][COL.manualWinner - 1], sheetTicked = mw ? /^=TRUE\(\)$/i.test(mw) : values[r][COL.manualWinner - 1] === true;
      if (sheetTicked && hubSays === undefined){
        winners.push({id:c.id, p}); want.manualWinner = true;
        changes.push({kind:"winner", row:r + 2, what:`${c.publishDate} · ${p} · ${c.title}: winner → hub`});
      }
      // a new row starts with Manual winner unticked only if the hub ticked it; otherwise the sheet's default stays
      if (!want.manualWinner && !formulas[r][COL.manualWinner - 1] && values[r][COL.manualWinner - 1] === "") delete want.manualWinner;
      // the owner isn't edited on the hub's sheet, so a name typed here stays
      if (values[r][COL.owner - 1] !== "") delete want.owner;
      for (const [k, v] of Object.entries(want)) setCell(ctx, r, k, COL[k], v, tz);
      if (!values[r][COL.hubId - 1]) setCell(ctx, r, "hubId", COL.hubId, hubId, tz);
    }
  }
  if (!apply || !ctx.dirty.size) return added;
  // channels, formats and pillars the hub uses join the Settings dropdown lists so no cell is flagged
  Object.entries(lists).forEach(([head, names]) => addToList(ss, head, [...names]));
  const last = Math.max(...values.map((row, r) => used(r) || row[COL.hubId - 1] ? r : -1)) + 1;
  if (last > 0) writeBlocks(sh, ctx, [[COL.date, COL.clicks], [COL.manualWinner, COL.notes], [COL.hubId, COL.hubId]], last);
  return added;
}
// add names to one of the Settings tab's dropdown lists (a header in row "Dropdown lists", items below it)
function addToList(ss, header, names){
  const st = ss.getSheetByName("Settings"); if (!st || !names.length) return;
  const grid = st.getRange(1, 1, st.getLastRow(), Math.max(st.getLastColumn(), 1)).getValues();
  for (let r = 0; r < grid.length; r++){
    const c = grid[r].indexOf(header); if (c < 0) continue;
    let end = r + 1; while (end < grid.length && grid[end][c] !== "") end++;
    const have = grid.slice(r + 1, end).map(x => x[c]);
    names.filter(n => !have.includes(n)).forEach((n, i) => st.getRange(end + 1 + i, c + 1).setValue(n));
    return;
  }
}

/* ---------- Newsletter ---------- */
// one row per newsletter issue on the hub calendar, with the Mailchimp numbers typed on the hub (Analytics → Newsletter).
// Delivered, bounce, open, click and unsubscribe rates are the sheet's formulas.
const NL_COL = {date:1, subject:2, lead:3, leadLink:4, sponsor:5, recipients:6, hardBounces:7, softBounces:8, opens:11, clicks:13,
  leadClicks:16, topLink:17, unsubscribes:18, spam:20, forwards:21, replies:22, newSubs:23, notes:24};
function syncNewsletter(ss, tz, content, mail, apply, changes){
  const sh = ss.getSheetByName("Newsletter"); if (!sh) return 0;
  const range = sh.getRange(2, 1, sh.getMaxRows() - 1, 24), values = range.getValues(), formulas = range.getFormulas();
  const ctx = {values, formulas, dirty:new Set(), changes, first:2, tab:"Newsletter"};
  const byId = Object.fromEntries(content.map(c => [c.id, c]));
  const soon = Utilities.formatDate(new Date(Date.now() + 14 * 864e5), tz, "yyyy-MM-dd");
  const used = r => values[r][0] !== "";
  let nextFree = values.findIndex((row, r) => !used(r) && values.slice(r).every((x, i) => !used(r + i))), added = 0;
  const days = (a, b) => Math.abs(hubDate(a) - hubDate(b)) / 864e5;
  // one row per issue: Mailchimp's numbers (the hub's newsletters, imported from Mailchimp) joined to the calendar card
  // sent within 3 days of it (lead feature, sponsor, typed numbers); calendar cards Mailchimp doesn't have yet keep their own row
  const cards = content.filter(c => c.platform === "Newsletter" && c.publishDate && c.publishDate <= soon), taken = new Set(), rows = [];
  for (const m of mail.filter(m => m.date).sort((a, b) => a.date.localeCompare(b.date))){
    const c = cards.find(x => !taken.has(x.id) && days(x.publishDate, m.date) <= 3 && (/foundhers/i.test(m.brand || "") === /foundhers/i.test((x.brand || "") + " " + (x.title || ""))));
    if (c) taken.add(c.id);
    rows.push({date:m.date, alt:c && c.publishDate, card:c, mail:m});
  }
  cards.filter(c => !taken.has(c.id)).forEach(c => rows.push({date:c.publishDate, card:c}));
  rows.sort((a, b) => a.date.localeCompare(b.date));
  for (const x of rows){
    let r = values.findIndex((row, i) => used(i) && sheetYmd(row[0], tz) === x.date);
    if (r < 0 && x.alt) r = values.findIndex((row, i) => used(i) && sheetYmd(row[0], tz) === x.alt);
    if (r < 0){
      if (nextFree < 0 || nextFree >= values.length) break;
      r = nextFree++; added++;
      changes.push({kind:"row", row:r + 2, what:`Newsletter · ${x.date} · ${(x.mail && x.mail.subject) || (x.card && x.card.title) || ""}`});
    }
    const c = x.card || {}, nl = c.nl || {}, m = x.mail, lead = byId[((c.features || [])[0] || {}).postId];
    const leadLink = lead ? Object.values(lead.postUrls || {}).find(Boolean) || lead.postUrl || "" : "";
    const want = {...nl, date:hubDate(x.date), subject:nl.subject || c.title, lead:lead ? lead.title : "", leadLink};
    if (m){
      Object.assign(want, {subject:m.subject || want.subject, recipients:m.sends, hardBounces:m.bounces, opens:m.opensNoMpp != null ? m.opensNoMpp : m.opens, clicks:m.clicks,
        unsubscribes:m.unsubs, spam:m.spam});
      if (!nl.notes) want.notes = `${m.brand || "Newsletter"} · from Mailchimp. Bounces = all bounces; opens leave out Apple Mail's automatic ones.`;
    }
    for (const [k, col] of Object.entries(NL_COL)) setCell(ctx, r, k, col, want[k], tz);
  }
  if (!apply || !ctx.dirty.size) return added;
  const last = Math.max(...values.map((row, r) => used(r) ? r : -1)) + 1;
  if (last > 0) writeBlocks(sh, ctx, [[1, 8], [11, 11], [13, 13], [16, 18], [20, 24]], last);
  return added;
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

/* ---------- LinkedIn (the hub's copy of LinkedIn's content export) ---------- */
// two tabs the sync makes itself if they're missing. Rows are matched by post link / month, so sorting the tab or adding
// your own columns to the right (after M / H) is safe; only the hub's columns are written, never over a formula.
const LI_POST_HEAD = ["Posted", "Post", "Posted by", "Link", "Type", "Impressions", "Views", "Clicks", "Click rate", "Likes", "Comments", "Reposts", "Engagement rate"];
const LI_MONTH_HEAD = ["Month", "Impressions", "Clicks", "Reactions", "Comments", "Reposts", "Engagement rate", "Posts"];
function syncLinkedIn(ss, tz, docs, apply, changes){
  if (!docs.length) return 0;
  const posts = docs.filter(d => d.kind === "post").sort((a, b) => a.date.localeCompare(b.date));
  const months = docs.filter(d => d.kind === "month").sort((a, b) => a.month.localeCompare(b.month));
  const postRows = posts.map(p => [hubDate(p.date), p.title || "", p.postedBy || "", p.link || "", p.contentType || "Post", p.impressions, p.views, p.clicks,
    p.ctr == null ? "" : p.ctr, p.likes, p.comments, p.reposts, p.er == null ? "" : p.er]);
  const monthRows = months.map(m => { const t = {imp:0, clicks:0, react:0, comm:0, repost:0};
    Object.values(m.days || {}).forEach(d => { for (const k in t) t[k] += d[k] || 0; });
    return [m.month, t.imp, t.clicks, t.react, t.comm, t.repost, t.imp ? (t.clicks + t.react + t.comm + t.repost) / t.imp : "", posts.filter(p => p.date.slice(0, 7) === m.month).length]; });
  return liTab(ss, tz, "LinkedIn Posts", LI_POST_HEAD, postRows, 3, [8, 12], apply, changes) + liTab(ss, tz, "LinkedIn Monthly", LI_MONTH_HEAD, monthRows, 0, [6], apply, changes);
}
function liTab(ss, tz, name, head, rows, keyCol, pctCols, apply, changes){
  let sh = ss.getSheetByName(name), added = 0;
  if (!sh){
    changes.push({kind:"row", row:1, what:`${name} · new tab`});
    if (!apply) return rows.length;
    sh = ss.insertSheet(name); sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight("bold"); sh.setFrozenRows(1);
    pctCols.forEach(c => sh.getRange(2, c + 1, 2000, 1).setNumberFormat("0.0%"));
    if (name === "LinkedIn Posts"){ sh.getRange(2, 1, 2000, 1).setNumberFormat("yyyy-mm-dd"); sh.setColumnWidth(2, 360); }
  }
  const n = Math.max(sh.getLastRow() - 1, 0), W = head.length;
  const range = n ? sh.getRange(2, 1, n, W) : null, values = range ? range.getValues() : [], formulas = range ? range.getFormulas() : [];
  const key = v => v instanceof Date ? Utilities.formatDate(v, tz, "yyyy-MM-dd") : String(v);
  const show = v => v instanceof Date ? Utilities.formatDate(v, tz, "yyyy-MM-dd") : typeof v === "number" ? +v.toFixed(6) : v;
  let dirty = false;
  for (const row of rows){
    let r = values.findIndex(v => key(v[keyCol]) === key(row[keyCol]));
    if (r < 0){ values.push(row.slice()); formulas.push(row.map(() => "")); added++; dirty = true; changes.push({kind:"row", row:values.length + 1, what:`${name} · ${key(row[0])} · ${String(row[1]).slice(0, 60)}`}); continue; }
    row.forEach((v, c) => {
      if (v === "" || v == null || formulas[r][c]) return;
      if (String(show(values[r][c])) === String(show(v))) return;
      changes.push({kind:"cell", row:r + 2, column:`${name} · ${head[c]}`, from:show(values[r][c]), to:show(v)});
      values[r][c] = v; dirty = true;
    });
  }
  if (apply && dirty && values.length) sh.getRange(2, 1, values.length, W).setValues(values.map((v, r) => v.map((x, c) => formulas[r][c] || (x == null ? "" : x))));
  return added;
}

/* ---------- preview tab ---------- */
function writePreview(ss, changes){
  const sh = ss.getSheetByName("Sync preview") || ss.insertSheet("Sync preview");
  sh.clear();
  const rows = [["What", "Sheet row", "Column", "Now", "Will become"]];
  changes.slice(0, 2000).forEach(c => rows.push(c.kind === "row" ? ["New row", c.row, "", "", c.what] : c.kind === "winner" ? ["Winner to hub", c.row, "Manual winner", "", c.what] : ["Update", c.row, c.column, String(c.from), String(c.to)]));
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
// true when at least one document in the collection has updatedAt after the given time (reads at most one document)
// change only the given fields of one hub document (dotted paths), never the rest of it
function hubPatch(path, fields){
  const nested = {};
  for (const k in fields){ const parts = k.split("."); let o = nested; parts.slice(0, -1).forEach(x => { o = o[x] = o[x] || {}; }); o[parts[parts.length - 1]] = fields[k]; }
  const toV = v => typeof v === "boolean" ? {booleanValue:v} : typeof v === "number" ? {doubleValue:v} : v && typeof v === "object" ? {mapValue:{fields:Object.fromEntries(Object.entries(v).map(([a, b]) => [a, toV(b)]))}} : {stringValue:String(v)};
  const mask = Object.keys(fields).map(k => "updateMask.fieldPaths=" + encodeURIComponent(k)).join("&");
  const res = UrlFetchApp.fetch(`${HUB_DOCS}/${path}?${mask}&currentDocument.exists=true`, {method:"patch", contentType:"application/json", muteHttpExceptions:true,
    headers:{Authorization:"Bearer " + ScriptApp.getOAuthToken()}, payload:JSON.stringify({fields:Object.fromEntries(Object.entries(nested).map(([a, b]) => [a, toV(b)]))})});
  if (res.getResponseCode() >= 300) Logger.log(`Couldn't update the hub (${path}): ${res.getContentText().slice(0, 200)}`);
}
function hubChangedSince(coll, iso){
  const res = UrlFetchApp.fetch(`${HUB_DOCS}:runQuery`, {method:"post", contentType:"application/json", muteHttpExceptions:true,
    headers:{Authorization:"Bearer " + ScriptApp.getOAuthToken()},
    payload:JSON.stringify({structuredQuery:{from:[{collectionId:coll}], where:{fieldFilter:{field:{fieldPath:"updatedAt"}, op:"GREATER_THAN", value:{stringValue:iso}}}, limit:1}})});
  if (res.getResponseCode() >= 300) return true;   // can't tell: do the full sync
  return JSON.parse(res.getContentText() || "[]").some(r => r.document);
}
function hubValue(v){
  if ("stringValue" in v) return v.stringValue; if ("integerValue" in v) return +v.integerValue; if ("doubleValue" in v) return v.doubleValue;
  if ("booleanValue" in v) return v.booleanValue; if ("mapValue" in v) return hubFields(v.mapValue.fields || {});
  if ("arrayValue" in v) return (v.arrayValue.values || []).map(hubValue); if ("timestampValue" in v) return v.timestampValue; return null;
}
function hubFields(f){ const o = {}; for (const k in f) o[k] = hubValue(f[k]); return o; }
