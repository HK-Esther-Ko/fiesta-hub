// Content calendar: Month to skim the whole month (posts, team meetings, events), Week and List to work on the
// coming week with each post's picture, full title, channels, time and state. Every view opens the same card (js/post.js).
import { S, db, h, icon, isAdmin, registerView, renderMain, setView, ymd, parse, pad, today, addDays, daysUntil, fmt, fmtShort, monthName, firstOfMonth,
  BRANDS, PLATFORMS, statusLabel, normItem, posts, isDone, isLate, ownersFor, OWNER_RULES, statusPill, datePill, whereText, platformIcons,
  allEvents, meetingsBetween, nameOf, firstName, teamById, toast, dbErr, openDrawer, closeDrawer, field, input, select, initials,
  CH_LABEL, chOf, chDays } from "./core.js";
import { openMeeting } from "./meeting.js";
import { openItem, openNewPost, openPlanWeek, chPill, thumb, timeText, mondayOf } from "./post.js";
export { openItem };

const visible = () => posts().filter(c => !S.brandOff.has(c.brand) && c.platforms.some(p => !S.platformOff.has(p)));
// a post's entries, one per day it goes out, keeping only the channels the filters show
const entries = list => list.flatMap(chDays).map(e => ({...e, plats:e.plats.filter(p => !S.platformOff.has(p))})).filter(e => e.plats.length);
const ownerTag = c => ownersFor(c).map(id => initials(nameOf(id))).join(" + ");
const ST_ORDER = ["planned","finish","scheduled","published"];
const entryState = e => e.plats.map(p => chOf(e.c, p).state).sort((a, b) => ST_ORDER.indexOf(a) - ST_ORDER.indexOf(b))[0];
const entryTime = e => e.plats.map(p => chOf(e.c, p).time).filter(Boolean).sort()[0] || "";
const byTime = (a, b) => (a.plats[0] === "Newsletter" ? -1 : 0) - (b.plats[0] === "Newsletter" ? -1 : 0) || (entryTime(a) || "99").localeCompare(entryTime(b) || "99");

function filters(){
  const tog = (set, k, label, c, ic) => h("button",{class:"fchip", type:"button", style:c ? `--c:${c}` : null, "aria-pressed":String(!set.has(k)),
    onclick:() => { set.has(k) ? set.delete(k) : set.add(k); renderMain(); }}, ic ? icon(ic, 14) : h("i",{class:"fdot"}), label);
  return h("div",{class:"filters"},
    h("div",{class:"fgroup"}, h("span",{class:"flabel"},"Brand"), ...Object.entries(BRANDS).map(([k, B]) => tog(S.brandOff, k, B.label, B.c))),
    h("div",{class:"fgroup"}, h("span",{class:"flabel"},"Channel"), ...Object.entries(PLATFORMS).map(([k, P]) => tog(S.platformOff, k, P.label, null, P.icon))));
}

/* ---------- the period being looked at, shared by every view ---------- */
export const calView = () => ["month","week","list"].includes(S.calView) ? S.calView : "month";
const anchor = () => S.calDay || today();
function setAnchor(d){ S.calDay = d; S.month = firstOfMonth(parse(d)); renderMain(); }
function switchView(v){
  const cur = calView(), a = anchor();
  // Month → Week: today if it's in the month on screen, else the month's first week
  if (cur === "month" && v !== "month"){ const m = ymd(S.month).slice(0, 7); S.calDay = today().slice(0, 7) === m ? today() : `${m}-01`; }
  S.calView = v; S.month = firstOfMonth(parse(S.calDay || a)); renderMain();
}

