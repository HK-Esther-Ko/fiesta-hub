// One post card, used from every calendar view: a window with the preview on the left and, on the right, the channel
// being worked on (files, caption, date and time; extras tucked under "options"). Buttons at the bottom say what's next:
// Save details, Finish in Instagram, Schedule. Also: New post and Plan next week, which make Planned cards.
import { S, db, h, icon, isAdmin, renderMain, ymd, parse, today, addDays, fmt, fmtShort, safeUrl, BRANDS, PLATFORMS,
  normItem, ownersFor, toast, dbErr, openDrawer, input, select, textarea,
  TZ, chOf, chLabel, rollupStatus, driveId, thumbOf } from "./core.js";
import { threadList, composer, updateThreads } from "./chat.js";
import { prepSection } from "./requests.js";
import { perfSection, postPreview, numbersPanel, funnelCfg, TRACKED, REPURPOSE_TO, REPURPOSE_STATUS, logEdit } from "./funnel.js";
import { uploadFile, removeFile } from "../firebase.js";
import { robotOk } from "./access.js";

const CAP_MAX = {Instagram:2200, LinkedIn:3000};
const TZS = [["America/Chicago","Central"],["America/New_York","Eastern"],["America/Denver","Mountain"],["America/Los_Angeles","Pacific"],["Asia/Seoul","Korea"]];
const tzShort = z => ({"America/Chicago":"CT","America/New_York":"ET","America/Denver":"MT","America/Los_Angeles":"PT","Asia/Seoul":"KST"})[z] || z;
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
export const timeText = (t, tz) => { if (!t) return ""; const [hh, mm] = t.split(":").map(Number); return `${(hh % 12) || 12}:${String(mm).padStart(2, "0")} ${hh < 12 ? "AM" : "PM"}${tz ? " " + tzShort(tz) : ""}`; };

export const badge = (p, state) => h("span",{class:"cs cs-" + state}, chLabel(p, state));
// the post's picture: the reel cover or the first file; an empty square when there are no files yet
// the picture from Instagram (the sync saves it), else the first Drive file, else the channel's icon;
// if a picture can't load (an expired Instagram link, a Drive file the viewer can't open), the next one is tried
export function thumb(c, cls, p){
  const ch = p || c.platforms[0], drive = (c.cover && {id:driveId(c.cover), url:c.cover}) || (c.media || [])[0];
  const list = [c.igThumb, thumbOf(drive)].filter(Boolean);   // Instagram's picture first, the Drive file only before it's up
  const ph = () => h("span",{class:"th-ph ph-" + ch, "aria-hidden":"true"}, icon(PLATFORMS[ch].icon, cls === "md" ? 22 : cls === "xs" ? 11 : 16));
  const box = h("span",{class:"th " + (cls || "")});
  const tryAt = i => {
    if (i >= list.length){ box.replaceChildren(ph()); return; }
    const img = h("img",{src:list[i], alt:"", loading:"lazy", referrerpolicy:"no-referrer"});
    img.onerror = () => tryAt(i + 1);
    box.replaceChildren(...[img, drive && drive.kind === "video" && list[i] !== c.igThumb && !c.cover ? h("span",{class:"th-vid"},"▶") : null].filter(Boolean));
  };
  tryAt(0);
  return box;
}
const canWork = c => isAdmin() || ownersFor(c).includes(S.meId);
const copy = async (text, what) => { try{ await navigator.clipboard.writeText(text || ""); toast(`${what} copied.`); }catch(e){ toast("Couldn't copy. Select the text and copy it."); } };

/* ---------- the window ---------- */
let dlg, guard = null, freshPost = null;   // guard: {dirty(), save()} while a card with unsaved changes is open
// closing with unsaved changes asks first: Discard, or Save draft (Esc and × both come here)
function tryClose(){
  if (!guard || !guard.dirty()){ dlg.close(); return; }
  if (dlg.querySelector(".pm-confirm")) return;
  const box = h("div",{class:"pm-confirm", role:"alertdialog", "aria-label":"Unsaved changes"},
    h("div",{class:"pm-confirm-box"},
      h("b",{}, guard.fresh ? "Keep this new post?" : "Save your changes?"),
      h("p",{class:"small muted"}, guard.fresh ? "Save it to finish later (it shows on the calendar), or don't save and it's removed."
        : "Save it as a draft to finish later. Don't save keeps the post as it was."),
      h("div",{class:"row tight"},
        h("button",{class:"btn", type:"button", onclick:() => { box.remove(); }},"Keep editing"),
        h("span",{class:"grow"}),
        h("button",{class:"btn danger", type:"button", onclick:async () => { const g = guard; guard = null; dlg.close(); if (g.discard) await g.discard(); }}, "Don't save"),
        h("button",{class:"btn primary", type:"button", onclick:async () => { const g = guard; guard = null; await g.save(); }},"Save"))));
  dlg.append(box);
  box.querySelector(".btn.primary").focus();
}
// menu: the rarely used actions, behind a ⋯ button next to the title ([label, onclick, danger])
export function modal(title, body, foot, menu, nav){
  if (!dlg){ dlg = h("dialog",{class:"pmodal"}); document.body.append(dlg); dlg.addEventListener("cancel", ev => { ev.preventDefault(); tryClose(); }); }
  guard = null;
  const items = (menu || []).filter(Boolean);
  const pop = items.length ? h("div",{class:"pm-menu", role:"menu", hidden:true}, ...items.map(([l, fn, danger]) =>
    h("button",{class:"pm-mi" + (danger ? " danger" : ""), type:"button", role:"menuitem", onclick:() => { pop.hidden = true; fn(); }}, l))) : null;
  const dots = pop ? h("button",{class:"icon-btn ghost pm-dots", type:"button", "aria-label":"More actions", "aria-haspopup":"menu",
    onclick:ev => { ev.stopPropagation(); pop.hidden = !pop.hidden; }}, "⋯") : null;
  dlg.onclick = ev => { if (pop && !pop.hidden && !pop.contains(ev.target)) pop.hidden = true; };
  dlg.replaceChildren(
    h("header",{class:"pm-head"}, h("h2",{}, title), h("div",{class:"row tight pm-acts"}, dots, pop,
      h("button",{class:"icon-btn ghost", type:"button", "aria-label":"Close", onclick:tryClose}, icon("close", 18)))),
    nav || null,
    h("div",{class:"pm-body"}, ...body.filter(Boolean)),
    foot ? h("footer",{class:"pm-foot"}, ...foot.filter(Boolean)) : null);
  if (!dlg.open) dlg.showModal();
}
export const closeModal = () => { if (dlg?.open) dlg.close(); };
const lbl = (text, el, extra) => h("label",{class:"pm-l"}, h("span",{class:"pm-lt"}, text, extra || null), el);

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

