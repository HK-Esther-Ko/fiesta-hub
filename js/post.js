// One post card, used from every view: the preview and the next thing to do first, then one tab per channel
// (date, time, caption, state, link), the shared files, and "Edit details" for title / brand / channels.
// Also: New post and Plan next week, which make Planned cards from a title, channels and a date.
import { S, db, h, icon, isAdmin, realAdmin, renderMain, ymd, parse, today, addDays, fmt, fmtShort, safeUrl, BRANDS, PLATFORMS,
  normItem, ownersFor, nameOf, firstName, brandChip, toast, dbErr, openDrawer, closeDrawer, deleteButton, field, input, select, textarea,
  TZ, chOf, chLabel, rollupStatus, driveId, thumbOf } from "./core.js";
import { threadList, composer, updateThreads } from "./chat.js";
import { prepSection } from "./requests.js";
import { perfSection, postPreview } from "./funnel.js";

const CAP_MAX = {Instagram:2200, LinkedIn:3000};
const TZS = [["America/Chicago","Central (Chicago)"],["America/New_York","Eastern (New York)"],["America/Denver","Mountain (Denver)"],["America/Los_Angeles","Pacific (Los Angeles)"],["Asia/Seoul","Korea (Seoul)"]];
const tzName = z => (TZS.find(([k]) => k === z) || [z, z])[1];
// how many files each Instagram format takes (Meta's limits for publishing through the API)
const NEED = {Photo:[1, 1, "image"], Carousel:[2, 10, null], Reel:[1, 1, "video"], Story:[1, 1, null]};

// wall-clock time in a time zone → the moment (UTC ISO)
export function zonedIso(date, time, tz){
  const [y, m, d] = date.split("-").map(Number), [hh, mm] = (time || "00:00").split(":").map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {timeZone:tz, hourCycle:"h23", year:"numeric", month:"2-digit", day:"2-digit", hour:"2-digit", minute:"2-digit"})
    .formatToParts(new Date(guess)).map(p => [p.type, p.value]));
  const asIf = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour % 24, +parts.minute);
  return new Date(guess - (asIf - guess)).toISOString();
}
export const timeText = t => { if (!t) return ""; const [hh, mm] = t.split(":").map(Number); return `${(hh % 12) || 12}:${String(mm).padStart(2, "0")} ${hh < 12 ? "AM" : "PM"}`; };
const tzShort = z => z === TZ ? "CT" : tzName(z).split(" ")[0];

// a small state pill for one channel: icon, state, and the time when there is one
export function chPill(c, p, withTime){
  const x = chOf(c, p);
  return h("span",{class:`cs cs-${x.state}`, title:`${p}: ${chLabel(p, x.state)}`}, icon(PLATFORMS[p].icon, 12), chLabel(p, x.state),
    withTime && x.time && x.state !== "published" ? h("small",{}, timeText(x.time)) : null);
}
// the post's picture: the reel cover or the first file; a channel icon when there are no files yet
export function thumb(c, cls){
  const m = (c.cover && {id:driveId(c.cover), url:c.cover}) || (c.media || [])[0], src = thumbOf(m);
  const ph = () => h("span",{class:"th-ph"}, icon(PLATFORMS[c.platforms[0]].icon, 16));
  if (!src) return cls === "md" ? h("span",{class:"th md none"}, icon(PLATFORMS[c.platforms[0]].icon, 14), "No files yet") : h("span",{class:"th " + (cls || "")}, ph());
  const img = h("img",{src, alt:"", loading:"lazy", referrerpolicy:"no-referrer"});
  img.onerror = () => img.replaceWith(ph());
  return h("span",{class:"th " + (cls || "")}, img, m.kind === "video" && !c.cover ? h("span",{class:"th-vid"},"▶") : null);
}
const canWork = c => isAdmin() || ownersFor(c).includes(S.meId);
const copy = async (text, what) => { try{ await navigator.clipboard.writeText(text || ""); toast(`${what} copied.`); }catch(e){ toast("Couldn't copy. Select the text and copy it."); } };

/* ---------- saving ---------- */
// every save keeps the older fields in step (publishDate = the earliest channel date, status, postUrl), so Home,
// Analytics and the Sheet keep working unchanged
async function saveCard(id, patch){
  const raw = S.content.find(x => x.id === id);
  const merged = normItem({...raw, ...patch, ch:mergeCh(raw.ch, patch.ch), postUrls:{...raw.postUrls, ...patch.postUrls}});
  const dates = merged.platforms.map(p => chOf(merged, p).date).filter(Boolean).sort();
  const status = rollupStatus(merged), now = new Date().toISOString();
  const extra = {status, updatedAt:now};
  if (dates[0] && dates[0] !== raw.publishDate) extra.publishDate = dates[0];
  if (status === "published" && !raw.publishedAt) extra.publishedAt = now;
  if (patch.postUrls) extra.postUrl = merged.postUrls[merged.platform] || "";
  await db.collection("content").doc(id).update({...patch, ...extra});
}
const mergeCh = (a, b) => { const o = {...(a || {})}; for (const p in b || {}) o[p] = {...(o[p] || {}), ...b[p]}; return o; };