/* ---------- Month ---------- */
function monthChip(e){
  const c = e.c, st = entryState(e), t = entryTime(e);
  return h("button",{class:`mc cs-b-${st}` + (e.plats[0] === "Newsletter" ? " nl" : "") + (isLate(c) && st === "planned" ? " late" : ""), type:"button", style:`--c:${BRANDS[c.brand].c}`,
    title:`${c.title} · ${e.plats.map(p => `${p}: ${CH_LABEL[chOf(c, p).state]}`).join(" · ")}${t ? " · " + timeText(t) : ""}`, onclick:ev => { ev.stopPropagation(); openItem(c.id); }},
    (c.media || []).length || c.cover ? thumb(c, "xs") : null,
    h("span",{class:"mc-ic"}, ...e.plats.map(p => icon(PLATFORMS[p].icon, 11))), h("span",{class:"mc-t"}, c.title), h("i",{class:"mc-dot cs-" + st}));
}
function monthView(items){
  const m = S.month, y = m.getFullYear(), mo = m.getMonth();
  const start = new Date(y, mo, 1 - m.getDay()), byDay = {}, evDay = {};
  for (const e of entries(items)) (byDay[e.date] ||= []).push(e);
  for (const k in byDay) byDay[k].sort(byTime);
  for (const e of allEvents()) if (!S.brandOff.has(e.brand)) (evDay[e.date] ||= []).push(e);
  const meet = new Set(meetingsBetween(ymd(start), ymd(addDays(start, 41))));
  const weeks = Math.ceil((m.getDay() + new Date(y, mo + 1, 0).getDate()) / 7);
  const cells = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"].map(d => h("div",{class:"dow"}, d));
  for (let i = 0; i < weeks * 7; i++){
    const d = addDays(start, i), key = ymd(d);
    // clicking a day's empty space plans a post on it (admins)
    cells.push(h("div",{class:"day" + (d.getMonth() !== mo ? " out" : "") + (key === today() ? " today" : "") + (isAdmin() ? " can-add" : ""),
      onclick:isAdmin() ? ev => { if (ev.target === ev.currentTarget || ev.target.classList.contains("d-top")) openNewPost(key); } : null},
      h("div",{class:"d-top"}, h("button",{class:"dnum", type:"button", title:"Open this week", onclick:ev => { ev.stopPropagation(); S.calView = "week"; setAnchor(key); }}, d.getDate()),
        isAdmin() ? h("button",{class:"d-add", type:"button", "aria-label":`Plan a post on ${fmt(key)}`, title:"Plan a post on this day", onclick:ev => { ev.stopPropagation(); openNewPost(key); }},"+") : null),
      meet.has(key) ? h("button",{class:"evt meet", type:"button", title:"Media team meeting" + (S.meetCfg?.time ? " · " + S.meetCfg.time : ""), onclick:ev => { ev.stopPropagation(); openMeeting(key); }},
        h("span",{class:"evt-k"},"Meeting"), S.meetCfg?.time || "Media team") : null,
      ...(evDay[key] || []).map(e => h("div",{class:"evt", style:`--c:${(BRANDS[e.brand] || {}).c || "var(--muted)"}`}, h("span",{class:"evt-k"},"Event"), e.name)),
      ...(byDay[key] || []).map(monthChip)));
  }
  return h("div",{class:"card cal-wrap"}, h("div",{class:"cal"}, cells));
}