// can Instagram take these files, and is everything else there? → the list of what's missing
function missing(c, fm, media, y){
  const [lo, hi, kind] = NEED[fm] || [1, 10, null], out = [];
  if (media.length < lo || media.length > hi || (kind && !media.every(m => (m.kind || "image") === kind)))
    out.push(fm === "Carousel" ? "2 to 10 files" : fm === "Reel" ? "one video" : `one ${kind || "file"}`);
  // feed pictures: Instagram takes 4:5 (tall) to 1.91:1 (wide)
  if ((fm === "Photo" || fm === "Carousel") && media.some(m => m.kind !== "video" && m.w && m.h && (m.w / m.h < 0.79 || m.w / m.h > 1.92)))
    out.push("pictures between 4:5 (tall) and 1.91:1 (wide)");
  if (media.some(m => m.src !== "upload")) out.push("the files uploaded here (a Drive link can't be posted)");
  if (!y.caption.trim()) out.push("a caption");
  if (!y.date) out.push("a date");
  if (!y.time) out.push("a time");
  else if (y.date && Date.parse(zonedIso(y.date, y.time, y.tz)) < Date.now() + 10 * 60000) out.push("a time at least 10 minutes from now");
  if (y.caption.length > 2200) out.push("a caption under 2,200 characters");
  return out;
}
// Drive links typed one per line → files, keeping what's known about the ones already there
function parseFiles(text, old, fm){
  return text.split(/\s+/).filter(Boolean).map((url, i) => {
    const had = old.find(m => m.url === url); if (had) return had;
    const id = driveId(url), video = /\.(mp4|mov|m4v)(\?|$)/i.test(url) || (fm === "Reel" && i === 0);
    return {id, url, name:id ? `Drive file ${i + 1}` : url.split("/").pop().split("?")[0], kind:video ? "video" : "image"};
  });
}

/* ---------- the files ---------- */
// The post's pictures and videos, shared by every channel. Drop them in or pick them from the computer: they go to the hub's
// own storage (members only) and are saved to the card straight away, so nobody needs access to the whole Drive.
// A Drive link still works for files that are already there. Instagram only takes JPEG pictures up to 8 MB, so other
// pictures (PNG, WebP, or anything very large) are turned into a JPEG before they go up.
const IMG_OK = /^image\/(jpeg|png|webp|gif|heic|heif)$/, VID_OK = /^video\/(mp4|quicktime)$/;
const MB = 1024 * 1024;
async function asJpeg(f){
  if (f.type === "image/jpeg" && f.size <= 8 * MB) return f;
  let bmp;
  try{ bmp = await createImageBitmap(f); }catch(e){ throw new Error("This browser can't open that picture. Save it as a JPG and try again."); }
  const k = Math.min(1, 2160 / Math.max(bmp.width, bmp.height));
  const cv = Object.assign(document.createElement("canvas"), {width:Math.round(bmp.width * k), height:Math.round(bmp.height * k)});
  const g = cv.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(bmp, 0, 0, cv.width, cv.height);
  const blob = await new Promise(r => cv.toBlob(r, "image/jpeg", 0.9));
  return new File([blob], f.name.replace(/\.\w+$/, "") + ".jpg", {type:"image/jpeg"});
}
const sizeOf = f => new Promise(res => {
  if (f.type.startsWith("video/")){ const v = document.createElement("video"); v.preload = "metadata";
    v.onloadedmetadata = () => { res({w:v.videoWidth, h:v.videoHeight, sec:Math.round(v.duration)}); URL.revokeObjectURL(v.src); }; v.onerror = () => res({}); v.src = URL.createObjectURL(f); }
  else createImageBitmap(f).then(b => res({w:b.width, h:b.height}), () => res({}));
});

function filesField(id, initial, locked, onChange){
  const list = initial.map(m => ({...m}));
  const bars = new Map();                               // file being uploaded → its progress bar
  const status = h("p",{class:"small muted ff-st", role:"status"});
  const pick = h("input",{type:"file", accept:"image/jpeg,image/png,image/webp,image/heic,image/heif,video/mp4,video/quicktime", multiple:true, hidden:true});
  const strip = h("div",{class:"ff-strip"});
  const clean = () => list.filter(m => !bars.has(m));
  // files follow the card's Save / Don't save: nothing is written until the card is saved
  const added = [], dropped = []; let closed = false;                       // storage paths uploaded / taken out while the card is open
  const persist = async () => onChange();

  const pic = m => {
    if (m.kind === "video" && m.src === "upload") return h("video",{src:m.url, preload:"metadata", muted:true});
    const src = thumbOf(m);
    if (!src || bars.has(m)) return h("span",{class:"ff-name"}, m.kind === "video" ? "▶" : "", m.name || "File");
    const img = h("img",{src, alt:m.name || "", loading:"lazy", referrerpolicy:"no-referrer"});
    img.onerror = () => img.replaceWith(h("span",{class:"ff-name"}, m.kind === "video" ? "▶ " : "", m.name || "Drive file"));
    return img;
  };
  const paint = () => {
    strip.replaceChildren(...list.map((m, i) => h("div",{class:"ff-t" + (bars.has(m) ? " up" : "")},
      pic(m), m.kind === "video" ? h("span",{class:"ff-v"},"▶") : null,
      list.length > 1 ? h("span",{class:"ff-i"}, i + 1) : null,
      bars.get(m) || null,
      !locked && !bars.has(m) && i > 0 ? h("button",{class:"ff-b ff-l", type:"button", "aria-label":"Move earlier", onclick:() => move(i, -1)},"‹") : null,
      !locked && !bars.has(m) && i < list.length - 1 ? h("button",{class:"ff-b ff-r", type:"button", "aria-label":"Move later", onclick:() => move(i, 1)},"›") : null,
      !locked && !bars.has(m) ? h("button",{class:"ff-b ff-x", type:"button", "aria-label":"Remove " + (m.name || "file"), onclick:() => remove(i)},"×") : null)),
      locked ? null : h("button",{class:"ff-add" + (list.length ? "" : " big"), type:"button", onclick:() => pick.click()}, h("b",{},"+"), h("span",{}, list.length ? "Add more" : "Add photos or videos"), h("small",{},"or drop them here")));
  };
  const move = async (i, d) => { const [m] = list.splice(i, 1); list.splice(i + d, 0, m); paint(); await persist(); };
  const remove = async i => {
    const [m] = list.splice(i, 1); paint(); await persist();
    if (m.path) dropped.push(m.path);   // the stored copy goes when the card is saved; a Drive file stays in Drive
  };
  const add = async files => {
    status.textContent = "";
    for (const f0 of files){
      const video = VID_OK.test(f0.type);
      if (!video && !IMG_OK.test(f0.type)){ status.textContent = `${f0.name}: use JPG, PNG, WebP or HEIC pictures, or MP4 / MOV videos.`; continue; }
      if (video && f0.size > 300 * MB){ status.textContent = `${f0.name} is over 300 MB. Instagram takes reels up to 300 MB.`; continue; }
      const m = {name:f0.name, kind:video ? "video" : "image"};
      const bar = h("span",{class:"ff-bar"}, h("i",{}));
      bars.set(m, bar); list.push(m); paint();
      try{
        const f = video ? f0 : await asJpeg(f0);
        const dim = await sizeOf(f);
        const path = `posts/${id}/${Date.now().toString(36)}-${f.name.replace(/[^\w.-]+/g, "_").slice(-80)}`;
        const r = await uploadFile(path, f, x => { bar.firstChild.style.width = Math.round(x * 100) + "%"; });
        Object.assign(m, {url:r.url, path:r.path, src:"upload", name:f.name, type:f.type, size:f.size, ...dim});
        if (closed){ removeFile(r.path).catch(() => {}); return; }   // the card was closed without saving mid-upload
        added.push(r.path);
        bars.delete(m);
      }catch(e){
        bars.delete(m); list.splice(list.indexOf(m), 1);
        status.textContent = `${f0.name} didn't upload. ` + (e.code === "storage/unauthorized" ? "Only people on the hub's list can add files." : e.message || "");
      }
      paint(); await persist();
    }
  };
  pick.onchange = () => { add([...pick.files]); pick.value = ""; };
  if (!locked){
    strip.addEventListener("dragover", ev => { ev.preventDefault(); strip.classList.add("drop"); });
    strip.addEventListener("dragleave", () => strip.classList.remove("drop"));
    strip.addEventListener("drop", ev => { ev.preventDefault(); strip.classList.remove("drop"); add([...ev.dataTransfer.files]); });
  }
  // a file that's already in Drive
  const linkIn = input("pm-files", "", {type:"url", placeholder:"https://drive.google.com/file/d/…"});
  const addLink = async () => {
    const u = linkIn.value.trim(); if (!u) return;
    if (!safeUrl(u)){ status.textContent = "Links need to start with https://"; return; }
    list.push(...parseFiles(u, list, "")); linkIn.value = ""; paint(); await persist();
  };
  linkIn.addEventListener("keydown", ev => { if (ev.key === "Enter"){ ev.preventDefault(); addLink(); } });
  const drive = locked ? null : h("details",{class:"ff-drive"}, h("summary",{},"Add a Drive link instead"),
    h("div",{class:"row tight"}, linkIn, h("button",{class:"btn sm", type:"button", onclick:addLink},"Add")));
  paint();
  const gone = paths => paths.splice(0).forEach(q => removeFile(q).catch(() => {}));
  return {el:h("div",{class:"ff"}, strip, pick, drive, status), get:clean, busy:() => bars.size > 0,
    key:() => JSON.stringify(clean().map(m => m.path || m.url || m.id)),
    saved:() => { added.length = 0; gone(dropped); },          // after the card is saved
    discard:() => { closed = true; dropped.length = 0; gone(added); }};       // Don't save: new uploads go, removed ones stay
}