/* ---------- the card ---------- */
export function openItem(id, day){
  if (!id){ openNewPost(day); return; }
  const raw = S.content.find(x => x.id === id);
  if (!raw) return;
  const c = normItem(raw), work = canWork(c);
  if (!c.platforms.includes(S.cardTab)) S.cardTab = c.platforms.find(p => chOf(c, p).state !== "published") || c.platforms[0];
  const reopen = () => openItem(id);
  if (S.cardEdit && !S.cardEdit.startsWith(id + "|")) S.cardEdit = "";
  const published = c.platforms.filter(p => chOf(c, p).state === "published");
  const side = postPreview(c, false) || mediaPreview(c, work, reopen);
  openDrawer(c.title, [
    side,
    h("div",{class:"pc-head"}, brandChip(c.brand), ...c.platforms.map(p => chPill(c, p, true)),
      published.length ? h("div",{class:"row tight live-btns"}, ...published.map(p => chOf(c, p).link ? h("a",{class:"btn sm primary", href:chOf(c, p).link, target:"_blank", rel:"noopener"}, icon(PLATFORMS[p].icon, 14), `View on ${p} ↗`) : null)) : null),
    nextStep(c, work, reopen),
    channelTabs(c, work, reopen),
    filesSection(c, work, reopen),
    h("div",{class:"d-actions"}, h("span",{class:"small muted"}, `Owner: ${ownersFor(c).map(nameOf).join(", ")}`),
      isAdmin() ? h("button",{class:"btn", type:"button", onclick:() => openEdit(id)},"Edit details") : null),
    c.notes && c.platforms.length > 1 ? h("details",{class:"card fold"}, h("summary",{},"Brief"), h("p",{class:"pad-x", style:"white-space:pre-wrap"}, c.notes)) : null,
    published.length ? perfSection(c) : null, prepSection(c),
    h("section",{class:"d-thread"}, h("div",{class:"d-sec"}, h("h3",{},"Discussion")), threadList(c.id), composer(c.id))
  ]);
  updateThreads();
}

// left side before it's up: the files that will be posted (cover first for a reel), or a prompt to add them
function mediaPreview(c, work, reopen){
  const media = c.media || [];
  if (!media.length && !c.cover) return h("section",{class:"pp mp empty"},
    h("div",{class:"mp-empty"}, icon("drive", 28), h("b",{},"No files yet"),
      h("p",{class:"small muted"},"Planned posts don't need files. Add them from Drive when they're ready."),
      work ? h("button",{class:"btn sm", type:"button", onclick:() => document.getElementById("pc-files")?.scrollIntoView({behavior:"smooth"})},"Add files") : null));
  let at = 0;
  const big = h("div",{class:"mp-big"}), strip = h("div",{class:"mp-strip"});
  const list = [...(c.cover ? [{id:driveId(c.cover), url:c.cover, name:"Cover", kind:"image", cover:true}] : []), ...media];
  const show = i => { at = i; const m = list[i], src = thumbOf(m);
    const img = src ? h("img",{src, alt:m.name || "", referrerpolicy:"no-referrer"}) : null;
    if (img) img.onerror = () => img.replaceWith(h("div",{class:"mp-file"}, icon("drive", 22), m.name || "Drive file"));
    big.replaceChildren(...[img || h("div",{class:"mp-file"}, icon("drive", 22), m.name || "File"),
      m.kind === "video" ? h("span",{class:"mp-tag"},"▶ Video") : null, m.cover ? h("span",{class:"mp-tag"},"Reel cover") : null,
      list.length > 1 ? h("span",{class:"mp-count"}, `${i + 1} / ${list.length}`) : null].filter(Boolean));
    strip.querySelectorAll("button").forEach((b, j) => b.setAttribute("aria-pressed", String(j === i))); };
  strip.replaceChildren(...list.map((m, i) => h("button",{type:"button", "aria-label":`File ${i + 1}`, onclick:() => show(i)}, thumb({...c, cover:"", media:[m], platforms:c.platforms}, "sm"))));
  const nav = d => () => show((at + d + list.length) % list.length);
  show(0);
  return h("section",{class:"pp mp"}, h("div",{class:"mp-stage"}, big,
    list.length > 1 ? [h("button",{class:"mp-nav l", type:"button", "aria-label":"Previous", onclick:nav(-1)},"‹"), h("button",{class:"mp-nav r", type:"button", "aria-label":"Next", onclick:nav(1)},"›")] : null),
    list.length > 1 ? strip : null, h("p",{class:"small muted mp-note"},"Preview of the files in Drive · not posted yet"));
}

