// FIESTA Media Hub: Instagram → hub sync (Google Apps Script, free). Setup steps: docs/INSTAGRAM-SYNC.md
//
// Every hour it reads FIESTA's recent Instagram posts from Meta (the same numbers Business Suite shows) and writes
// them onto the matching calendar post in the hub:
//   • a post it hasn't seen yet: matched to the calendar post from the same day, or added as a new published post
//     (that marks it Published, which sends the "new post" alert in the hub)
//   • during the first week: the running numbers every hour (perf.Instagram.live; the hub shows them greyed, they don't count toward winners)
//   • about a day after it goes up: views at 24 hours
//   • from 7 days on: the week's numbers (views, likes, comments, shares, saves, followers, who commented)
//   • the post's picture (igThumb) for the hub's calendar and Instagram Grid, for the last year of posts. Meta's image
//     links expire, so they're fetched again every few days; nothing is stored but the link.
// It never touches numbers someone typed in by hand for the same week.
//
// It works with either of Meta's two token kinds; the script tells them apart by themselves:
//   • a system user token from a Meta business portfolio that has FIESTA's Instagram as an asset (no Facebook Page
//     needed): Business settings → System users → Generate token, expiry "Never".
//   • a Facebook Page token (Instagram API with Facebook login, for an Instagram account linked to a Facebook Page):
//     made never-expiring once, nothing to renew. New Meta apps use this one (docs/INSTAGRAM-SYNC.md).
//   • an Instagram token (the older "API setup with Instagram login"): lasts 60 days, renewed here every week.
//
// Secrets stay in Project Settings → Script Properties, never in this file:
//   IG_TOKEN      the access token (see above)
//   IG_USER_ID    optional: the Instagram account's ID. Left out, the script finds it through the token's Page.
//   GRAPH_VERSION optional, e.g. v24.0 (Meta retires old versions after about two years)
// It writes to Firestore as the Google account that runs it, so run it from an account that owns the Firebase project.

const FIREBASE_PROJECT = "fiesta-hub-68418";
const DAYS_BACK = 45;                    // only posts from the last 45 days are checked
const THUMB_DAYS_BACK = 365;             // pictures for the calendar: the last year of posts
const THUMB_REFRESH_DAYS = 1;            // Meta's image links expire after a few days; fetch them again daily
const DEFAULT_OWNER = "esther";          // owner of posts the sync adds; recaps go to RECAP_OWNER (matches the hub's rules)
const RECAP_OWNER = "gaia";