/* ---------- the card ---------- */
// the card that's open; when it was waiting to go up and the publisher changes it (Published, or back to Planned
// with an error), the window refreshes by itself. Cards someone is editing are left alone.
let openCard = null;
export function refreshOpenCard(){
  if (!openCard || !dlg?.open) return;
  const raw = S.content.find(x => x.id === openCard.id);
  if (!raw){ return; }
  const now = chOf(normItem(raw), openCard.channel).state;
  if (openCard.state === "scheduled" && now !== "scheduled") openItem(openCard.id, openCard.channel);
}
export function openItem(id, channel, tab){
  if (!id){ openNewPost(); return; }
  const raw = S.content.find(x => x.id === id);
  if (!raw) return;
  // which section of the window: Post (default when opening from the calendar), Numbers, Info
  if (tab) S.cardTab = tab; else if (openCard?.id !== id || !dlg?.open) S.cardTab = "post";
  const c = normItem(raw), work = canWork(c);
  const p = c.platforms.includes(channel) ? channel : c.platforms.find(q => chOf(c, q).state !== "published") || c.platforms[0];
  const x = chOf(c, p), ig = p === "Instagram", reopen = q => openItem(id, q || p);
  openCard = {id, channel:p, state:x.state};
  if (S.cardEdit && S.cardEdit !== `${id}|${p}`) S.cardEdit = "";
  const showForm = work && (x.state !== "published" || S.cardEdit === `${id}|${p}`);

  // left: the live post once it's up, else the files
  const leftBox = h("div",{class:"pm-left"}, (x.state === "published" && postPreview({...c, platforms:[p]}, false)) || filesPreview(c));
  // channel switcher when the post goes to more than one channel
  const tabs = c.platforms.length > 1 ? h("div",{class:"row tight pm-tabs"}, ...c.platforms.map(q => h("button",{class:"btn sm pm-tab" + (q === p ? " active" : ""), type:"button", onclick:() => reopen(q)},
    icon(PLATFORMS[q].icon, 13), q, " ", badge(q, chOf(c, q).state)))) : null;
  const head = h("div",{class:"spread"}, h("h3",{}, p), badge(p, x.state));
  const name = c.title;
  const menu = [["Discussion & requests", () => openExtras(id)], isAdmin() ? ["Delete post", () => deletePost(id), true] : null];
  // the window's sections, as tabs under the title (same window from the calendar, Home and Analytics)
  const tracked = c.platforms.some(q => TRACKED.includes(q));
  const nav = h("nav",{class:"pm-nav", "aria-label":"Sections"}, ...[["post","Post"], tracked ? ["numbers","Numbers"] : null, ["info","Info"]].filter(Boolean).map(([k, l]) =>
    h("button",{type:"button", class:"pm-nav-b", "aria-current":S.cardTab === k ? "page" : null, onclick:() => { if (S.cardTab === k) return; if (guard?.dirty() && !confirm("Leave without saving your changes?")) return; guard = null; S.cardTab = k; reopen(); }}, l)));
  const titleEl = h("span",{class:"pm-title"}, name, isAdmin() ? h("button",{class:"pm-rename", type:"button", title:"Rename", "aria-label":"Rename", onclick:() => { S.cardTab = "info"; reopen(); }}, "✎") : null);
  if (S.cardTab === "numbers" && tracked){
    const q = TRACKED.includes(p) ? p : c.platforms.find(z => TRACKED.includes(z));
    const ctabs = c.platforms.filter(z => TRACKED.includes(z)).length > 1 ? h("div",{class:"row tight pm-tabs"}, ...c.platforms.filter(z => TRACKED.includes(z)).map(z =>
      h("button",{class:"btn sm pm-tab" + (z === q ? " active" : ""), type:"button", onclick:() => reopen(z)}, icon(PLATFORMS[z].icon, 13), z))) : null;
    const left = h("div",{class:"pm-left"}, postPreview({...c, platforms:[q]}, false) || filesPreview(c));
    modal(titleEl, [h("div",{class:"pm-detail"}, left, h("div",{class:"pm-fields"}, ctabs, ...numbersPanel(c, q)))],
      [h("button",{class:"btn primary", type:"button", onclick:closeModal},"Done")], menu, nav);
    return;
  }
  if (S.cardTab === "info"){ infoTab(id, c, titleEl, nav, menu, reopen); return; }

  if (!showForm){
    const when = x.date ? (x.state === "published" ? `${p === "Newsletter" ? "Sent" : "Published"} · ${fmt(x.date)}` : `${fmt(x.date)}${x.time ? " · " + timeText(x.time, x.tz) : ""}`) : "No date yet";
    modal(titleEl, [h("div",{class:"pm-detail"}, leftBox, h("div",{class:"pm-fields"}, tabs, head,
      h("p",{class:"sub"}, when), x.caption ? h("p",{class:"pm-cap"}, x.caption) : h("p",{class:"muted small"},"No caption saved."),
      x.link ? h("a",{class:"btn sm", href:x.link, target:"_blank", rel:"noopener"}, icon(PLATFORMS[p].icon, 13), `View on ${p} ↗`) : null,
      x.state === "published" && p !== "Newsletter" ? h("p",{class:"small muted", style:"margin:0"}, `It's up, so it can't be changed from here. To edit the caption or photos, open it in the ${p} app.`) : null))],
      [work && x.state !== "published" ? h("button",{class:"btn", type:"button", onclick:() => { S.cardEdit = `${id}|${p}`; reopen(); }}, "Edit") : null,
        h("button",{class:"btn primary", type:"button", onclick:closeModal},"Done")], menu, nav);
    return;
  }

  const locked = x.state === "scheduled";
  const media = (c.media || []).slice();
  const ff = filesField(id, media, locked, () => { if (x.state !== "published") leftBox.replaceChildren(filesPreview({...c, media:ff.get()})); paint(); });
  const cap = textarea("pm-cap", x.caption, 4, p === "Newsletter" ? "Subject line and what's in it" : "Write your caption…");
  const count = h("span",{class:"cap-n"});
  const date = input("pm-date", x.date, {type:"date"}), time = input("pm-time", x.time, {type:"time"});
  const tz = select("pm-tz", TZS.some(([k]) => k === x.tz) ? TZS : [[x.tz, x.tz], ...TZS], x.tz);
  const fm = p !== "Newsletter" ? select("pm-fm", PLATFORMS[p].formats, c.formats[p]) : null;
  const cover = ig ? input("pm-cover", c.cover || "", {type:"url", placeholder:"Drive link to the cover image"}) : null;
  const tags = ig ? input("pm-tags", (x.tags || []).map(t => "@" + t).join(" "), {placeholder:"@username"}) : null;
  const loc = ig ? input("pm-loc", x.location || "", {placeholder:"e.g. Austin, Texas"}) : null;
  const collabs = ig ? input("pm-collabs", (x.collabs || []).map(t => "@" + t).join(" "), {placeholder:"@partner (up to 3)"}) : null;
  const alt = ig ? input("pm-alt", x.alt || "", {placeholder:"Describe the picture for people using screen readers"}) : null;
  const first = ig ? textarea("pm-first", x.firstComment || "", 2, "Posted as the first comment right after it goes up") : null;
  const feed = ig ? h("input",{type:"checkbox", id:"pm-feed", checked:x.shareToFeed !== false}) : null;
  const link = input("pm-link", x.link || "", {type:"url", placeholder:p === "Newsletter" ? "Mailchimp archive link" : `https://www.${p.toLowerCase()}.com/…`});
  const hint = h("p",{class:"small muted pm-hint", role:"status"});
  if (locked) [cap, date, time, tz, fm, cover, tags, loc, collabs, alt, first, feed, link].forEach(el => el && (el.disabled = true));

  const read = () => ({date:date.value, time:time.value, tz:tz.value, caption:cap.value});
  const fmNow = () => fm ? fm.value : c.formats[p];
  const patchOf = extra => {
    const y = {...read(), ...(extra || {})}, patch = {ch:{[p]:y}, postUrls:{[p]:link.value.trim()}};
    if (fm) patch.formats = {...c.formats, [p]:fm.value};
    const names = el => el.value.split(/[,\s]+/).map(t => t.replace(/^@/, "")).filter(Boolean);
    if (ig){ y.tags = names(tags); y.collabs = names(collabs).slice(0, 3); y.location = loc.value.trim(); y.alt = alt.value.trim(); y.firstComment = first.value.trim();
      y.shareToFeed = feed.checked; y.publishError = null; patch.cover = cover.value.trim(); }
    patch.media = ff.get();
    if (link.value.trim()) y.state = "published";
    return patch;
  };
  const bad = () => {
    const urls = [link.value.trim(), cover?.value.trim()].filter(Boolean);
    return ff.busy() ? "Wait for the files to finish uploading." : urls.some(u => !safeUrl(u)) ? "Links need to start with https://" : "";
  };
  const save = async (extra, note) => {
    const b = bad(); if (b){ hint.textContent = b; return; }
    try{ await saveCard(id, patchOf(extra)); ff.saved(); if (freshPost === id) freshPost = null; toast(note || "Details saved."); S.cardEdit = ""; reopen(); }catch(e){ hint.textContent = dbErr(e); }
  };

  // the bottom buttons, by state
  const on = !!S.publishCfg?.instagram;
  const offMsg = "Posting from the hub is off. An admin can turn it on on the Access page.";
  const postMiss = () => ff.busy() ? ["the files to finish uploading"] : missing(c, fmNow(), ff.get(), {...read(), date:"", time:""}).filter(m => !/^a (date|time)/.test(m));
  const go = (when, note) => save({state:"scheduled", scheduledAt:when, scheduledBy:S.meId || "", attempt:Math.random().toString(36).slice(2, 10), finishInApp:false}, note);
  const isUp = x.state === "published";
  const hubPost = ig && !x.finishInApp && !locked && !isUp;   // never offer to post something that's already up
  // Post now (the main button, like Instagram's Share): up within a minute or two; asks first, it's public
  const nowBtn = hubPost ? h("button",{class:"btn primary", type:"button", onclick:async () => {
    const miss = postMiss();
    if (miss.length){ hint.textContent = "To post, add " + miss.join(", ") + "."; return; }
    if (!on){ hint.textContent = offMsg; return; }
    if (!confirm(`Post “${c.title}” on FIESTA's Instagram now?\n\nIt goes up within a couple of minutes and everyone can see it.`)) return;
    const t = Object.fromEntries(new Intl.DateTimeFormat("en-US", {timeZone:tz.value, hourCycle:"h23", year:"numeric", month:"2-digit", day:"2-digit", hour:"2-digit", minute:"2-digit"})
      .formatToParts(new Date()).map(q => [q.type, q.value]));
    date.value = `${t.year}-${t.month}-${t.day}`; time.value = `${t.hour}:${t.minute}`;
    await go(new Date().toISOString(), "Posting now. It'll show as Published in a minute or two.");
  }},"Post now") : null;
  // Schedule…: opens the date and time underneath; its own button confirms
  const schedHint = h("p",{class:"small muted pm-hint", role:"status"});
  const schedPanel = hubPost ? h("div",{class:"pm-sched", hidden:true},
    h("div",{class:"pm-sched-h"}, h("b",{},"Schedule"), h("button",{class:"link", type:"button", onclick:() => { schedPanel.hidden = true; }},"Close")),
    h("div",{class:"pm-pair"}, lbl("Date", date), lbl(`Time (${tzShort(tz.value)})`, time)),
    schedHint,
    h("button",{class:"btn primary", type:"button", onclick:async () => {
      const y = read(), miss = ff.busy() ? ["the files to finish uploading"] : missing(c, fmNow(), ff.get(), y);
      if (miss.length){ schedHint.textContent = "To schedule, add " + miss.join(", ") + "."; return; }
      if (!on){ schedHint.textContent = offMsg; return; }
      await go(zonedIso(y.date, y.time, y.tz), `Scheduled for ${fmt(y.date)} · ${timeText(y.time, y.tz)}.`);
    }},"Schedule")) : null;
  const schedOpen = hubPost ? h("button",{class:"btn", type:"button", onclick:() => { schedPanel.hidden = !schedPanel.hidden; if (!schedPanel.hidden) time.focus(); }},"Schedule…") : null;
  const paint = () => {
    const n = cap.value.length, max = CAP_MAX[p];
    count.textContent = max ? `${n.toLocaleString("en-US")} / ${max.toLocaleString("en-US")}` : ""; count.classList.toggle("bad", !!max && n > max);
    if (locked){
      const late = x.scheduledAt && Date.now() - Date.parse(x.scheduledAt) > 3 * 60000;
      hint.textContent = !robotOk() ? "Waiting for the publisher, which isn't running. An admin can check it on the Access page."
        : late ? "Posting now… Instagram is still processing the files."
        : x.scheduledAt && Date.parse(x.scheduledAt) <= Date.now() + 60000 ? "Posting now. It'll show as Published in a minute or two."
        : `Goes up ${fmt(x.date)} · ${timeText(x.time, x.tz)}. To change it, cancel the schedule first.`;
      return;
    }
    if (isUp){ hint.textContent = ""; return; }
    if (!ig){ hint.textContent = ""; return; }   // the guide at the top says how LinkedIn and the newsletter go out
    if (x.finishInApp){ hint.textContent = "You'll add the music and post it from the Instagram app. It's marked Published once the hub sees it."; return; }
    const miss = postMiss();
    hint.textContent = miss.length ? "To post, add " + miss.join(", ") + "." : on ? "Ready. Post now, or pick a time with Schedule…" : "Ready. " + offMsg;
    if (schedPanel && !schedPanel.hidden){
      const sm = missing(c, fmNow(), ff.get(), read()).filter(m => /^a (date|time)/.test(m));
      schedHint.textContent = sm.length ? "Pick " + sm.join(" and ").replace(/^a /, "a ") + "." : `Goes up ${fmt(date.value)} · ${timeText(time.value, tz.value)}.`;
    }
  };
  [cap, date, time, fm].forEach(el => el && el.addEventListener("input", paint));
  if (schedOpen) schedOpen.addEventListener("click", paint);
  if (fm) fm.addEventListener("change", paint);
  // LinkedIn and the newsletter go out by hand: write it here, post it there, then mark it posted with the link
  const manual = !ig && !locked && !isUp;
  const markPosted = () => {
    if (dlg.querySelector(".pm-confirm")) return;
    const word = p === "Newsletter" ? "sent" : "posted";
    const li = input("pm-mark-link", link.value, {type:"url", placeholder:p === "Newsletter" ? "Mailchimp archive link (optional)" : `Link to the ${p} post (optional)`});
    const box = h("div",{class:"pm-confirm", role:"alertdialog", "aria-label":`Mark as ${word}`},
      h("div",{class:"pm-confirm-box"},
        h("b",{}, `Mark it as ${word}?`),
        h("p",{class:"small muted"}, `Paste the link so the team can open it and its numbers can be tracked. You can add it later too.`),
        li,
        h("div",{class:"row tight"}, h("button",{class:"btn", type:"button", onclick:() => box.remove()},"Not yet"), h("span",{class:"grow"}),
          h("button",{class:"btn primary", type:"button", onclick:async () => {
            const u = li.value.trim(); if (u && !safeUrl(u)){ toast("Links need to start with https://"); return; }
            link.value = u; box.remove();
            await save({state:"published", date:date.value && date.value <= today() ? date.value : today(), publishedAt:new Date().toISOString()}, `Marked as ${word}. Everyone can see it's up.`);
          }}, `Mark as ${word}`))));
    dlg.append(box); setTimeout(() => li.focus(), 30);
  };
  const foot = locked ? [
      h("button",{class:"btn danger", type:"button", onclick:() => save({state:"planned", scheduledAt:null}, "Schedule cancelled. It's back to Planned.")},"Cancel schedule")]
    : [h("button",{class:"btn", type:"button", onclick:() => save(null, "Draft saved.")},"Save draft"),
      x.finishInApp ? h("button",{class:"btn", type:"button", onclick:() => save({finishInApp:false}, "Back to posting from the hub.")},"Post from the hub instead") : null,
      schedOpen, nowBtn,
      manual && cap.value ? h("button",{class:"btn", type:"button", onclick:() => copy(cap.value, p === "Newsletter" ? "Text" : "Caption")}, p === "Newsletter" ? "Copy text" : "Copy caption") : null,
      manual ? h("button",{class:"btn primary", type:"button", onclick:markPosted}, p === "Newsletter" ? "Mark as sent" : "Mark as posted") : null];
  // rarely used: finishing a reel in the Instagram app (music)
  if (ig && !x.finishInApp && !locked) menu.splice(1, 0, ["Finish in the Instagram app (music)", () => save({finishInApp:true}, "Marked to finish in Instagram.")]);

  const sameCap = p === "LinkedIn" && c.platforms.includes("Instagram") && !locked ? h("button",{class:"link", type:"button", onclick:() => { cap.value = chOf(c, "Instagram").caption; paint(); }},"Use the Instagram caption") : null;
  const finishTools = ig && x.finishInApp ? h("div",{class:"row tight"},
    h("button",{class:"btn sm", type:"button", onclick:() => copy(cap.value, "Caption")},"Copy caption"),
    safeUrl((media.find(m => m.kind === "video") || media[0] || {}).url) ? h("a",{class:"btn sm", href:safeUrl((media.find(m => m.kind === "video") || media[0]).url), target:"_blank", rel:"noopener"},"Open in Drive ↗") : null,
    (x.tags || []).length ? h("button",{class:"btn sm", type:"button", onclick:() => copy(x.tags.map(t => "@" + t).join(" "), "Usernames")},"Copy tags") : null) : null;

  modal(titleEl, [h("div",{class:"pm-detail"},
    leftBox,
    h("div",{class:"pm-fields"}, tabs, head,
      manual ? h("p",{class:"pm-guide"}, p === "Newsletter"
        ? "You send this one in Mailchimp: write it here, send it there, then press Mark as sent."
        : `You post this one yourself: write it here, post it on ${p}, then press Mark as posted.`) : null,
      isUp ? h("p",{class:"pm-note"}, h("b",{},"Already on " + p + ". "), "Changes here only update the hub and the Sheet. To change the caption or photos people see, edit the post in the " + p + " app.") : null,
      h("div",{class:"pm-l"}, h("span",{class:"pm-lt"}, "Photos & videos", c.platforms.length > 1 ? h("small",{}," · shared by every channel") : !ig ? h("small",{}," · optional") : null), ff.el),
      lbl("Caption", cap, h("span",{class:"pm-x"}, sameCap, count)),
      finishTools,
      hubPost ? h("p",{class:"small muted pm-when"}, "On the calendar: ", h("b",{}, x.date ? fmt(x.date) : "no date"), " · ",
        h("button",{class:"link", type:"button", onclick:() => { schedPanel.hidden = false; paint(); }},"change")) 
        : h("div",{class:"pm-pair"}, lbl(p === "Newsletter" ? "Send date" : "Publish date", date), lbl(`Time (${tzShort(tz.value)})`, time)),
      h("details",{class:"pm-opts"}, h("summary",{}, ig ? "Instagram options" : "Options"),
        h("div",{class:"pm-fields"},
          fm ? lbl("Format", fm) : null,
          ig && fmNow() === "Reel" ? lbl("Cover", cover) : null,
          ig ? lbl("Tag people", tags, h("small",{}," · in the post, not the caption")) : null,
          ig ? lbl("Collaborators", collabs, h("small",{}," · they get an invite to share the post")) : null,
          ig && fmNow() !== "Reel" ? lbl("Alt text", alt) : null,
          ig ? lbl("First comment", first) : null,
          ig && fmNow() === "Reel" ? h("label",{class:"pm-check"}, feed, " Also show the reel in the main grid") : null,
          ig ? lbl("Location", loc, h("small",{}," · a reminder: add it in the app after it's up")) : null,
          lbl("Time zone", tz),
          lbl("Link once it's up", link))),
      x.publishError ? h("p",{class:"small pm-err", role:"alert"}, "Last try didn't post: " + x.publishError) : null,
      x.publishNote ? h("p",{class:"small muted pm-hint"}, x.publishNote) : null,
      schedPanel,
      hint))], foot, menu, nav);
  paint();
  if (!locked){
    const snap = () => JSON.stringify([cap.value, date.value, time.value, tz.value, fm?.value, cover?.value, tags?.value, loc?.value, collabs?.value, alt?.value, first?.value, feed?.checked, link.value, ff.key()]);
    const start = snap();
    const fresh = freshPost === id;
    guard = {fresh, dirty:() => fresh || snap() !== start,
      // a post made a moment ago with New post → Continue: not saving removes it (and any files added to it)
      discard:async () => { ff.discard(); if (!fresh) return; freshPost = null;
        try{ await db.collection("content").doc(id).delete(); toast("New post removed."); }catch(e){ toast(dbErr(e)); } },
      save:async () => {
      const b = bad(); if (b){ hint.textContent = b; return; }
      try{ await saveCard(id, patchOf()); ff.saved(); if (freshPost === id) freshPost = null; S.cardEdit = ""; closeModal(); toast("Saved."); }catch(e){ hint.textContent = dbErr(e); }
    }};
  }
}

