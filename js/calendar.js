// Content calendar, three views that share one period and open the same post window (js/post.js):
// Month to skim (posts, team meetings, events), Week / List to work on a week, Instagram Grid to see the feed.
import { gShowWeek, gEventsOn, gTime } from "./gcal.js";
import { S, h, icon, isAdmin, registerView, renderMain, setView, ymd, parse, today, addDays, daysUntil, fmt, fmtShort, monthName, firstOfMonth,
  BRANDS, PLATFORMS, statusLabel, normItem, posts, isDone, isLate, ownersFor, OWNER_RULES, statusPill, datePill, whereText, platformIcons,
  allEvents, meetingsBetween, nameOf, firstName, teamById, toast, dbErr, openDrawer, closeDrawer, field, input, select, db,
  chOf, chLabel } from "./core.js";
import { openMeeting } from "./meeting.js";
import { openItem, openNewPost, openPlanWeek, openEvent, badge, thumb, timeText, mondayOf } from "./post.js";
export { openItem };
// a drawn chevron, centred in its button (the ‹ › characters sit low in most fonts)
const chev = d => { const n = "http://www.w3.org/2000/svg", svg = document.createElementNS(n, "svg"), path = document.createElementNS(n, "path");
  svg.setAttribute("viewBox", "0 0 24 24"); svg.setAttribute("width", "18"); svg.setAttribute("height", "18"); svg.setAttribute("aria-hidden", "true");
  path.setAttribute("d", d); path.setAttribute("fill", "none"); path.setAttribute("stroke", "currentColor"); path.setAttribute("stroke-width", "2.2");
  path.setAttribute("stroke-linecap", "round"); path.setAttribute("stroke-linejoin", "round"); svg.append(path); return svg; };

// one entry per post per channel, on that channel's date
const entries = () => posts().flatMap(c => c.platforms.map(p => ({c, p, x:chOf(c, p)}))).filter(e => e.x.date);
const byTime = (a, b) => (a.x.time || "99").localeCompare(b.x.time || "99") || a.c.title.localeCompare(b.c.title);

/* ---------- the period on screen, shared by every view ---------- */
export const calView = () => ({week:"list"})[S.calView] || (["month","list","grid"].includes(S.calView) ? S.calView : "month");
const anchor = () => S.calDay || today();
const go = d => { S.calDay = d; S.month = firstOfMonth(parse(d)); renderMain(); };

/* ---------- events and team meetings: a coloured bar, like an all-day event ---------- */
const evColor = e => (BRANDS[e.brand] || {}).c || "var(--accent)";
const evChip = e => h("button",{class:"mev", type:"button", style:`--c:${evColor(e)}`, title:[e.name, e.time, e.venue].filter(Boolean).join(" · "), onclick:() => openEvent(e)},
  icon("calendar", 11), h("span",{class:"mc-t"}, e.name));
const meetChip = d => h("button",{class:"mev meet", type:"button", title:"Team meeting" + (S.meetCfg?.time ? " · " + S.meetCfg.time : ""), onclick:() => openMeeting(d)},
  icon("team", 11), h("span",{class:"mc-t"}, "Team meeting"));
// the same in Week / List: an icon tile, the name, then time and place
const evRow = e => h("button",{class:"lv-row lv-ev", type:"button", style:`--c:${evColor(e)}`, onclick:() => openEvent(e)},
  h("span",{class:"ev-tile"}, icon("calendar", 18)),
  h("span",{class:"lv-main"}, h("span",{class:"lv-t"}, e.name), h("span",{class:"small muted"}, ["Event", e.time, e.venue].filter(Boolean).join(" · "))),
  h("span",{class:"lv-ch"}, h("span",{class:"cs ev-pill"},"Event")));
const meetRow = d => h("button",{class:"lv-row lv-ev meet", type:"button", onclick:() => openMeeting(d)},
  h("span",{class:"ev-tile"}, icon("team", 18)),
  h("span",{class:"lv-main"}, h("span",{class:"lv-t"}, "Team meeting"), h("span",{class:"small muted"}, ["Media team", S.meetCfg?.time].filter(Boolean).join(" · "))),
  h("span",{class:"lv-ch"}));