// the one thing to do now, worked out from the first channel that isn't up yet
function nextStep(c, work, reopen){
  const p = c.platforms.find(x => chOf(c, x).state !== "published");
  if (!p) return h("div",{class:"next ok"}, h("b",{},"It's up."), h("span",{}, " Numbers come in on the Analytics page."));
  const x = chOf(c, p), when = x.date ? `${fmt(x.date)}${x.time ? " · " + timeText(x.time) + " " + tzShort(x.tz) : ""}` : "no date yet";
  const box = (title, sub, ...btns) => h("div",{class:"next"}, h("div",{}, h("div",{class:"next-k"}, "Next step · " + p), h("b",{}, title), sub ? h("div",{class:"small muted"}, sub) : null),
    work ? h("div",{class:"row tight"}, ...btns) : null);
  const go = (label, tab, el) => h("button",{class:"btn sm primary", type:"button", onclick:() => { S.cardTab = tab; reopen(); setTimeout(() => document.getElementById(el)?.focus(), 50); }}, label);
  if (p === "Instagram"){
    if (x.state === "scheduled") return box(`Scheduled for ${when}`, "The hub posts it then, even with everyone's browser closed. Change or cancel it on the Instagram tab.");
    if (x.state === "finish") return box(`Finish in the Instagram app · ${when}`, "Add the music in the app, then post. The link comes in by itself within an hour.",
      h("button",{class:"btn sm primary", type:"button", onclick:() => phoneKit(c)},"Open phone kit"));
    const r = readiness(c);
    if (!r.files) return box("Add the files from Drive", `Planned for ${when}. ${r.filesWhy}`, h("button",{class:"btn sm primary", type:"button", onclick:() => document.getElementById("pc-files")?.scrollIntoView({behavior:"smooth"})},"Add files"));
    if (!x.caption) return box("Write the caption", `Planned for ${when}.`, go("Write caption", "Instagram", "pc-cap-Instagram"));
    if (!x.time) return box("Pick a time, then schedule", `Planned for ${when}.`, go("Pick a time", "Instagram", "pc-time-Instagram"));
    return box("Ready to schedule", `Planned for ${when}. Nothing goes out until you press Schedule.`, go("Review and schedule", "Instagram", "pc-sched"));
  }
  if (p === "LinkedIn") return box(`Post on LinkedIn · ${when}`, "Schedule it on LinkedIn with the same files and the caption below, then paste the post's link here.",
    h("button",{class:"btn sm", type:"button", onclick:() => copy(x.caption, "Caption")},"Copy caption"), go("Paste the link", "LinkedIn", "pc-link-LinkedIn"));
  return box(`Send from Mailchimp · ${when}`, "Once it's sent, paste the campaign's archive link so the card shows Sent.", go("Paste the link", "Newsletter", "pc-link-Newsletter"));
}

// can Instagram take these files as they are?
function readiness(c){
  const fm = c.formats.Instagram || "Carousel", media = c.media || [], [lo, hi, kind] = NEED[fm] || [1, 10, null];
  const okKind = !kind || media.every(m => (m.kind || "image") === kind);
  const files = media.length >= lo && media.length <= hi && okKind;
  const filesWhy = fm === "Carousel" ? "A carousel takes 2 to 10 photos or videos." : fm === "Reel" ? "A reel takes one video." : `A ${fm.toLowerCase()} takes one ${kind || "file"}.`;
  return {files, filesWhy};
}

function channelTabs(c, work, reopen){
  const tabs = h("div",{class:"seg pc-tabs", role:"tablist"}, ...c.platforms.map(p => h("button",{type:"button", role:"tab", "aria-selected":String(S.cardTab === p),
    onclick:() => { S.cardTab = p; reopen(); }}, icon(PLATFORMS[p].icon, 14), p, h("i",{class:"cs-dot cs-" + chOf(c, p).state}))));
  return h("section",{class:"pc-ch"}, c.platforms.length > 1 ? tabs : null, channelPanel(c, S.cardTab, work, reopen));
}