// the files that will be posted (cover first for a reel), with arrows when there are several
function filesPreview(c){
  const list = [...(c.cover ? [{id:driveId(c.cover), url:c.cover, name:"Cover", kind:"image", cover:true}] : []), ...(c.media || [])];
  if (!list.length) return h("div",{class:"mp empty"}, h("div",{class:"mp-empty"}, h("b",{},"No media yet"), h("span",{},"Add the photos and videos when they're ready.")));
  let at = 0;
  const big = h("div",{class:"mp-big"});
  const show = i => { at = i; const m = list[i], src = thumbOf(m);
    const img = m.kind === "video" && m.src === "upload" ? h("video",{src:m.url, controls:true, preload:"metadata", playsinline:true})
      : src ? h("img",{src, alt:m.name || "", referrerpolicy:"no-referrer"}) : null;
    const file = () => h("a",{class:"mp-file", href:safeUrl(m.url) || null, target:"_blank", rel:"noopener"}, m.kind === "video" ? "▶ Video" : "File", h("small",{}, m.src === "upload" ? "Open ↗" : "Open in Drive ↗"));
    if (img) img.onerror = () => img.replaceWith(file());
    big.replaceChildren(...[img || file(), m.cover ? h("span",{class:"mp-tag"},"Cover") : null,
      list.length > 1 ? h("span",{class:"mp-count"}, `${i + 1} / ${list.length}`) : null].filter(Boolean)); };
  show(0);
  const nav = d => () => show((at + d + list.length) % list.length);
  return h("div",{class:"mp"}, big, list.length > 1 ? [h("button",{class:"mp-nav l", type:"button", "aria-label":"Previous file", onclick:nav(-1)},"‹"),
    h("button",{class:"mp-nav r", type:"button", "aria-label":"Next file", onclick:nav(1)},"›")] : null);
}