/* ---------- Month ---------- */
function monthView(list){
  const m = S.month, first = ymd(m), start = mondayOf(first), monthKey = first.slice(0, 7);
  const weeks = Math.ceil((Math.round((parse(first) - parse(start)) / 864e5) + new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate()) / 7);
  const days = [...Array(weeks * 7)].map((_, i) => ymd(addDays(parse(start), i)));
  const meet = new Set(meetingsBetween(days[0], days[days.length - 1])), evs = allEvents();
  return h("div",{class:"card mcal"},
    ...["Mon","Tue","Wed","Thu","Fri","Sat","Sun"].map(d => h("div",{class:"mcal-dow"}, d)),
    ...days.map(d => h("div",{class:"mcal-day" + (d.startsWith(monthKey) ? "" : " out") + (d === today() ? " today" : "")},
      h("div",{class:"mcal-top"}, isAdmin() ? h("button",{class:"link mcal-n", type:"button", title:"Add a post on this day", "aria-label":`Add a post on ${fmt(d)}`, onclick:() => openNewPost(d)}, parse(d).getDate())
        : h("span",{class:"mcal-n"}, parse(d).getDate()),
        isAdmin() ? h("button",{class:"mcal-add", type:"button", title:"Add a post on this day", "aria-label":`Add a post on ${fmt(d)}`, onclick:() => openNewPost(d)},"+") : null),
      ...evs.filter(e => e.date === d).map(evChip),
      meet.has(d) ? meetChip(d) : null,
      ...list.filter(e => e.x.date === d).sort(byTime).map(e => h("button",{class:"mc", type:"button", title:`${e.c.title} · ${e.p} · ${chLabel(e.p, e.x.state)}`, onclick:() => openItem(e.c.id, e.p)},
        thumb(e.c, "xs", e.p), h("span",{class:"mc-t"}, e.c.title), h("span",{class:"cs-dot cs-" + e.x.state, title:chLabel(e.p, e.x.state)}))),
      )));
}

/* ---------- Week / List ---------- */
function listView(list){
  const first = mondayOf(anchor()), days = [...Array(7)].map((_, i) => ymd(addDays(parse(first), i)));
  const meet = new Set(meetingsBetween(days[0], days[6])), evs = allEvents();
  return h("div",{class:"card lv"}, ...days.map(d => {
    const rows = list.filter(e => e.x.date === d).sort(byTime);
    const notes = [...evs.filter(e => e.date === d).map(evRow), meet.has(d) ? meetRow(d) : null].filter(Boolean);
    return h("section",{class:"lv-day" + (d === today() ? " today" : "")},
      h("div",{class:"lv-h"}, h("h4",{}, parse(d).toLocaleDateString("en-US",{weekday:"long", month:"short", day:"numeric"})),
        isAdmin() ? h("button",{class:"link lv-add", type:"button", onclick:() => openNewPost(d)},"+ Add post") : null),
      ...notes,
      ...rows.map(e => h("button",{class:"lv-row", type:"button", onclick:() => openItem(e.c.id, e.p)},
        thumb(e.c, "sm", e.p),
        h("span",{class:"lv-main"}, h("span",{class:"lv-t"}, e.c.title), h("span",{class:"small muted"}, [e.p, e.x.time ? timeText(e.x.time, e.x.tz) : ""].filter(Boolean).join(" · "))),
        h("span",{class:"lv-ch"}, badge(e.p, e.x.state)))),
      !rows.length && !notes.length ? h("div",{class:"lv-empty"},"No content planned") : null);
  }));
}

