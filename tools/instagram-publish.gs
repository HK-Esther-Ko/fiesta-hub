// FIESTA Media Hub: hub → Instagram publisher (Google Apps Script, free).
// Lives in the SAME Apps Script project as instagram-sync.gs and uses its helpers (graph, update, listContent, …):
// add it as a second file there (+ → Script → name it "instagram-publish").
//
// Every minute it posts the Instagram cards someone pressed Schedule on, once their time has come.
// Safety rails:
//   • nothing goes out unless the admin switch in the hub is on (Firestore config/publish → instagram: true)
//   • only cards whose Instagram state is "scheduled" (someone pressed Schedule) and whose time has come
//   • the card is switched to "publishing" BEFORE anything is sent, so it can never go out twice
//   • on any error the card goes back to Planned with the reason, which the hub shows on the card
//   • PUBLISH_DRY_RUN = true in Script Properties → practice mode: logs what it would post, posts nothing
// The token (IG_TOKEN, same as the sync) needs Meta's publishing permission: instagram_content_publish
// (Facebook login) or instagram_business_content_publish (Instagram login). checkPublishing() tells you.

const PUBLISH_EVERY_MIN = 1;   // a quick look: only the switch and the scheduled cards are read, so it costs almost nothing

// run once by hand: checks the token can publish, then starts the 5-minute timer
function setupPublishing(){
  checkPublishing();
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === "publishDue").forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger("publishDue").timeBased().everyMinutes(PUBLISH_EVERY_MIN).create();
  Logger.log(`Publishing timer on: every ${PUBLISH_EVERY_MIN} minutes. Nothing goes out until the switch in the hub is on.`);
}
// stops the timer (the hub's switch does the same without touching the script)
function stopPublishing(){
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === "publishDue").forEach(t => ScriptApp.deleteTrigger(t));
  Logger.log("Publishing timer off.");
}
// can this token publish? (reads the account's publishing quota, which needs the publishing permission)
function checkPublishing(){
  const token = renewToken(), ig = igUserId(token);
  try{
    const r = graph(`/${ig}/content_publishing_limit`, {fields:"quota_usage,config"}, token);
    const d = (r.data || [])[0] || {};
    Logger.log(`OK: this token can publish. Used ${d.quota_usage ?? 0} of ${(d.config && d.config.quota_total) || 50} posts in the last 24 hours.`);
  }catch(e){
    throw new Error("This token can't publish yet (" + e.message + "). Make a new token with instagram_content_publish (Facebook login) or instagram_business_content_publish (Instagram login) and put it in IG_TOKEN.");
  }
}

function publishDue(){
  heartbeat();                                                // the hub shows "last checked … ago", so you can see it's running
  const cfg = readDoc("config/publish");
  if (!cfg || cfg.instagram !== true) return;                 // the switch in the hub is off
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(2000)) return;                            // a run is still going
  try{
    const due = scheduledCards().filter(p => {
      const x = p.ch && p.ch.Instagram;
      return x && x.state === "scheduled" && x.scheduledAt && Date.parse(x.scheduledAt) <= Date.now();
    });
    for (const p of due) publishOne(p);
  } finally { lock.releaseLock(); }
}

function publishOne(p){
  const now = () => new Date().toISOString();
  const x = p.ch.Instagram, fm = (p.formats && p.formats.Instagram) || p.format || "Photo";
  const dry = P.getProperty("PUBLISH_DRY_RUN") === "true";
  update(p.id, {"ch.Instagram.state":"publishing", "ch.Instagram.publishingAt":now(), updatedAt:now()});   // locked: never twice
  try{
    const media = (p.media || []).filter(m => m.url);
    if (!media.length) throw new Error("No photos or videos on the card.");
    const notHub = media.filter(m => m.src !== "upload");
    if (notHub.length) throw new Error("Drive links can't be posted directly. Upload the files to the card instead.");
    const token = renewToken(), ig = igUserId(token);
    const caption = x.caption || "";
    const tags = (x.tags || []).slice(0, 20), collabs = (x.collabs || []).slice(0, 3), alt = (x.alt || "").trim();
    const userTags = tags.length ? JSON.stringify(tags.map((u, i) => ({username:u, x:0.5, y:Math.min(0.9, 0.5 + i * 0.05)}))) : null;
    const plan = {format:fm, files:media.length, caption:caption.slice(0, 60), tags, collabs, alt:!!alt, firstComment:!!x.firstComment};
    if (dry){
      Logger.log(`PRACTICE (nothing posted): "${p.title}" → ${JSON.stringify(plan)}`);
      update(p.id, {"ch.Instagram.state":"planned", "ch.Instagram.scheduledAt":null, "ch.Instagram.publishNote":`Practice run ${now()}: would have posted ${media.length} file(s) as a ${fm}.`, updatedAt:now()});
      return;
    }

    let creation;
    if (fm === "Carousel"){
      if (media.length < 2 || media.length > 10) throw new Error("A carousel needs 2 to 10 files.");
      const kids = media.map((m, i) => container(ig, token, m.kind === "video"
        ? {media_type:"VIDEO", video_url:m.url, is_carousel_item:"true"}
        : clean({image_url:m.url, is_carousel_item:"true", user_tags:i === 0 ? userTags : null, alt_text:alt || null})));
      kids.forEach(id => waitReady(id, token));
      creation = container(ig, token, clean({media_type:"CAROUSEL", children:kids.join(","), caption, collaborators:collabs.length ? JSON.stringify(collabs) : null}));
    } else if (fm === "Reel"){
      const v = media.find(m => m.kind === "video");
      if (!v) throw new Error("A reel needs a video.");
      const cover = /^https:\/\/firebasestorage\.googleapis\.com\//.test(p.cover || "") ? p.cover : null;
      creation = container(ig, token, clean({media_type:"REELS", video_url:v.url, caption, share_to_feed:x.shareToFeed === false ? "false" : "true",
        collaborators:collabs.length ? JSON.stringify(collabs) : null, user_tags:userTags, cover_url:cover}));
    } else if (fm === "Story"){
      const m = media[0];
      creation = container(ig, token, m.kind === "video" ? {media_type:"STORIES", video_url:m.url} : {media_type:"STORIES", image_url:m.url});
    } else {
      const m = media[0];
      if (m.kind === "video") throw new Error("A photo post needs a picture. For a video, choose Reel.");
      creation = container(ig, token, clean({image_url:m.url, caption, user_tags:userTags, alt_text:alt || null, collaborators:collabs.length ? JSON.stringify(collabs) : null}));
    }
    waitReady(creation, token);
    const pub = graphPost(`/${ig}/media_publish`, {creation_id:creation}, token);
    const info = graph(`/${pub.id}`, {fields:"permalink,timestamp"}, token);
    let note = "";
    if (x.firstComment){
      try{ graphPost(`/${pub.id}/comments`, {message:x.firstComment}, token); }
      catch(e){ note = "Posted, but the first comment didn't go: " + e.message; }
    }
    const others = (p.platforms || []).filter(q => q !== "Instagram");
    const patch = {"ch.Instagram.state":"published", "ch.Instagram.link":info.permalink, "ch.Instagram.igMediaId":pub.id, "ch.Instagram.publishedAt":now(),
      "ch.Instagram.publishError":null, "ch.Instagram.publishNote":note || null, "postUrls.Instagram":info.permalink, updatedAt:now()};
    if (!others.length){ patch.status = "published"; patch.publishedAt = now(); patch.postUrl = info.permalink; }
    update(p.id, patch);
    Logger.log(`Posted "${p.title}" → ${info.permalink}`);
  }catch(e){
    Logger.log(`Couldn't post "${p.title}": ${e.message}`);
    update(p.id, {"ch.Instagram.state":"planned", "ch.Instagram.scheduledAt":null, "ch.Instagram.publishError":String(e.message).slice(0, 400), updatedAt:now()});
  }
}