// the rest of a post, out of the way: numbers, prep requests and the discussion
function openExtras(id){
  const c = normItem(S.content.find(x => x.id === id));
  closeModal();
  openDrawer(c.title, [perfSection(c), prepSection(c),
    h("section",{class:"d-thread"}, h("div",{class:"d-sec"}, h("h3",{},"Discussion")), threadList(c.id), composer(c.id)),
    h("div",{class:"d-actions"}, h("span",{}), h("button",{class:"btn", type:"button", onclick:() => openItem(id)},"Back to the post"))]);
  updateThreads();
}

// deletes the card from the hub only; anything already on Instagram, LinkedIn or Mailchimp stays there
async function deletePost(id){
  const c = S.content.find(x => x.id === id);
  if (!confirm(`Delete “${c ? c.title : "this post"}” from the hub?\n\nAnything already posted on Instagram, LinkedIn or Mailchimp stays there.`)) return;
  closeModal();
  try{
    await db.collection("content").doc(id).delete(); toast("Post deleted.");
    (c?.media || []).filter(m => m.path).forEach(m => removeFile(m.path).catch(() => {}));   // files uploaded to the hub go too
  }catch(e){ toast(dbErr(e)); }
}

/* ---------- title, brand, channels ---------- */
// channels as checkboxes; a newsletter goes on its own card
function channelChecks(start){
  const el = h("div",{class:"row pm-checks"}, ...Object.keys(PLATFORMS).map(k => { const cb = h("input",{type:"checkbox", value:k}); cb.checked = start.includes(k);
    return h("label",{class:"row tight"}, cb, k); }));
  return {el, get value(){ return [...el.querySelectorAll("input:checked")].map(i => i.value); }};
}
const channelProblem = list => !list.length ? "Choose at least one channel." : list.includes("Newsletter") && list.length > 1 ? "A newsletter goes on its own card." : "";
function infoTab(id, c, titleEl, nav, menu, reopen){
  const cfg = funnelCfg();
  if (!isAdmin()){
    const row = (l, v) => v ? h("div",{class:"if-row"}, h("span",{class:"nb-l"}, l), h("b",{}, v)) : null;
    modal(titleEl, [h("div",{class:"pm-fields if-ro"}, row("Category", c.category), row("Founder / who's featured", c.founder), row("Company", c.company), row("Brand", c.brand),
      row("Channels", c.platforms.join(", ")), row("Brief", c.notes), row("Content pillar", c.pillar), row("Hook", c.hook), row("Call to action", c.cta),
      row("Event date", c.eventDate ? fmt(c.eventDate) : ""), row("Repurpose", [c.repurposeTo, c.repurposeStatus].filter(Boolean).join(" · ")), row("What we learned", c.learned))],
      [h("button",{class:"btn primary", type:"button", onclick:closeModal},"Done")], menu, nav);
    return;
  }
  const tf = titleFields(c), brand = select("ps-brand", Object.keys(BRANDS), c.brand);
  const chans = channelChecks(c.platforms), notes = textarea("ps-notes", c.notes, 3, "Who's featured, key points");
  const opt = (k, list, v) => select(k, [["","Not set"], ...[...new Set([...list, ...(v ? [v] : [])])].map(x => [x, x])], v || "");
  const pillar = opt("if-pillar", cfg.pillars, c.pillar), hook = opt("if-hook", cfg.hooks, c.hook), cta = opt("if-cta", cfg.ctas, c.cta);
  const eventDate = input("if-event", c.eventDate || "", {type:"date"});
  const repTo = opt("if-rto", REPURPOSE_TO, c.repurposeTo), repSt = opt("if-rst", REPURPOSE_STATUS, c.repurposeStatus);
  const learn = textarea("if-learn", c.learned, 2, "What worked or didn't: the hook, the length, the call to action…");
  const err = h("p",{class:"small pm-hint", role:"alert"});
  const snap = () => JSON.stringify([tf.title(), brand.value, chans.value, notes.value, pillar.value, hook.value, cta.value, eventDate.value, repTo.value, repSt.value, learn.value]);
  const start = snap();
  const save = async () => {
    const t = tf.title(), list = chans.value, pr = !t ? "Add a name." : channelProblem(list);
    if (pr){ err.textContent = pr; return false; }
    const formats = Object.fromEntries(list.map(q => [q, c.formats[q] || PLATFORMS[q].formats[0]]));
    const data = {...tf.data(), title:t, brand:brand.value, platforms:list, platform:list[0], formats, format:formats[list[0]], notes:notes.value.trim(),
      pillar:pillar.value || tf.data().pillar || "", hook:hook.value, cta:cta.value, eventDate:eventDate.value, repurposeTo:repTo.value, repurposeStatus:repSt.value, learned:learn.value.trim(),
      ownerIds:ownersFor({platform:list[0], title:t, type:c.type})};
    try{
      await saveCard(id, data);
      for (const [l, a, b] of [["Content pillar", c.pillar, data.pillar], ["Hook", c.hook, data.hook], ["Call to action", c.cta, data.cta], ["Event date", c.eventDate, data.eventDate],
        ["Repurpose to", c.repurposeTo, data.repurposeTo], ["Repurpose status", c.repurposeStatus, data.repurposeStatus], ["Notes", c.learned, data.learned]])
        if ((a || "") !== (b || "")) logEdit(c, "", l, a || "", b || "");
      toast("Saved."); return true;
    }catch(e){ err.textContent = dbErr(e); return false; }
  };
  modal(titleEl, [h("div",{class:"pm-fields if-form"},
      h("div",{class:"if-sec"},"About the post"), tf.el, h("div",{class:"pm-pair"}, lbl("Brand", brand), h("div",{class:"pm-l"}, h("span",{class:"pm-lt"},"Channels"), chans.el)),
      lbl("Brief", notes),
      h("div",{class:"if-sec"},"For Analytics"),
      h("div",{class:"pm-pair"}, lbl("Content pillar", pillar), lbl("Hook", hook)),
      h("div",{class:"pm-pair"}, lbl("Call to action", cta), lbl("Event date (the FIESTA it came from)", eventDate)),
      h("div",{class:"pm-pair"}, lbl("Repurpose to", repTo), lbl("Repurpose status", repSt)),
      lbl("What we learned", learn), err)],
    [h("button",{class:"btn danger", type:"button", onclick:() => deletePost(id)},"Delete"), h("span",{class:"grow"}),
      h("button",{class:"btn primary", type:"button", onclick:async () => { if (await save()) reopen(); }},"Save")], menu, nav);
  guard = {dirty:() => snap() !== start, save:async () => { if (await save()) closeModal(); }};
}
function openSettings(id){ S.cardTab = "info"; openItem(id, null, "info"); }
/* ---------- the post's name ---------- */
// Category, who's featured and their company make the name ("Founder Spotlight · Anitej Ramesh · Northstar Govern").
// The name is only for the hub and the Sheet; Instagram never sees it. Typing your own name stops the automatic one.
// A category also fills the content pillar for Analytics when the post doesn't have one yet.
const CATS = [["Founder Spotlight","Founder story"],["Founder Win","Founder win"],["Community Spotlight","Community spotlight"],
  ["Event Recap","Event highlight"],["Event Promo","Event promotion"],["Announcement",""],["Other",""]];