function channelPanel(c, p, work, reopen){
  const x = chOf(c, p), id = c.id, ro = !work;
  // once it's up, a short summary; the form is one click away (to fix the link or the date)
  if (x.state === "published" && S.cardEdit !== `${id}|${p}`) return h("div",{class:"pc-panel"}, h("dl",{class:"facts"},
    h("div",{}, h("dt",{}, p === "Newsletter" ? "Sent" : "Went up"), h("dd",{}, x.date ? fmt(x.date) : "—")),
    h("div",{}, h("dt",{},"Link"), h("dd",{}, x.link ? h("a",{href:x.link, target:"_blank", rel:"noopener"}, `Open on ${p} ↗`) : "—")),
    x.caption ? h("div",{class:"wide"}, h("dt",{},"Caption"), h("dd",{style:"white-space:pre-wrap"}, x.caption)) : null),
    work ? h("div",{class:"row", style:"justify-content:flex-end"}, h("button",{class:"btn sm", type:"button", onclick:() => { S.cardEdit = `${id}|${p}`; reopen(); }},"Edit")) : null);
  if (ro) return h("dl",{class:"facts"},
    h("div",{}, h("dt",{},"When"), h("dd",{}, x.date ? `${fmt(x.date)}${x.time ? " · " + timeText(x.time) : ""}` : "No date")),
    h("div",{}, h("dt",{},"State"), h("dd",{}, chLabel(p, x.state))),
    h("div",{class:"wide"}, h("dt",{}, p === "Newsletter" ? "Notes" : "Caption"), h("dd",{style:"white-space:pre-wrap"}, x.caption || "—")));
  const locked = x.state === "scheduled";
  const date = input(`pc-date-${p}`, x.date, {type:"date"}), time = input(`pc-time-${p}`, x.time, {type:"time", step:"300"});
  const tz = select(`pc-tz-${p}`, TZS.some(([k]) => k === x.tz) ? TZS : [[x.tz, x.tz], ...TZS], x.tz);
  const cap = textarea(`pc-cap-${p}`, x.caption, p === "Newsletter" ? 3 : 6, p === "Newsletter" ? "Subject line and what's in it" : "The caption as it will appear. @mentions here don't tag anyone in the post.");
  const count = h("span",{class:"cap-n"});
  const paintCount = () => { const n = cap.value.length, max = CAP_MAX[p]; count.textContent = max ? `${n.toLocaleString("en-US")} / ${max.toLocaleString("en-US")}` : ""; count.classList.toggle("bad", !!max && n > max); };
  cap.addEventListener("input", paintCount); paintCount();
  const link = input(`pc-link-${p}`, x.link || "", {type:"url", placeholder:p === "Newsletter" ? "Mailchimp archive link once it's sent" : `Link to the ${p} post once it's up`});
  const ig = p === "Instagram";
  const fmSel = p !== "Newsletter" ? select(`pc-fm-${p}`, PLATFORMS[p].formats, c.formats[p]) : null;
  const tags = ig ? input("pc-tags", (x.tags || []).join(", "), {placeholder:"e.g. fiesta.community, maidin.founder"}) : null;
  const loc = ig ? input("pc-loc", x.location || "", {placeholder:"e.g. Angelo State University"}) : null;
  const finish = ig ? h("input",{type:"checkbox", id:"pc-finish"}) : null;
  if (finish) finish.checked = !!x.finishInApp;
  if (locked) [date, time, tz, cap, fmSel, tags, loc, finish].forEach(el => el && (el.disabled = true));
  const msg = h("div",{class:"cmp-status"});
  const gather = () => {
    const patch = {ch:{[p]:{date:date.value, time:time.value, tz:tz.value, caption:cap.value}}, postUrls:{[p]:link.value.trim()}};
    if (fmSel) patch.formats = {...c.formats, [p]:fmSel.value};
    if (ig) Object.assign(patch.ch.Instagram, {tags:tags.value.split(/[,\s]+/).map(t => t.replace(/^@/, "")).filter(Boolean), location:loc.value.trim(), finishInApp:finish.checked});
    if (link.value.trim()) patch.ch[p].state = "published";
    return patch;
  };
  const doSave = async (note) => {
    if (link.value.trim() && !safeUrl(link.value.trim())){ msg.textContent = "Paste the full link (https://…)."; return false; }
    try{ await saveCard(id, gather()); toast(note || "Saved."); reopen(); return true; }catch(e){ msg.textContent = dbErr(e); return false; }
  };
  const sameAs = p === "LinkedIn" && c.platforms.includes("Instagram") ? h("button",{class:"link", type:"button", onclick:() => { cap.value = chOf(c, "Instagram").caption; paintCount(); }},"Use the Instagram caption") : null;
  return h("div",{class:"pc-panel"},
    h("div",{class:"fields"},
      field(p === "Newsletter" ? "Send date" : "Date", date), field(p === "Newsletter" ? "Send time (optional)" : "Time", time),
      field("Time zone", tz), fmSel ? field("Format", fmSel) : null,
      h("div",{class:"field full"}, h("div",{class:"spread"}, h("label",{for:cap.id}, p === "Newsletter" ? "Notes" : "Caption"), h("span",{class:"row tight"}, sameAs,
        cap.value ? h("button",{class:"link", type:"button", onclick:() => copy(cap.value, "Caption")},"Copy") : null, count)), cap),
      ig ? h("div",{class:"field"}, h("label",{for:"pc-tags"},"People to tag in the post"), tags, h("span",{class:"hint"},"Usernames, no @. These tag the photos themselves, separate from @mentions in the caption.")) : null,
      ig ? h("div",{class:"field"}, h("label",{for:"pc-loc"},"Location"), loc, h("span",{class:"hint"},"Shown as a reminder. Whether the scheduler can attach it is checked with Meta before auto-posting is on.")) : null,
      ig ? h("label",{class:"check-row ch-finish"}, finish, h("span",{}, h("b",{},"Finish in Instagram"), " · I'll add music and post it from the app. The hub won't post it.")) : null,
      field("Link once it's up", link, true)),
    msg,
    h("div",{class:"d-actions"},
      ig && x.state === "finish" ? h("button",{class:"btn", type:"button", onclick:() => phoneKit(c)},"Phone kit") : h("span",{}),
      h("div",{class:"row tight"},
        locked ? null : h("button",{class:"btn", type:"button", onclick:() => doSave()},"Save"),
        ig ? scheduleButtons(c, x, gather, msg, reopen) : null)));
}