/* ---------- Instagram Grid ---------- */
// newest first, like the profile: what's up, plus planned posts that already have a picture
function gridView(list){
  const tiles = list.filter(e => e.p === "Instagram" && (e.x.state === "published" || (e.c.media || []).length || e.c.cover || e.c.igThumb)).sort((a, b) => b.x.date.localeCompare(a.x.date));
  if (!tiles.length) return h("div",{class:"card lv-empty pad"},"Nothing to show yet. Instagram posts appear here once they're up or have files.");
  return h("div",{class:"igrid"}, ...tiles.map(e => h("button",{class:"card igrid-tile" + (e.x.state === "published" ? "" : " planned"), type:"button", onclick:() => openItem(e.c.id, "Instagram")},
    thumb(e.c, "md", "Instagram"), h("span",{class:"igrid-cap"}, h("span",{class:"igrid-t"}, e.c.title), badge("Instagram", e.x.state)))));
}

function viewCalendar(){
  const v = calView(), list = entries();
  if (v !== "month" && !S.calDay) S.calDay = today();
  const first = mondayOf(anchor()), last = ymd(addDays(parse(first), 6));
  const period = v === "month" ? S.month.toLocaleDateString("en-US",{month:"long", year:"numeric"}) : v === "grid" ? "Instagram feed preview"
    : `${fmtShort(first)} – ${fmtShort(last)}, ${last.slice(0, 4)}`;
  const move = n => () => {
    if (v === "month"){ S.month = new Date(S.month.getFullYear(), S.month.getMonth() + n, 1); S.calDay = ""; renderMain(); return; }
    if (v === "grid") S.calView = "list";
    go(ymd(addDays(parse(first), 7 * n)));
  };
  const views = h("div",{class:"seg view-seg", role:"group", "aria-label":"Calendar view"}, ...[["month","Month"],["list","Week / List"],["grid","Instagram Grid"]].map(([k, l]) =>
    h("button",{type:"button", "aria-pressed":String(v === k), onclick:() => { S.calView = k; if (k === "month") S.month = firstOfMonth(parse(anchor())); renderMain(); }}, l)));
  return [
    h("div",{class:"page-h"}, h("div",{}, h("h2",{},"Calendar"), h("p",{class:"sub"},"Plan and prepare your team's content.")),
      isAdmin() ? h("div",{class:"row"}, h("button",{class:"btn", type:"button", onclick:() => openNewPost(v === "list" && anchor() > today() ? anchor() : today())},"+ New post"),
        h("button",{class:"btn primary", type:"button", onclick:() => openPlanWeek(openPlanner)},"Plan next week")) : null),
    h("div",{class:"spread cal-controls"},
      h("div",{class:"row tight"}, h("button",{class:"icon-btn", type:"button", "aria-label":"Previous", onclick:move(-1)}, chev("M15 6l-6 6 6 6")),
        h("button",{class:"icon-btn", type:"button", "aria-label":"Next", onclick:move(1)}, chev("M9 6l6 6-6 6")), h("h3",{class:"cal-period"}, period)),
      views),
    v === "month" ? monthView(list) : v === "grid" ? gridView(list) : listView(list)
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
        ...(gShowWeek() ? gEventsOn(d) : []).map(e => h("a",{class:"wa-ev gcal", href:e.link || "https://calendar.google.com", target:"_blank", rel:"noopener", style:`--c:${e.color || "#4285f4"}`, title:`${e.title} · Google Calendar`},
          h("i",{"aria-hidden":"true"}), h("span",{}, h("small",{}, e.allDay ? "All day" : gTime(e.start)), e.title))),
        ...items.map(c => { const st = isLate(c) ? "Past date" : statusLabel(c.status);
          return h("button",{class:`wa-post st-${c.status}` + (c.platform === "Newsletter" ? " nl" : "") + (isLate(c) ? " late" : ""), type:"button", style:`--c:${BRANDS[c.brand].c}`,
            title:`${c.title} · ${whereText(c)} · ${st}`, onclick:() => openItem(c.id)},
            h("span",{class:"wa-top"}, ...platformIcons(c, 13), h("i",{class:"wa-dot", "aria-hidden":"true"}), h("span",{class:"sr"}, st)),
            h("span",{class:"wa-t"}, c.title)); }),
        !items.length && !meet.has(d) && !dayEvs.length && !(gShowWeek() && gEventsOn(d).length) ? h("div",{class:"wa-empty"},"Nothing planned") : null));
  }));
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