function titleFields(c){
  const cat = select("tf-cat", [["","Choose…"], ...CATS.map(([k]) => [k, k])], c.category || "");
  const founder = input("tf-founder", c.founder || "", {placeholder:"e.g. Anitej Ramesh"});
  const company = input("tf-company", c.company || "", {placeholder:"e.g. Northstar Govern"});
  const title = input("tf-title", c.title || "", {placeholder:"Made from the boxes above, or type your own"});
  const make = () => [cat.value, founder.value.trim(), company.value.trim()].filter(Boolean).join(" · ");
  let auto = !c.title || c.title === make();
  const upd = () => { if (auto) title.value = make(); };
  [cat, founder, company].forEach(el => el.addEventListener("input", upd));
  cat.addEventListener("change", upd);
  title.addEventListener("input", () => { auto = !title.value.trim() || title.value === make(); });
  const el = h("div",{class:"pm-fields"},
    lbl("Category", cat),
    h("div",{class:"pm-pair"}, lbl("Founder / who's featured", founder), lbl("Company", company)),
    lbl("Post name", title, h("small",{}," · only in the hub and the Sheet, not on Instagram")));
  const data = () => {
    const pillar = (CATS.find(([k]) => k === cat.value) || [])[1];
    return {category:cat.value, founder:founder.value.trim(), company:company.value.trim(), ...(pillar && !c.pillar ? {pillar} : {})};
  };
  return {el, title:() => title.value.trim(), data, focus:() => cat.focus(), onEnter:fn => title.addEventListener("keydown", ev => { if (ev.key === "Enter") fn(); })};
}