// Schedule / Change / Cancel. Scheduling is only offered when the hub's publisher is switched on (config/publish).
function scheduleButtons(c, x, gather, msg, reopen){
  const on = !!S.publishCfg?.instagram;
  if (x.state === "scheduled") return [
    h("button",{class:"btn", type:"button", onclick:async () => { try{ await saveCard(c.id, {ch:{Instagram:{state:"planned", scheduledAt:null}}}); toast("Schedule cancelled. It's back to Planned."); reopen(); }catch(e){ msg.textContent = dbErr(e); } }},"Cancel schedule"),
    h("button",{class:"btn primary", type:"button", onclick:async () => { try{ await saveCard(c.id, {ch:{Instagram:{state:"planned", scheduledAt:null}}}); toast("Unlocked. Change it, then schedule again."); reopen(); }catch(e){ msg.textContent = dbErr(e); } }},"Change")];
  if (x.state === "finish" || x.state === "published") return null;
  return h("button",{class:"btn primary", id:"pc-sched", type:"button", title:on ? "" : "Auto-posting isn't switched on yet", onclick:async () => {
    const patch = gather(), y = patch.ch.Instagram;
    if (patch.postUrls.Instagram){ msg.textContent = "This one already has a link, so it's up."; return; }
    if (y.finishInApp){ msg.textContent = "It's marked Finish in Instagram, so the hub won't post it."; return; }
    const r = readiness({...c, formats:patch.formats || c.formats});
    const problems = [!r.files && `Files: ${r.filesWhy}`, !y.date && "Pick a date.", !y.time && "Pick a time.",
      y.date && y.time && Date.parse(zonedIso(y.date, y.time, y.tz)) < Date.now() + 10 * 60000 && "Pick a time at least 10 minutes from now.",
      (y.caption || "").length > 2200 && "The caption is over 2,200 characters."].filter(Boolean);
    if (problems.length){ msg.replaceChildren(h("b",{},"Not ready yet: "), problems.join(" ")); return; }
    if (!on){ msg.textContent = "Auto-posting isn't switched on yet, so nothing was scheduled. Everything else is saved and it stays Planned."; await saveCard(c.id, patch).catch(() => {}); return; }
    y.state = "scheduled"; y.scheduledAt = zonedIso(y.date, y.time, y.tz); y.scheduledBy = S.meId || ""; y.attempt = Math.random().toString(36).slice(2, 10);
    try{ await saveCard(c.id, patch); toast(`Scheduled for ${fmt(y.date)} · ${timeText(y.time)} ${tzShort(y.tz)}.`); reopen(); }catch(e){ msg.textContent = dbErr(e); }
  }}, "Schedule");
}