const P = PropertiesService.getScriptProperties();
// Instagram tokens start with "IG"; anything else is a Facebook (Page) token and goes to graph.facebook.com
const isIgToken = t => /^IG/.test(t || "");
const GRAPH = token => `https://graph.${isIgToken(token) ? "instagram" : "facebook"}.com/${P.getProperty("GRAPH_VERSION") || "v24.0"}`;
const DOCS = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT}/databases/(default)/documents`;

// run once by hand: checks the settings, then schedules syncInstagram every hour
function setup(){
  if (!P.getProperty("IG_TOKEN")) throw new Error("Add IG_TOKEN under Project Settings → Script Properties first.");
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === "syncInstagram").forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger("syncInstagram").timeBased().everyHours(1).create();
  syncInstagram();
}

function syncInstagram(){
  const token = renewToken(), ig = igUserId(token);
  const followers = graph(`/${ig}`, {fields:"followers_count"}, token).followers_count;
  let thumbLogged = false;
  const since = Date.now() - DAYS_BACK * 864e5, thumbSince = Date.now() - THUMB_DAYS_BACK * 864e5, media = [], older = [];
  let page = graph(`/${ig}/media`, {fields:"id,caption,media_type,media_product_type,permalink,timestamp,like_count,comments_count,media_url,thumbnail_url,children{media_type,media_url,thumbnail_url}", limit:50}, token);
  while (page){
    for (const m of page.data || []){ const t = Date.parse(m.timestamp); if (t >= since) media.push(m); else if (t >= thumbSince) older.push(m); }
    const last = (page.data || []).slice(-1)[0];
    if (!thumbLogged){ thumbLogged = true; const n = (page.data || []).filter(m => !m.thumbnail_url && !m.media_url && !(m.children && m.children.data)).length; if (n) Logger.log(`${n} recent posts came back without a picture link from Meta.`); }
    page = page.paging && page.paging.next && last && Date.parse(last.timestamp) >= thumbSince ? JSON.parse(UrlFetchApp.fetch(page.paging.next).getContentText()) : null;
  }
  const posts = listContent(), tz = Session.getScriptTimeZone();
  let changed = 0;
  for (const m of media){
    const day = Utilities.formatDate(new Date(m.timestamp), tz, "yyyy-MM-dd"), ageDays = (Date.now() - Date.parse(m.timestamp)) / 864e5;
    const format = m.media_product_type === "REELS" ? "Reel" : m.media_product_type === "STORY" ? "Story" : m.media_type === "CAROUSEL_ALBUM" ? "Carousel" : "Photo";
    // the calendar post it belongs to: the one with this link, else an Instagram post planned for the same day
    // (its Instagram date, which can differ from LinkedIn's); same format first, else the only one that day
    const igDay = p => (p.ch && p.ch.Instagram && p.ch.Instagram.date) || p.publishDate;
    const open = posts.filter(p => igDay(p) === day && (p.platforms || [p.platform]).includes("Instagram") && !(p.postUrls || {}).Instagram && !p.postUrl);
    const fmtOf = p => (p.formats && p.formats.Instagram) || p.format;
    // match by the post's ID, so /p/ID and /reel/ID links count as the same post
    const code = u => (String(u || "").match(/\/(?:p|reel|tv)\/([^/?#]+)/) || [])[1], mc = code(m.permalink);
    let post = posts.find(p => (p.postUrls || {}).Instagram === m.permalink || p.postUrl === m.permalink || (mc && (code((p.postUrls || {}).Instagram) === mc || code(p.postUrl) === mc)))
      || open.find(p => fmtOf(p) === format || !fmtOf(p)) || (open.length === 1 ? open[0] : null);
    const perf = (post && post.perf && post.perf.Instagram) || {}, patch = {};
    const needDay = ageDays >= 1 && perf.views24 == null, needWeek = ageDays >= 7 && !perf.syncedWeek && perf.likes == null;
    const needLive = ageDays < 7 && perf.likes == null;   // the first week: running numbers, shown greyed in the hub until the 7-day ones land
    const ins = needDay || needWeek || needLive ? insights(m, token) : {};
    if ((needDay || needWeek || needLive) && ins.views == null) Logger.log(`No view count from Meta for ${m.permalink}: does the token have instagram_manage_insights?`);
    if (!post){
      // not on the calendar: add it as a published post
      const id = "ig-" + (m.permalink.match(/\/(?:p|reel|tv)\/([^/?#]+)/) || [, m.id])[1];
      const title = (m.caption || "Instagram post").split("\n")[0].slice(0, 140);
      create(id, {title, brand:"FIESTA", platform:"Instagram", platforms:["Instagram"], format, formats:{Instagram:format}, publishDate:day, status:"published",
        publishedAt:new Date(m.timestamp).toISOString(), postUrls:{Instagram:m.permalink}, postUrl:m.permalink, notes:m.caption || "", driveUrl:"",
        ownerIds:[/recap/i.test(m.caption || "") ? RECAP_OWNER : DEFAULT_OWNER], importedFrom:"instagram-sync", createdAt:new Date().toISOString(), updatedAt:new Date().toISOString()});
      post = {id, perf:{}}; posts.push(post);
    } else {
      if (!(post.postUrls || {}).Instagram) patch["postUrls.Instagram"] = m.permalink;
      if (post.status !== "published"){ patch.status = "published"; patch.publishedAt = new Date(m.timestamp).toISOString(); }
    }
    if (needDay && ins.views != null) patch["perf.Instagram.views24"] = ins.views;
    if (needLive){
      Object.assign(patch, {"perf.Instagram.live.views":ins.views, "perf.Instagram.live.likes":m.like_count, "perf.Instagram.live.comments":m.comments_count,
        "perf.Instagram.live.shares":ins.shares, "perf.Instagram.live.saves":ins.saved, "perf.Instagram.live.at":new Date().toISOString()});
    }
    // the week's numbers: written once, after 7 days, unless someone already typed them in
    if (needWeek){
      Object.assign(patch, {"perf.Instagram.views":ins.views, "perf.Instagram.likes":m.like_count, "perf.Instagram.comments":m.comments_count,
        "perf.Instagram.shares":ins.shares, "perf.Instagram.saves":ins.saved, "perf.Instagram.followers":followers,
        "perf.Instagram.commenters":commenters(m.id, token), "perf.Instagram.recordedAt":new Date().toISOString(), "perf.Instagram.syncedWeek":true});
    }
    Object.assign(patch, thumbPatch(post, m));
    for (const k in patch) if (patch[k] == null) delete patch[k];
    if (Object.keys(patch).length){ patch.updatedAt = new Date().toISOString(); update(post.id, patch); changed++; }
  }
  // older posts: only the picture, on the calendar post that already has this link
  let pics = 0;
  for (const m of older){
    const post = posts.find(p => (p.postUrls || {}).Instagram === m.permalink || p.postUrl === m.permalink);
    const patch = post ? thumbPatch(post, m) : {};
    if (Object.keys(patch).length){ update(post.id, patch); pics++; }
  }
  Logger.log(`${media.length} Instagram posts from the last ${DAYS_BACK} days; ${changed} updated in the hub. Pictures refreshed on ${pics} older posts.`);
}

// the post's picture: the cover for a reel or video, the first image otherwise; refreshed when it's old
// (a carousel's own link can be missing, so its first slide is used; a reel with licensed music may only have the cover)
function thumbPatch(post, m){
  const first = ((m.children && m.children.data) || [])[0] || {};
  const url = m.thumbnail_url || (m.media_type !== "VIDEO" && m.media_url) || first.thumbnail_url || first.media_url || m.media_url;
  if (!url) return {};
  const at = Date.parse(post.igThumbAt || 0) || 0;
  if (post.igThumb && Date.now() - at < THUMB_REFRESH_DAYS * 864e5) return {};
  return {igThumb:url, igThumbAt:new Date().toISOString()};
}

/* ---------- Meta ---------- */
// Instagram tokens last 60 days; renew once a week so it never runs out (needs the token to be at least a day old)
function renewToken(){
  const token = P.getProperty("IG_TOKEN");
  if (!isIgToken(token)) return token;          // a never-expiring Page token: nothing to renew
  const last = +(P.getProperty("IG_TOKEN_RENEWED") || 0);
  if (Date.now() - last < 7 * 864e5) return token;
  const res = UrlFetchApp.fetch(`https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token=${encodeURIComponent(token)}`, {muteHttpExceptions:true});
  const body = JSON.parse(res.getContentText() || "{}");
  if (body.access_token){ P.setProperty("IG_TOKEN", body.access_token); P.setProperty("IG_TOKEN_RENEWED", String(Date.now())); return body.access_token; }
  if (!last) P.setProperty("IG_TOKEN_RENEWED", String(Date.now()));   // a brand-new token can't be renewed yet: try again next week
  return token;
}
// the Instagram account to read: "me" with an Instagram token; with a Page token, the account linked to that Page
function igUserId(token){
  if (P.getProperty("IG_USER_ID")) return P.getProperty("IG_USER_ID").trim();
  if (isIgToken(token)) return "me";
  const cached = P.getProperty("IG_USER_ID_FOUND");
  if (cached) return cached;
  let id;
  try {   // a Page token: "me" is the Page
    const me = graph("/me", {fields:"name,instagram_business_account"}, token);
    id = me.instagram_business_account && me.instagram_business_account.id;
  } catch (e) {}
  if (!id){   // a system user token: look through the Pages assigned to it
    const pages = graph("/me/accounts", {fields:"name,instagram_business_account", limit:100}, token).data || [];
    const hit = pages.find(p => p.instagram_business_account);
    id = hit && hit.instagram_business_account.id;
  }
  if (!id) throw new Error("Couldn't find an Instagram account through this token. Give the system user the FIESTA Page and Instagram account (full control), or set IG_USER_ID in Script Properties.");
  P.setProperty("IG_USER_ID_FOUND", id);
  Logger.log("Instagram account ID: " + id);
  return id;
}
function graph(path, params, token){
  const q = Object.keys(params).map(k => `${k}=${encodeURIComponent(params[k])}`).join("&");
  const res = UrlFetchApp.fetch(`${GRAPH(token)}${path}?${q}&access_token=${encodeURIComponent(token)}`, {muteHttpExceptions:true});
  const body = JSON.parse(res.getContentText());
  if (body.error) throw new Error(`Meta: ${body.error.message}`);
  return body;
}
// metric names differ by post type and change over time; ask for what's useful and keep whatever comes back
function insights(m, token){
  const out = {};
  for (const metric of ["views","shares","saved","reach"]){
    try{ const r = graph(`/${m.id}/insights`, {metric}, token); const v = r.data && r.data[0] && r.data[0].values && r.data[0].values[0]; if (v) out[metric] = v.value; }
    catch(e){ /* not available for this post type */ }
  }
  return out;
}
function commenters(mediaId, token){
  try{ return (graph(`/${mediaId}/comments`, {fields:"username", limit:100}, token).data || []).map(c => c.username).filter(Boolean); }
  catch(e){ return null; }
}

/* ---------- Firestore (REST, as the account running the script) ---------- */
function fsFetch(url, method, body){
  const res = UrlFetchApp.fetch(url, {method, contentType:"application/json", payload:body ? JSON.stringify(body) : undefined, muteHttpExceptions:true,
    headers:{Authorization:"Bearer " + ScriptApp.getOAuthToken()}});
  if (res.getResponseCode() >= 300) throw new Error(`Firestore ${res.getResponseCode()}: ${res.getContentText().slice(0, 300)}`);
  return JSON.parse(res.getContentText() || "{}");
}
function listContent(){
  const out = []; let token = "";
  do {
    const r = fsFetch(`${DOCS}/content?pageSize=300${token ? "&pageToken=" + token : ""}`, "get");
    for (const d of r.documents || []) out.push({id:d.name.split("/").pop(), ...fromFields(d.fields || {})});
    token = r.nextPageToken || "";
  } while (token);
  return out;
}
function create(id, data){ fsFetch(`${DOCS}/content?documentId=${encodeURIComponent(id)}`, "post", {fields:toFields(data)}); }
// patch keys are dotted field paths ("perf.Instagram.views"); only those fields change
function update(id, patch){
  const nested = {};
  for (const path in patch){ const parts = path.split("."); let o = nested; parts.slice(0, -1).forEach(p => { o = o[p] = o[p] || {}; }); o[parts[parts.length - 1]] = patch[path]; }
  const mask = Object.keys(patch).map(p => "updateMask.fieldPaths=" + encodeURIComponent(p)).join("&");
  fsFetch(`${DOCS}/content/${encodeURIComponent(id)}?${mask}&currentDocument.exists=true`, "patch", {fields:toFields(nested)});
}
function toValue(v){
  if (v === null || v === undefined) return {nullValue:null};
  if (Array.isArray(v)) return {arrayValue:{values:v.map(toValue)}};
  if (typeof v === "object") return {mapValue:{fields:toFields(v)}};
  if (typeof v === "boolean") return {booleanValue:v};
  if (typeof v === "number") return Number.isInteger(v) ? {integerValue:String(v)} : {doubleValue:v};
  return {stringValue:String(v)};
}
function toFields(o){ const f = {}; for (const k in o) f[k] = toValue(o[k]); return f; }
function fromValue(v){
  if ("stringValue" in v) return v.stringValue; if ("integerValue" in v) return +v.integerValue; if ("doubleValue" in v) return v.doubleValue;
  if ("booleanValue" in v) return v.booleanValue; if ("mapValue" in v) return fromFields(v.mapValue.fields || {});
  if ("arrayValue" in v) return (v.arrayValue.values || []).map(fromValue); if ("timestampValue" in v) return v.timestampValue; return null;
}
function fromFields(f){ const o = {}; for (const k in f) o[k] = fromValue(f[k]); return o; }