/* ---------- Week (board) and List ---------- */
const weekOf = d => { const mon = parse(mondayOf(d)); return [...Array(7)].map((_, i) => ymd(addDays(mon, i))); };
function weekCardEl(e){
  const c = e.c;
  return h("button",{class:"wk-card cs-b-" + entryState(e), type:"button", style:`--c:${BRANDS[c.brand].c}`, onclick:() => openItem(c.id)},
    thumb(c, "md"),
    h("span",{class:"wk-t"}, c.title),
    h("span",{class:"wk-ch"}, ...e.plats.map(p => chPill(c, p, true))));
}
function weekView(items){
  const days = weekOf(anchor()), es = entries(items), meet = new Set(meetingsBetween(days[0], days[6])), evs = allEvents().filter(e => !S.brandOff.has(e.brand));
  return h("div",{class:"wk"}, ...days.map(d => {
    const list = es.filter(e => e.date === d).sort(byTime);
    return h("div",{class:"wk-day" + (d === today() ? " today" : d < today() ? " past" : "")},
      h("div",{class:"wk-h"}, h("span",{class:"wa-d"}, parse(d).toLocaleDateString("en-US",{weekday:"short"})), h("span",{class:"wa-n"}, parse(d).getDate()),
        d === today() ? h("span",{class:"wa-today"},"Today") : null,
        isAdmin() ? h("button",{class:"d-add on", type:"button", "aria-label":`Plan a post on ${fmt(d)}`, title:"Plan a post on this day", onclick:() => openNewPost(d)},"+") : null),
      meet.has(d) ? h("button",{class:"wa-ev meet", type:"button", onclick:() => openMeeting(d)}, icon("video", 13), h("span",{}, "Media team meeting", S.meetCfg?.time ? h("small",{}, S.meetCfg.time) : null)) : null,
      ...evs.filter(e => e.date === d).map(e => h("div",{class:"wa-ev", style:`--c:${(BRANDS[e.brand] || {}).c || "var(--muted)"}`}, e.name)),
      ...list.map(weekCardEl),
      !list.length ? h("div",{class:"wa-empty"},"Nothing planned") : null);
  }));
}
function listView(items){
  const days = weekOf(anchor()), es = entries(items);
  const meet = new Set(meetingsBetween(days[0], days[6])), evs = allEvents().filter(e => !S.brandOff.has(e.brand));
  return h("div",{class:"card lv"}, ...days.map(d => {
    const list = es.filter(e => e.date === d).sort(byTime), dayEvs = evs.filter(e => e.date === d);
    return h("div",{class:"lv-day" + (d === today() ? " today" : "")},
      h("div",{class:"lv-h"}, h("b",{}, parse(d).toLocaleDateString("en-US",{weekday:"long", month:"short", day:"numeric"})),
        meet.has(d) ? h("button",{class:"pill", type:"button", onclick:() => openMeeting(d)}, "Media team meeting" + (S.meetCfg?.time ? " · " + S.meetCfg.time : "")) : null,
        ...dayEvs.map(e => h("span",{class:"pill", style:`color:${(BRANDS[e.brand] || {}).c || "var(--muted)"}`}, "Event · " + e.name)),
        isAdmin() ? h("button",{class:"link lv-add", type:"button", onclick:() => openNewPost(d)},"+ Plan a post") : null),
      ...list.map(e => h("button",{class:"lv-row", type:"button", style:`--c:${BRANDS[e.c.brand].c}`, onclick:() => openItem(e.c.id)},
        thumb(e.c, "sm"),
        h("span",{class:"lv-main"}, h("span",{class:"lv-t"}, e.c.title), h("span",{class:"small muted"}, `${e.c.brand} · ${e.plats.map(p => p === "Newsletter" ? p : `${p} ${e.c.formats[p]}`).join(" + ")}`)),
        h("span",{class:"lv-ch"}, ...e.plats.map(p => chPill(e.c, p, true))),
        h("span",{class:"lv-o", title:ownersFor(e.c).map(nameOf).join(", ")}, ownerTag(e.c)))),
      !list.length ? h("div",{class:"lv-empty"},"Nothing planned") : null);
  }));
}