// shared files: Drive file links (one per line), a reel cover, and the Drive folder
function filesSection(c, work, reopen){
  const media = (c.media || []).slice();
  if (!media.length && !c.cover && c.platforms.every(p => chOf(c, p).state === "published")) return null;
  const list = h("div",{class:"fl"});
  const paint = () => list.replaceChildren(...(media.length ? media.map((m, i) => h("div",{class:"fl-row"}, thumb({...c, cover:"", media:[m]}, "sm"),
    h("div",{class:"fl-name"}, h("a",{href:m.url, target:"_blank", rel:"noopener"}, m.name || "Drive file"), h("span",{class:"small muted"}, m.kind === "video" ? "Video" : "Photo")),
    work ? h("div",{class:"row tight"},
      h("button",{class:"icon-btn ghost", type:"button", "aria-label":"Move up", disabled:i === 0, onclick:() => { [media[i - 1], media[i]] = [media[i], media[i - 1]]; paint(); dirty(); }},"↑"),
      h("button",{class:"icon-btn ghost", type:"button", "aria-label":"Switch photo or video", title:"Photo / video", onclick:() => { m.kind = m.kind === "video" ? "image" : "video"; paint(); dirty(); }},"⇄"),
      h("button",{class:"icon-btn ghost", type:"button", "aria-label":"Remove", onclick:() => { media.splice(i, 1); paint(); dirty(); }},"×")) : null))
    : [h("div",{class:"small muted"},"No files yet.")]));
  paint();
  if (!work) return h("section",{class:"pc-files", id:"pc-files"}, h("div",{class:"d-sec"}, h("h3",{},"Files")), list,
    safeUrl(c.driveUrl) ? h("a",{class:"btn sm", href:c.driveUrl, target:"_blank", rel:"noopener"},"Drive folder ↗") : null);
  const add = textarea("pc-add", "", 2, "Paste Drive file links, one per line (in Drive: Share → Copy link)");
  const cover = input("pc-cover", c.cover || "", {type:"url", placeholder:"Drive link to the reel's cover image (optional)"});
  const folder = input("pc-folder", c.driveUrl || c.finalUrl || "", {type:"url", placeholder:"Drive folder with the drafts and finished files"});
  const saveBtn = h("button",{class:"btn sm", type:"button", disabled:true, onclick:async () => {
    for (const line of add.value.split(/\s+/).filter(Boolean)){
      if (!safeUrl(line)){ toast("Paste full links (https://…)."); return; }
      const fid = driveId(line), video = /\.(mp4|mov|m4v)(\?|$)/i.test(line) || (c.formats.Instagram === "Reel" && !media.length);
      media.push({id:fid, url:line, name:fid ? `Drive file ${media.length + 1}` : line.split("/").pop().split("?")[0], kind:video ? "video" : "image"});
    }
    if (cover.value.trim() && !safeUrl(cover.value.trim())){ toast("The cover needs a full link."); return; }
    try{ await saveCard(c.id, {media, cover:cover.value.trim(), driveUrl:folder.value.trim()}); toast("Files saved."); reopen(); }catch(e){ toast(dbErr(e)); }
  }},"Save files");
  const dirty = () => { saveBtn.disabled = false; };
  [add, cover, folder].forEach(el => el.addEventListener("input", dirty));
  return h("section",{class:"pc-files", id:"pc-files"},
    h("div",{class:"d-sec spread"}, h("h3",{},"Files"), h("span",{class:"small muted"},"Shared by every channel of this post")),
    list, h("div",{class:"fields"}, field("Add files", add, true),
      c.formats.Instagram === "Reel" ? field("Reel cover", cover, true) : null, field("Drive folder", folder, true)),
    h("div",{class:"row", style:"justify-content:flex-end"}, saveBtn));
}

// what someone needs on their phone to finish a reel in the Instagram app
function phoneKit(c){
  const x = chOf(c, "Instagram"), vid = (c.media || []).find(m => m.kind === "video") || (c.media || [])[0];
  const line = (k, v, btn) => h("div",{class:"kit-row"}, h("div",{}, h("div",{class:"lbl"}, k), h("div",{class:"kit-v"}, v || "—")), btn || null);
  openDrawer("Phone kit · " + c.title, [
    h("p",{class:"muted", style:"margin:0"},"Open this page on your phone (same hub link), save the video, then post from Instagram with the music you pick."),
    line("Video", vid ? vid.name || "Drive file" : "No file yet", vid ? h("a",{class:"btn primary", href:vid.url, target:"_blank", rel:"noopener"},"Open video ↗") : null),
    c.cover ? line("Cover", "Reel cover", h("a",{class:"btn", href:c.cover, target:"_blank", rel:"noopener"},"Open cover ↗")) : null,
    line("Caption", h("span",{style:"white-space:pre-wrap"}, x.caption), x.caption ? h("button",{class:"btn primary", type:"button", onclick:() => copy(x.caption, "Caption")},"Copy caption") : null),
    line("Tag these people", (x.tags || []).map(t => "@" + t).join("  "), (x.tags || []).length ? h("button",{class:"btn", type:"button", onclick:() => copy((x.tags || []).join(" "), "Usernames")},"Copy") : null),
    line("Location", x.location, x.location ? h("button",{class:"btn", type:"button", onclick:() => copy(x.location, "Location")},"Copy") : null),
    line("When", x.date ? `${fmt(x.date)}${x.time ? " · " + timeText(x.time) : ""}` : ""),
    h("p",{class:"small muted"},"Once it's up, the hub finds it within the hour and marks this card Published. If it doesn't, paste the link on the Instagram tab."),
    h("div",{class:"d-actions"}, h("span",{}), h("button",{class:"btn", type:"button", onclick:() => openItem(c.id)},"Back to the card"))
  ]);
}