/* ---------- Meta: containers ---------- */
// makes a media container; if Meta doesn't know a newer option (alt text, collaborators), it tries again without it
function container(ig, token, params){
  try{ return graphPost(`/${ig}/media`, params, token).id; }
  catch(e){
    const drop = ["alt_text", "collaborators"].filter(k => params[k] != null && new RegExp(k, "i").test(e.message));
    if (!drop.length) throw e;
    const p2 = {...params}; drop.forEach(k => delete p2[k]);
    Logger.log(`Meta didn't take ${drop.join(", ")}; posting without it.`);
    return graphPost(`/${ig}/media`, p2, token).id;
  }
}
// videos take Meta a while to process; pictures are usually ready at once
function waitReady(id, token){
  for (let i = 0; i < 40; i++){
    const s = graph(`/${id}`, {fields:"status_code,status"}, token);
    if (s.status_code === "FINISHED" || s.status_code === "PUBLISHED") return;
    if (s.status_code === "ERROR" || s.status_code === "EXPIRED") throw new Error("Instagram couldn't process a file: " + (s.status || s.status_code));
    Utilities.sleep(i < 5 ? 2000 : 6000);
  }
  throw new Error("Instagram took too long to process the files. Try again in a few minutes.");
}
function graphPost(path, params, token){
  const res = UrlFetchApp.fetch(`${GRAPH(token)}${path}`, {method:"post", payload:{...params, access_token:token}, muteHttpExceptions:true});
  const body = JSON.parse(res.getContentText() || "{}");
  if (body.error) throw new Error(`Meta: ${body.error.error_user_msg || body.error.message}`);
  return body;
}
const clean = o => { const r = {}; for (const k in o) if (o[k] != null) r[k] = o[k]; return r; };

/* ---------- Firestore ---------- */
// only the cards waiting to go up (one small query, not the whole calendar)
function scheduledCards(){
  const r = fsFetch(`${DOCS}:runQuery`, "post", {structuredQuery:{from:[{collectionId:"content"}],
    where:{fieldFilter:{field:{fieldPath:"ch.Instagram.state"}, op:"EQUAL", value:{stringValue:"scheduled"}}}}});
  return (Array.isArray(r) ? r : []).filter(x => x.document).map(x => ({id:x.document.name.split("/").pop(), ...fromFields(x.document.fields || {})}));
}
function heartbeat(){
  const f = {lastRun:{stringValue:new Date().toISOString()}};
  // every 30 minutes, also how many of Instagram's 24-hour posting allowance are used (the hub shows it on Access)
  if (new Date().getMinutes() % 30 === 0){
    try{
      const token = renewToken(), r = graph(`/${igUserId(token)}/content_publishing_limit`, {fields:"quota_usage,config"}, token), d = (r.data || [])[0] || {};
      f.igUsed = {integerValue:String(d.quota_usage || 0)}; f.igQuota = {integerValue:String((d.config && d.config.quota_total) || 100)};
    }catch(e){}
  }
  const mask = Object.keys(f).map(k => "updateMask.fieldPaths=" + k).join("&");
  try{ fsFetch(`${DOCS}/config/publisher?${mask}`, "patch", {fields:f}); }catch(e){}
}
function readDoc(path){
  try{ const d = fsFetch(`${DOCS}/${path}`, "get"); return fromFields(d.fields || {}); }
  catch(e){ return null; }
}