function viewCalendar(){
  const v = calView(), items = visible();
  if (v === "month" && S.calDay && ymd(S.month).slice(0, 7) !== S.calDay.slice(0, 7)) S.calDay = "";
  const m = S.month, y = m.getFullYear(), mo = m.getMonth(), days = weekOf(anchor());
  const thisMon = mondayOf(today()), nextMon = ymd(addDays(parse(thisMon), 7)), wkMon = days[0];
  const title = v === "month" ? m.toLocaleDateString("en-US",{month:"long", year:"numeric"})
    : `${wkMon === thisMon ? "This week" : wkMon === nextMon ? "Next week" : "Week of " + fmtShort(wkMon)} · ${fmtShort(days[0])} – ${fmtShort(days[6])}`;
  const step = n => v === "month" ? () => { S.month = new Date(y, mo + n, 1); S.calDay = ""; renderMain(); } : () => setAnchor(ymd(addDays(parse(anchor()), 7 * n)));
  const seg = h("div",{class:"seg view-seg", role:"group", "aria-label":"View"}, ...[["month","Month"],["week","Week"],["list","List"]].map(([k, l]) =>
    h("button",{type:"button", "aria-pressed":String(v === k), onclick:() => switchView(k)}, l)));
  // counts for what's on screen
  const range = v === "month" ? e => e.date.slice(0, 7) === `${y}-${pad(mo + 1)}` : e => e.date >= days[0] && e.date <= days[6];
  const shown = entries(items).filter(range), late = shown.filter(e => isLate(e.c) && entryState(e) === "planned" && e.date < today()).length;
  return [
    h("div",{class:"page-h cal-head"},
      h("div",{class:"cal-nav"}, h("h2",{}, title),
        h("div",{class:"seg"},
          h("button",{type:"button", "aria-label":v === "month" ? "Previous month" : "Previous week", onclick:step(-1)},"‹"),
          h("button",{type:"button", onclick:() => { S.month = firstOfMonth(new Date()); setAnchor(today()); }},"Today"),
          h("button",{type:"button", "aria-label":v === "month" ? "Next month" : "Next week", onclick:step(1)},"›")),
        v !== "month" && wkMon !== nextMon ? h("button",{class:"btn sm", type:"button", onclick:() => setAnchor(nextMon)},"Next week →") : null),
      h("div",{class:"row tight"}, seg,
        isAdmin() ? h("button",{class:"btn", type:"button", onclick:() => openPlanWeek(openPlanner)},"Plan next week") : null,
        isAdmin() ? h("button",{class:"btn primary", type:"button", onclick:() => openNewPost(v === "month" ? "" : anchor() < today() ? today() : anchor())}, "+ New post") : null)),
    filters(),
    h("div",{class:"st-sum"}, ...ST_ORDER.map(k => h("span",{class:"cs cs-" + k}, `${CH_LABEL[k]} · ${shown.filter(e => entryState(e) === k).length}`)),
      late ? h("span",{class:"cs cs-late"}, `${late} past date, not up`) : null,
      h("span",{class:"small muted"}, v === "month" ? "Click a day to plan a post" : "Planned posts never go out by themselves")),
    v === "month" ? monthView(items) : v === "week" ? weekView(items) : listView(items),
    ...(v === "month" ? upcomingSections(items) : [])
  ];
}