/* ---------- title, brand and channels ---------- */
function channelPicker(start, onchange){
  let picked = start.slice();
  const el = h("div",{class:"plat-pick", role:"group", "aria-label":"Channels"});
  const paint = () => el.replaceChildren(...Object.entries(PLATFORMS).map(([k, P]) => h("button",{type:"button", class:"fchip", "aria-pressed":String(picked.includes(k)),
    onclick:() => {
      if (picked.includes(k)){ if (picked.length > 1) picked = picked.filter(x => x !== k); }
      else picked = P.alone ? [k] : [...picked.filter(x => !PLATFORMS[x].alone), k];
      paint(); onchange && onchange(picked);
    }}, icon(P.icon, 14), P.label)));
  paint();
  return {el, get value(){ return picked; }};
}
function openEdit(id){
  const raw = S.content.find(x => x.id === id), c = normItem(raw);
  const title = input("ed-title", c.title), brand = select("ed-brand", Object.keys(BRANDS), c.brand);
  const plats = channelPicker(c.platforms), notes = textarea("ed-notes", c.notes, 4, "What the post is about: who's featured, key points");
  const msg = h("div",{class:"cmp-status"});
  openDrawer("Edit details", [
    h("div",{class:"fields"}, field("Title", title, true), field("Brand", brand),
      h("div",{class:"field full"}, h("span",{class:"lbl"},"Channels"), plats.el, h("span",{class:"hint"},"Instagram and LinkedIn can share one card. A newsletter goes on its own card.")),
      field("Brief", notes, true)),
    h("div",{class:"d-actions"}, deleteButton(() => db.collection("content").doc(id).delete()),
      h("div",{class:"row tight"}, h("button",{class:"btn", type:"button", onclick:() => openItem(id)},"Back"),
        h("button",{class:"btn primary", type:"button", onclick:async () => {
          const t = title.value.trim(); if (!t){ msg.textContent = "Give it a title."; return; }
          const list = plats.value, formats = Object.fromEntries(list.map(p => [p, c.formats[p] || PLATFORMS[p].formats[0]]));
          try{ await saveCard(id, {title:t, brand:brand.value, platforms:list, platform:list[0], formats, format:formats[list[0]], notes:notes.value.trim(),
            ownerIds:ownersFor({platform:list[0], title:t, type:c.type})}); openItem(id); toast("Saved."); }catch(e){ msg.textContent = dbErr(e); }
        }},"Save"))), msg
  ]);
}

/* ---------- making Planned cards ---------- */
export async function addPlanned({title, brand, platforms, date}){
  const now = new Date().toISOString(), formats = Object.fromEntries(platforms.map(p => [p, PLATFORMS[p].formats[0]]));
  const ref = await db.collection("content").add({title, brand:brand || "FIESTA", platform:platforms[0], platforms, format:formats[platforms[0]], formats,
    publishDate:date, status:"todo", ownerIds:ownersFor({platform:platforms[0], title}), notes:"", driveUrl:"", postUrl:"", postUrls:{}, createdAt:now, updatedAt:now});
  return ref.id;
}
// a title, channels and a date: that's a Planned card. It opens right away so the rest can be filled in now or later.
export function openNewPost(day){
  const title = input("np-title", "", {placeholder:"e.g. Founder Spotlight #3: Maidin"});
  const date = input("np-date", day || today(), {type:"date"}), brand = select("np-brand", Object.keys(BRANDS), "FIESTA");
  const plats = channelPicker(["Instagram"]), msg = h("div",{class:"cmp-status"});
  const go = async keepOpen => {
    const t = title.value.trim(); if (!t){ msg.textContent = "Give it a title."; title.focus(); return; }
    if (!date.value){ msg.textContent = "Pick a date."; return; }
    try{ const id = await addPlanned({title:t, brand:brand.value, platforms:plats.value, date:date.value});
      toast("Planned. Nothing goes out until it's scheduled."); keepOpen ? openItem(id) : closeDrawer(); }catch(e){ msg.textContent = dbErr(e); }
  };
  title.addEventListener("keydown", ev => { if (ev.key === "Enter") go(false); });
  openDrawer(day ? `Plan a post · ${fmt(day)}` : "New post", [
    h("p",{class:"muted", style:"margin:0"},"A title, the channels and a date are enough. Files, caption and time can come later on the same card."),
    h("div",{class:"fields"}, field("Title", title, true),
      h("div",{class:"field full"}, h("span",{class:"lbl"},"Channels"), plats.el), field("Date", date), field("Brand", brand)),
    msg,
    h("div",{class:"d-actions"}, h("button",{class:"btn", type:"button", onclick:() => go(true)},"Plan and fill in now"), h("button",{class:"btn primary", type:"button", onclick:() => go(false)},"Add to plan"))
  ]);
  setTimeout(() => title.focus(), 50);
}