/* ---------- making Planned cards ---------- */
export async function addPlanned({title, brand, platforms, date, extra}){
  const now = new Date().toISOString(), formats = Object.fromEntries(platforms.map(p => [p, PLATFORMS[p].formats[0]]));
  const ref = await db.collection("content").add({title, brand:brand || "FIESTA", platform:platforms[0], platforms, format:formats[platforms[0]], formats,
    publishDate:date, status:"todo", ownerIds:ownersFor({platform:platforms[0], title}), notes:"", driveUrl:"", postUrl:"", postUrls:{}, createdAt:now, updatedAt:now, ...(extra || {})});
  return ref.id;
}
// after saving, move to the period of the new post but stay in the view you were using
const showWeekOf = d => { S.calDay = d; S.month = new Date(parse(d).getFullYear(), parse(d).getMonth(), 1); renderMain(); };

// a title, a date and the channels make the card; Continue opens it right away to write it (files, caption, time)
export function openNewPost(day){
  const tf = titleFields({});
  const date = input("np-date", day || today(), {type:"date"}), chans = channelChecks(["Instagram"]);
  const err = h("p",{class:"small pm-hint", role:"alert"});
  // Continue: the card is made and opens straight away for the photos, caption and time. "Just save the plan" stops here.
  const go = async compose => {
    const t = tf.title(), list = chans.value, pr = !t ? "Add a name (or pick a category and who's featured)." : !date.value ? "Pick a date." : channelProblem(list);
    if (pr){ err.textContent = pr; return; }
    try{
      const id = await addPlanned({title:t, brand:/foundhers|herald/i.test(t) ? "FoundHERs" : "FIESTA", platforms:list, date:date.value, extra:tf.data()});
      showWeekOf(date.value);
      if (!compose){ closeModal(); toast("Plan saved."); return; }
      for (let i = 0; i < 40 && !S.content.some(x => x.id === id); i++) await new Promise(r => setTimeout(r, 100));
      freshPost = id;
      openItem(id);
    }catch(e){ err.textContent = dbErr(e); }
  };
  tf.onEnter(() => go(true));
  modal("New post", [h("p",{class:"sub"},"What it is, when, and where it goes."),
    h("div",{class:"pm-fields"}, tf.el, lbl("Date", date), h("div",{class:"pm-l"}, h("span",{class:"pm-lt"},"Channels"), chans.el), err)],
    [h("button",{class:"link", type:"button", onclick:() => openNewEvent(date.value)},"Add an event instead"), h("span",{class:"grow"}),
      h("button",{class:"btn", type:"button", onclick:() => go(false)},"Just save the plan"),
      h("button",{class:"btn primary", type:"button", onclick:() => go(true)},"Continue: write the post →")]);
  setTimeout(() => tf.focus(), 30);
}