/* ---------- Home's week strip and lists (unchanged look) ---------- */
export const weekDays = off => { const t0 = addDays(parse(today()), 7 * (off || 0)), mon = addDays(t0, -((t0.getDay() + 6) % 7)); return [...Array(7)].map((_, i) => ymd(addDays(mon, i))); };
export function weekAgenda(list, off){
  const days = weekDays(off), meet = new Set(meetingsBetween(days[0], days[6])), evs = allEvents().filter(e => !S.brandOff.has(e.brand));
  return h("div",{class:"wa"}, ...days.map(d => {
    const items = list.filter(c => c.publishDate === d).sort((a, b) => (a.platform === "Newsletter" ? -1 : 0) - (b.platform === "Newsletter" ? -1 : 0));
    const dayEvs = evs.filter(e => e.date === d);
    return h("div",{class:"wa-day" + (d === today() ? " today" : d < today() ? " past" : "")},
      h("div",{class:"wa-h"}, h("span",{class:"wa-d"}, parse(d).toLocaleDateString("en-US",{weekday:"short"})), h("span",{class:"wa-n"}, parse(d).getDate()),
        d === today() ? h("span",{class:"wa-today"},"Today") : null),
      h("div",{class:"wa-items"},
        meet.has(d) ? h("button",{class:"wa-ev meet", type:"button", onclick:() => openMeeting(d)}, icon("video", 13), h("span",{}, "Media team meeting", S.meetCfg?.time ? h("small",{}, S.meetCfg.time) : null)) : null,
        ...dayEvs.map(e => h("div",{class:"wa-ev", style:`--c:${(BRANDS[e.brand] || {}).c || "var(--muted)"}`}, e.name)),
        ...items.map(c => { const st = isLate(c) ? "Past date" : statusLabel(c.status);
          return h("button",{class:`wa-post st-${c.status}` + (c.platform === "Newsletter" ? " nl" : "") + (isLate(c) ? " late" : ""), type:"button", style:`--c:${BRANDS[c.brand].c}`,
            title:`${c.title} · ${whereText(c)} · ${st}`, onclick:() => openItem(c.id)},
            h("span",{class:"wa-top"}, ...platformIcons(c, 13), h("i",{class:"wa-dot", "aria-hidden":"true"}), h("span",{class:"sr"}, st)),
            h("span",{class:"wa-t"}, c.title)); }),
        !items.length && !meet.has(d) && !dayEvs.length ? h("div",{class:"wa-empty"},"Nothing planned") : null));
  }));
}
export function itemRow(c){
  return h("button",{class:"item", type:"button", onclick:() => openItem(c.id)},
    h("span",{class:"pf", style:`--c:${BRANDS[c.brand].c}`}, icon(PLATFORMS[c.platform].icon, 16)),
    h("div",{class:"item-b"}, h("div",{class:"t"}, c.title), h("div",{class:"meta"}, `${c.brand} · ${whereText(c)}${c.publishDate ? " · " + fmtShort(c.publishDate) : ""} · ${ownersFor(c).map(firstName).join(", ")}`)),
    h("div",{class:"when"}, h("span",{class:"row tight"}, ...c.platforms.map(p => chPill(c, p, true))), datePill(c)));
}
function upcomingSections(items){
  const open = items.filter(c => !isDone(c) && c.publishDate).sort((a, b) => a.publishDate.localeCompare(b.publishDate));
  const past = open.filter(c => daysUntil(c.publishDate) < 0), week = open.filter(c => { const n = daysUntil(c.publishDate); return n >= 0 && n <= 7; });
  const later = open.filter(c => daysUntil(c.publishDate) > 7);
  return [
    h("div",{class:"sec-h", id:"upcoming"}, h("h3",{},"Coming up"), h("span",{class:"muted small"},"Posts that aren't up yet, by date")),
    h("div",{class:"dl-grid"},
      h("div",{class:"card"}, h("div",{class:"card-h"}, h("h3",{}, "Date passed, not up yet"), h("span",{class:"count bad"}, past.length)), h("div",{class:"list"}, ...(past.length ? past.map(itemRow) : [h("div",{class:"empty"},"Nothing behind.")]))),
      h("div",{class:"card"}, h("div",{class:"card-h"}, h("h3",{}, "Next 7 days"), h("span",{class:"count"}, week.length)), h("div",{class:"list"}, ...(week.length ? week.map(itemRow) : [h("div",{class:"empty"},"Nothing going up this week.")])))),
    later.length ? h("details",{class:"card fold"}, h("summary",{}, `Later · ${later.length}`), h("div",{class:"list"}, ...later.map(itemRow))) : null
  ];
}

/* ---------- plan a month ---------- */
// Counts change every month, so the planner spreads them out instead of using fixed weekdays:
// spotlights (1 per pitcher) and interview reels are spaced evenly across weekdays until the day before
// the next FIESTA; WINs go out once a week; promotions, recaps and newsletters sit on their usual dates.
const GROUP = {spotlight:"Founder Spotlight", interview:"Interview reel", wins:"Founder WINs", recap:"Recap", promo:"Promotion",
  focus:"FIESTA FOCUS", fhInterview:"FoundHERs interview", fhPromo:"FoundHERs promotion", fhCarousel:"Gathering carousel", herald:"FoundHERs HERald"};