// newsletters that always go out on the same days: FIESTA FOCUS on the 2nd and 4th Tuesday, FoundHERs HERald on the 1st Friday
export function fixedNewsletters(d){
  const dt = parse(d), nth = Math.ceil(dt.getDate() / 7), out = [];
  if (dt.getDay() === 2 && (nth === 2 || nth === 4)) out.push({title:"FIESTA FOCUS", brand:"FIESTA"});
  if (dt.getDay() === 5 && nth === 1) out.push({title:"FoundHERs HERald", brand:"FoundHERs"});
  return out;
}
export const mondayOf = d => { const t = parse(d); return ymd(addDays(t, -((t.getDay() + 6) % 7))); };

// next week at a glance: what's already on each day, the fixed newsletters, and a line per day to add more
export function openPlanWeek(onMonthPlanner){
  const mon = addDays(parse(mondayOf(today())), 7), days = [...Array(7)].map((_, i) => ymd(addDays(mon, i)));
  const all = S.content.map(normItem), rows = [];
  const dayBox = d => {
    const have = all.filter(c => c.platforms.some(p => chOf(c, p).date === d));
    const nl = fixedNewsletters(d).filter(n => !have.some(c => c.platforms.includes("Newsletter") && c.title.toLowerCase().includes(n.title.toLowerCase())));
    const adds = h("div",{class:"pw-adds"});
    const newRow = (preset) => {
      const t = input(null, preset?.title || "", {placeholder:"Topic", "aria-label":`Topic for ${fmt(d)}`});
      const pk = channelPicker(preset ? ["Newsletter"] : ["Instagram"]);
      const r = {d, t, pk, brand:preset?.brand || "FIESTA"}; rows.push(r);
      const el = h("div",{class:"pw-row"}, t, pk.el, h("button",{class:"icon-btn ghost", type:"button", "aria-label":"Remove", onclick:() => { rows.splice(rows.indexOf(r), 1); el.remove(); }},"×"));
      adds.append(el); return t;
    };
    return h("div",{class:"pw-day"},
      h("div",{class:"pw-h"}, h("b",{}, parse(d).toLocaleDateString("en-US",{weekday:"long"})), h("span",{class:"muted"}, fmtShort(d))),
      have.length ? h("div",{class:"pw-have"}, ...have.map(c => h("button",{class:"pw-chip", type:"button", onclick:() => openItem(c.id)},
        ...c.platforms.filter(p => chOf(c, p).date === d).map(p => icon(PLATFORMS[p].icon, 12)), h("span",{}, c.title)))) : null,
      nl.length ? h("div",{class:"pw-nl"}, ...nl.map(n => h("button",{class:"link", type:"button", onclick:ev => { newRow(n); ev.currentTarget.remove(); }}, `+ ${n.title} (usual send day)`))) : null,
      adds, h("button",{class:"link pw-more", type:"button", onclick:() => newRow().focus()},"+ Add a post"));
  };
  const msg = h("div",{class:"cmp-status"});
  openDrawer(`Plan next week · ${fmtShort(days[0])} – ${fmtShort(days[6])}`, [
    h("p",{class:"muted", style:"margin:0"},"Put a topic on each day. Each one becomes a Planned card; fill in the files and captions on the card when they're ready."),
    h("div",{class:"pw"}, ...days.map(dayBox)),
    msg,
    h("div",{class:"d-actions"}, onMonthPlanner ? h("button",{class:"link", type:"button", onclick:onMonthPlanner},"Plan a whole month instead") : h("span",{}),
      h("button",{class:"btn primary", type:"button", onclick:async ev => {
        const todo = rows.filter(r => r.t.value.trim());
        if (!todo.length){ msg.textContent = "Add a topic to at least one day."; return; }
        ev.currentTarget.disabled = true;
        try{ for (const r of todo) await addPlanned({title:r.t.value.trim(), brand:r.brand, platforms:r.pk.value, date:r.d}); }
        catch(e){ msg.textContent = dbErr(e); ev.currentTarget.disabled = false; return; }
        closeDrawer(); toast(`${todo.length} planned post${todo.length === 1 ? "" : "s"} added for next week.`);
        S.calView = S.calView === "month" ? "week" : S.calView || "week"; S.calDay = days[0]; renderMain();
      }},"Add to plan"))
  ]);
}