/* ---------- events (FIESTA, FoundHERs, one-off ones like the holiday party) ---------- */
// a monthly event can move to another day or be skipped for that month; a one-off event can be edited or deleted
export function openEvent(ev){
  if (!isAdmin()){ toast(`${ev.name} · ${fmt(ev.date)}`); return; }
  const name = input("ev-name", ev.name, ev.recurring ? {disabled:true} : {}), date = input("ev-date", ev.date, {type:"date"});
  const err = h("p",{class:"small pm-hint", role:"alert"});
  const {id:_id, special:_s, recurring:_r, ...own} = (S.events.find(e => e.id === ev.id) || {});
  for (const k in own) if (own[k] === undefined) delete own[k];
  // the window closes straight away; the calendar updates as soon as the change is saved
  const write = async (data, note) => { closeModal(); try{ await db.collection("events").doc(ev.id).set(data); toast(note); }catch(e){ toast(dbErr(e)); } };
  const keep = ev.recurring ? {...own, seriesId:ev.seriesId} : {...own};
  const month = parse(ev.date).toLocaleDateString("en-US",{month:"long"});
  const drop = h("button",{class:"btn danger", type:"button", onclick:async () => {
    if (ev.recurring){ await write({...keep, date:ev.date, cancelled:true}, `No ${ev.name} in ${month}.`); return; }
    if (!confirm(`Delete “${ev.name}” from the calendar?`)) return;
    closeModal();
    try{ await db.collection("events").doc(ev.id).delete(); toast("Event deleted."); }catch(e){ toast(dbErr(e)); }
  }}, ev.recurring ? `No ${ev.name} in ${month}` : "Delete event");
  modal(ev.name, [ev.recurring ? h("p",{class:"sub"},"Happens every month. Changes here only affect this month.") : null,
    h("div",{class:"pm-fields"}, lbl("Event", name), lbl("Date", date), err)],
    [drop, h("span",{class:"grow"}), h("button",{class:"btn primary", type:"button", onclick:() => {
      if (!date.value){ err.textContent = "Pick a date."; return; }
      if (!ev.recurring && !name.value.trim()){ err.textContent = "Add a name."; return; }
      write(ev.recurring ? {...keep, date:date.value, cancelled:false} : {...keep, name:name.value.trim(), date:date.value, brand:own.brand || ev.brand || "FIESTA"}, "Event saved.");
    }},"Save")]);
}
export function openNewEvent(day){
  const name = input("ev-name", "", {placeholder:"e.g. Holiday party"}), date = input("ev-date", day || today(), {type:"date"});
  const brand = select("ev-brand", Object.keys(BRANDS), "FIESTA"), err = h("p",{class:"small pm-hint", role:"alert"});
  const go = async () => {
    if (!name.value.trim() || !date.value){ err.textContent = "Add a name and a date."; return; }
    try{ await db.collection("events").add({name:name.value.trim(), date:date.value, brand:brand.value, createdAt:new Date().toISOString()}); closeModal(); toast("Event added."); showWeekOf(date.value); }
    catch(e){ err.textContent = dbErr(e); }
  };
  modal("New event", [h("div",{class:"pm-fields"}, lbl("Event", name), lbl("Date", date), lbl("Brand", brand), err)],
    [h("button",{class:"btn primary", type:"button", onclick:go},"Add event")]);
  setTimeout(() => name.focus(), 30);
}

// newsletters that always go out on the same days: FIESTA FOCUS on the 2nd and 4th Tuesday, FoundHERs HERald on the 1st Friday
export function fixedNewsletters(d){
  const dt = parse(d), nth = Math.ceil(dt.getDate() / 7), out = [];
  if (dt.getDay() === 2 && (nth === 2 || nth === 4)) out.push("FIESTA FOCUS");
  if (dt.getDay() === 5 && nth === 1) out.push("FoundHERs HERald");
  return out;
}
export const mondayOf = d => { const t = parse(d); return ymd(addDays(t, -((t.getDay() + 6) % 7))); };
const CHOICES = [["Instagram","Instagram"],["LinkedIn","LinkedIn"],["Instagram+LinkedIn","Instagram + LinkedIn"],["Newsletter","Newsletter"]];

// next week in one go: a row per post (date, title, channel); what's already planned is listed underneath
export function openPlanWeek(onMonthPlanner){
  const first = ymd(addDays(parse(mondayOf(today())), 7)), days = [...Array(7)].map((_, i) => ymd(addDays(parse(first), i)));
  const all = S.content.map(normItem);
  const have = all.flatMap(c => c.platforms.map(p => ({c, p, d:chOf(c, p).date}))).filter(e => e.d >= days[0] && e.d <= days[6]).sort((a, b) => a.d.localeCompare(b.d));
  const rows = h("div",{class:"pw-rows"});
  const addRow = (d, t, ch) => {
    const r = h("div",{class:"pw-row"}, input(null, d || days[0], {type:"date", min:days[0], max:days[6], "aria-label":"Date"}),
      input(null, t || "", {placeholder:"Post title", "aria-label":"Post title"}), select(null, CHOICES, ch || "Instagram"),
      h("button",{class:"icon-btn ghost", type:"button", "aria-label":"Remove row", onclick:() => { if (rows.children.length > 1) r.remove(); }},"×"));
    r.children[2].setAttribute("aria-label", "Channel"); rows.append(r); return r;
  };
  addRow();
  const usual = days.flatMap(d => fixedNewsletters(d).filter(n => !have.some(e => e.p === "Newsletter" && e.d === d && e.c.title.toLowerCase().includes(n.toLowerCase()))).map(n => [d, n]));
  const err = h("p",{class:"small pm-hint", role:"alert"});
  modal("Plan next week", [
    h("p",{class:"sub"}, `${fmtShort(days[0])}–${fmtShort(days[6])}, ${days[6].slice(0, 4)}`),
    rows,
    h("div",{class:"row"}, h("button",{class:"btn sm", type:"button", onclick:() => addRow().children[1].focus()},"+ Add item"),
      ...usual.map(([d, n]) => h("button",{class:"link small", type:"button", onclick:ev => { addRow(d, n, "Newsletter"); ev.currentTarget.remove(); }}, `+ ${n} · ${fmt(d)} (usual day)`))),
    have.length ? h("details",{class:"pm-opts small"}, h("summary",{}, `Already on the calendar that week · ${have.length}`),
      h("ul",{class:"pw-have"}, ...have.map(e => h("li",{}, h("span",{class:"muted"}, fmtShort(e.d)), " ", e.c.title, h("span",{class:"muted"}, " · " + e.p))))) : null,
    err],
    [onMonthPlanner ? h("button",{class:"link", type:"button", onclick:() => { closeModal(); onMonthPlanner(); }},"Plan a whole month instead") : null, h("span",{class:"grow"}),
      h("button",{class:"btn primary", type:"button", onclick:async ev => {
        const list = [...rows.children].map(r => ({d:r.children[0].value, t:r.children[1].value.trim(), ch:r.children[2].value})).filter(x => x.t);
        if (!list.length){ err.textContent = "Add a title to at least one row."; return; }
        if (list.some(x => x.d < days[0] || x.d > days[6])){ err.textContent = `Choose dates in the week of ${fmtShort(days[0])}–${fmtShort(days[6])}.`; return; }
        ev.currentTarget.disabled = true;
        try{ for (const x of list) await addPlanned({title:x.t, brand:/foundhers|herald/i.test(x.t) ? "FoundHERs" : "FIESTA", platforms:x.ch.split("+"), date:x.d}); }
        catch(e){ err.textContent = dbErr(e); ev.currentTarget.disabled = false; return; }
        closeModal(); toast(`Plan saved · ${list.length} post${list.length === 1 ? "" : "s"}.`); showWeekOf(days[0]);
      }},"Save plan")]);
}