// pick `count` dates spread evenly over `days`, preferring days with fewer Instagram posts already
function spread(days, count, load){
  const out = [];
  if (!count || !days.length) return out;
  for (let k = 0; k < count; k++){
    const target = count === 1 ? Math.floor(days.length / 2) : Math.round(k * (days.length - 1) / (count - 1));
    let pick = null;
    for (let cap = 1; cap <= 4 && !pick; cap++)
      for (let off = 0; off < days.length && !pick; off++)
        for (const i of off ? [target + off, target - off] : [target]){
          if (i < 0 || i >= days.length) continue;
          const key = ymd(days[i]);
          if ((load[key] || 0) < cap && !out.includes(key)){ pick = key; break; }
        }
    pick ||= ymd(days[target]);
    out.push(pick); load[pick] = (load[pick] || 0) + 1;
  }
  return out.sort();
}
function buildPlan({nSpot, nInt, winsDay, names, start, end, nextEvent, eventDate, fhDate, fhN}){
  const out = [], load = {};
  const add = (group, brand, platform, format, d, title, type) => {
    const key = typeof d === "string" ? d : ymd(d);
    if (platform === "Instagram") load[key] = (load[key] || 0) + 1;
    out.push({group, brand, platform, format, type, publishDate:key, title});
  };
  const s = parse(start), e = parse(end);
  const range = (a, b) => { const r = []; for (let d = a; d <= b; d = addDays(d, 1)) r.push(d); return r; };
  const win = range(s, e);
  // founder posts must be out before the next FIESTA
  const lastFounderDay = nextEvent ? addDays(parse(nextEvent), -1) : e;
  const weekdays = range(s, lastFounderDay).filter(d => d.getDay() >= 1 && d.getDay() <= 5);
  // fixed-date posts first, so the spread can work around them
  const sat = win.find(d => d.getDay() === 6);
  if (sat) add("recap","FIESTA","Instagram","Reel", sat, `${monthName(eventDate)} FIESTA Recap`, "Event recap");
  let w = 0;
  for (const d of win) if (d.getDay() === winsDay){ w++; add("wins","FIESTA","Instagram","Carousel", d, `Founder WINs #${w}`, "Founder WINs"); }
  for (const d of win){
    const nth = Math.ceil(d.getDate() / 7);
    if (d.getDay() === 2 && (nth === 2 || nth === 4)) add("focus","FIESTA","Newsletter","Newsletter", d, "FIESTA FOCUS", "Newsletter");
    if (d.getDay() === 5 && nth === 1) add("herald","FoundHERs","Newsletter","Newsletter", d, "FoundHERs HERald", "Newsletter");
  }
  if (nextEvent){
    const ne = parse(nextEvent), mn = monthName(nextEvent);
    for (const [o, ti, fm] of [[-12, `${mn} FIESTA Promotion`, "Carousel"], [-5, `${mn} FIESTA Reminder`, "Story"], [-2, "Final FIESTA Reminder", "Story"]]){
      const d = addDays(ne, o); if (d >= s) add("promo","FIESTA","Instagram", fm, d, ti, "Promotion");
    }
  }
  if (fhDate){
    const G = parse(fhDate), mn = monthName(fhDate);
    const fh = (o, group, fm, title, type) => { const d = addDays(G, o); if (d >= s && d <= e) add(group, "FoundHERs", "Instagram", fm, d, title, type); };
    fh(-6, "fhPromo", "Carousel", `${mn} Gathering Promotion`, "Promotion");
    fh(0, "recap", "Reel", `${mn} Gathering Recap`, "Event recap");
    fh(6, "fhCarousel", "Carousel", "Gathering Carousel #1", "Gathering carousel");
    fh(13, "fhCarousel", "Carousel", "Gathering Carousel #2", "Gathering carousel");
  }
  const tag = k => names[k] ? `: ${names[k]}` : "";
  // spotlights and interview reels share one even spread, interleaved in proportion (S I S S I …)
  const total = nSpot + nInt, kinds = [];
  for (let i = 0, sp = 0, iv = 0; i < total; i++){
    if (iv >= nInt || (sp < nSpot && (sp + 1) / nSpot <= (iv + 1) / nInt)) kinds.push("s" + sp++); else kinds.push("i" + iv++);
  }
  spread(weekdays, total, load).forEach((d, i) => {
    const k = +kinds[i].slice(1);
    if (kinds[i][0] === "s") add("spotlight","FIESTA","Instagram","Carousel", d, `Founder Spotlight #${k + 1}${tag(k)}`, "Founder Spotlight");
    else add("interview","FIESTA","Instagram","Reel", d, `Founder Interview #${k + 1}${tag(k)}`, "Interview reel");
  });
  spread(win.filter(d => d.getDay() >= 1 && d.getDay() <= 5), fhN, load).forEach((d, k) => add("fhInterview","FoundHERs","Instagram","Reel", d, `FoundHERs Founder Interview #${k + 1}`, "Interview reel"));
  return out.sort((a, b) => a.publishDate.localeCompare(b.publishDate));
}
function openPlanner(){
  const evs = allEvents(), fiestas = evs.filter(e => e.seriesId === "fiesta").sort((a, b) => a.date.localeCompare(b.date));
  if (!fiestas.length){ toast("The FIESTA schedule isn't set up yet."); return; }
  const fhs = evs.filter(e => e.seriesId === "foundhers").sort((a, b) => a.date.localeCompare(b.date));
  const pick = fiestas.filter(e => e.date <= today()).pop() || fiestas[0];
  const evSel = select("pl-event", fiestas.map(e => [e.id, `FIESTA · ${fmt(e.date)}`]), pick.id);
  const nSel = select("pl-n", [8,9,10,11,12,13,14,15].map(x => [String(x), `${x} founders → ${x} spotlights`]), "12");
  const intSel = select("pl-int", [4,5,6,7,8,9,10,11,12,13,14,15].map(x => [String(x), `${x} reels`]), "8");
  const winsSel = select("pl-wins", [["1","Monday"],["2","Tuesday"],["3","Wednesday"],["4","Thursday"],["5","Friday"]], "2");
  const fhNSel = select("pl-fhn", [0,1,2,3,4].map(x => [String(x), `${x} reels`]), "2");
  const nextIn = input("pl-next", "", {type:"date"}), fhIn = input("pl-fh", "", {type:"date"});
  const startIn = input("pl-start", "", {type:"date"}), endIn = input("pl-end", "", {type:"date"});
  const msg = h("div",{class:"cmp-status"}), out = h("div",{class:"preview"});
  const load = () => {
    const ev = fiestas.find(e => e.id === evSel.value), next = fiestas.find(e => e.date > ev.date);
    nextIn.value = next ? next.date : ""; startIn.value = ymd(addDays(parse(ev.date), 1));
    endIn.value = next ? ymd(addDays(parse(next.date), -1)) : ymd(addDays(parse(ev.date), 28));
    fhIn.value = (fhs.find(e => e.date >= startIn.value) || {}).date || ""; out.replaceChildren();
  };
  evSel.onchange = load; load();
  const preview = h("button",{class:"btn primary", type:"button", onclick:() => {
    const ev = fiestas.find(e => e.id === evSel.value);
    if (!startIn.value || !endIn.value || endIn.value < startIn.value){ msg.textContent = "Check the dates: the end has to be after the start."; return; }
    const plan = buildPlan({nSpot:+nSel.value, nInt:+intSel.value, winsDay:+winsSel.value, names:[], start:startIn.value, end:endIn.value, nextEvent:nextIn.value,
      eventDate:ev.date, fhDate:fhIn.value, fhN:+fhNSel.value});
    const exists = new Set(S.content.map(c => c.publishDate + "|" + (c.title || "").toLowerCase()));
    const boxes = plan.map(p => { const cb = h("input",{type:"checkbox", "aria-label":"Include " + p.title}); cb.checked = !exists.has(p.publishDate + "|" + p.title.toLowerCase()); return cb; });
    const weeks = Math.max(1, Math.round((parse(endIn.value) - parse(startIn.value)) / (7 * 86400000)));
    const ig = plan.filter(p => p.platform === "Instagram").length;
    const create = h("button",{class:"btn primary", type:"button", onclick:async () => {
      const picks = plan.filter((_, i) => boxes[i].checked); if (!picks.length){ msg.textContent = "Nothing selected."; return; }
      create.disabled = true; msg.textContent = `Creating ${picks.length} posts…`;
      const now = new Date().toISOString();
      try{ for (const p of picks){ const {group, ...rest} = p; await db.collection("content").add({...rest, status:"todo", ownerIds:ownersFor(p), notes:"", driveUrl:"", postUrl:"", createdAt:now, updatedAt:now}); } }
      catch(e){ msg.textContent = dbErr(e); create.disabled = false; return; }
      const byOwner = {}; for (const p of picks) for (const o of ownersFor(p)) (byOwner[o] ||= []).push(p);
      if (S.meId){ try{ await db.collection("messages").add({thread:"general", text:Object.keys(byOwner).map(o => "@" + nameOf(o)).join(" ") + ` ${picks.length} posts are on the calendar for next month. Check yours and fix anything that's off.`, authorId:S.meId, mentions:Object.keys(byOwner), createdAt:now}); }catch(e){} }
      closeDrawer(); toast(`Created ${picks.length} posts.`); S.month = firstOfMonth(parse(picks[0].publishDate)); setView("calendar");
    }}, "Create posts");
    out.replaceChildren(
      h("div",{class:"small"}, h("b",{}, `${plan.length} posts`), ` · about ${(ig / weeks).toFixed(1)} Instagram posts a week · already-planned posts are unchecked`),
      h("div",{class:"plan-scroll"}, h("table",{class:"tbl"},
        h("thead",{}, h("tr",{}, h("th",{}), h("th",{},"Date"), h("th",{},"Post"), h("th",{},"Owner"))),
        h("tbody",{}, ...plan.map((p, i) => h("tr",{}, h("td",{}, boxes[i]), h("td",{class:"mono"}, `${parse(p.publishDate).toLocaleDateString("en-US",{weekday:"short"})} ${fmtShort(p.publishDate)}`),
          h("td",{}, h("div",{class:"row tight"}, h("span",{class:"pf sm", style:`--c:${BRANDS[p.brand].c}`}, icon(PLATFORMS[p.platform].icon, 12)), p.title), h("div",{class:"small muted"}, `${p.brand} · ${p.format} · ${GROUP[p.group]}`)),
          h("td",{}, ownersFor(p).map(firstName).join(", "))))))),
      h("div",{class:"d-actions"}, h("span",{class:"small muted"},"You can still move any post on the calendar afterwards."), create));
    msg.textContent = "";
  }}, "Preview plan");
  openDrawer("Plan a month", [
    h("p",{class:"muted", style:"margin:0"},"Enter this month's numbers and the planner spaces everything out for you: founder posts land 2–3 times a week and all go out before the next FIESTA."),
    h("div",{class:"form-sec"}, "FIESTA"),
    h("div",{class:"fields"}, field("Meetup the content is about", evSel, true), field("Founders who pitched", nSel), field("Founder interview reels", intSel),
      field("Founder WINs (once a week on)", winsSel), field("Next FIESTA (founder posts end the day before)", nextIn)),
    h("div",{class:"form-sec"}, "FoundHERs"),
    h("div",{class:"fields"}, field("Gathering date", fhIn), field("Interview reels", fhNSel)),
    h("div",{class:"form-sec"}, "Dates"),
    h("div",{class:"fields"}, field("Plan from", startIn), field("Plan until", endIn)),
    h("dl",{class:"facts"}, h("div",{class:"wide"}, h("dt",{},"Owners (set automatically)"),
      h("dd",{}, OWNER_RULES.map(([l,, ids]) => `${l} → ${ids.map(id => teamById(id)?.name || id).join(", ")}`).join("  ·  ")))),
    preview, msg, out
  ]);
}

registerView("calendar", viewCalendar);
