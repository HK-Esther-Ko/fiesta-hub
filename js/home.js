// Home: what's happening now. The winner, my to-do, this week, what just went up, and this month's numbers in one line.
import { S, h, icon, isAdmin, registerView, renderMain, setView, ymd, parse, today, addDays, daysUntil, fmt, fmtShort, safeUrl, nextMeeting, BRANDS, PLATFORMS, posts, isDone,
  ownersFor, isMyTask, card, linkBtn, relTime, firstThumb, chOf } from "./core.js";
import { openItem, weekAgenda } from "./calendar.js";
import { openTask, taskRow } from "./requests.js";
import { kpiRows, change, num, signed, monthLabel } from "./analytics.js";
import { funnelRows, openPerf, explainIndex, needsNumbers, fillNumbers } from "./funnel.js";
import { CHANNELS, channelUrl } from "./drive.js";
import { openMeeting, openMeetingSchedule, meetEvery } from "./meeting.js";
import { nlIssues } from "./newsletter.js";
import { liDays } from "./linkedin.js";
import { gConnected, gEventsOn, gTasks, gTime, connectRow, staleRow, initGcal } from "./gcal.js";

const short = v => v == null ? "—" : Math.abs(v) >= 10000 ? `${(v / 1000).toFixed(0)}K` : Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(1)}K` : String(Math.round(v));
// the media team meeting, at the top of Home only on meeting days
function meetingBar(){
  const d = nextMeeting(); if (!d || d !== today()) return null;
  const c = S.meetCfg, link = safeUrl(c.link), n = daysUntil(d);
  return h("div",{class:"meet-bar"}, h("span",{class:"meet-ic"}, icon("video", 18)),
    h("div",{class:"meet-b"}, h("b",{},"Media team meeting"), h("span",{class:"muted"}, `${n === 0 ? "Today" : n === 1 ? "Tomorrow" : fmt(d)}${c.time ? " · " + c.time : ""} · every ${meetEvery(c)}`)),
    h("button",{class:"btn sm", type:"button", onclick:() => openMeeting(d)},"Meeting doc"),
    link ? h("a",{class:"btn sm primary", href:link, target:"_blank", rel:"noopener"},"Join Google Meet") : null);
}
// a clear band between Home sections
const section = (title, sub, action, ...body) => h("section",{class:"home-sec"},
  h("div",{class:"home-sec-h"}, h("div",{}, h("h2",{}, title), sub ? h("p",{}, sub) : null), action || null), ...body);
// the best post of the last 30 days (a winner gets 1.5× the engagement of a usual post), big, with its picture
function winnerCard(){
  const from = ymd(addDays(parse(today()), -30));
  const rows = funnelRows().filter(r => r.date >= from);
  const wins = [...new Map(rows.filter(r => r.winner).sort((a, b) => (b.index || 0) - (a.index || 0)).map(r => [r.c.id, r])).values()];
  const r = wins[0];
  if (!r){
    const waiting = rows.filter(x => x.score == null).length;
    return h("section",{class:"card hm-win empty-win"},
      h("div",{class:"hm-win-b"}, h("span",{class:"hm-kicker"},"🏆 Winner · last 30 days"),
        h("h3",{},"No winner yet"),
        h("p",{class:"muted"}, "A winner gets 1.5× the engagement of a usual post. " + (waiting ? `${waiting} post${waiting === 1 ? " is" : "s are"} still collecting numbers.` : "Numbers come in 7 days after a post goes up.")),
        h("div",{class:"row tight"}, h("button",{class:"btn sm", type:"button", onclick:() => { S.anTab = "instagram"; S.igSub = "wins"; setView("analytics"); }},"See all posts"))));
  }
  const c = r.c, m = r.m || {}, pic = c.igThumb || firstThumb(c), url = safeUrl(c.postUrls?.[r.p] || c.postUrl);
  const img = pic ? h("img",{src:pic, alt:"", loading:"lazy", referrerpolicy:"no-referrer"}) : null;
  if (img) img.onerror = () => img.remove();
  const stat = (n, l) => n == null ? null : h("div",{class:"hm-stat"}, h("b",{}, short(n)), h("span",{}, l));
  return h("section",{class:"card hm-win"},
    h("button",{class:"hm-pic", type:"button", onclick:() => openPerf(c.id), "aria-label":"See the numbers"}, img || h("span",{class:"hm-pic-ph"},"🏆")),
    h("div",{class:"hm-win-b"},
      h("span",{class:"hm-kicker"}, "🏆 Winner · last 30 days" + (wins.length > 1 ? ` · 1 of ${wins.length}` : "")),
      h("h3",{}, c.title),
      h("div",{class:"small muted"}, `${r.p} · ${fmtShort(r.date)}`),
      r.index ? h("div",{class:"hm-x", title:explainIndex(r)}, h("b",{}, `${r.index.toFixed(1)}×`), h("span",{}," the engagement of a usual post")) : null,
      h("div",{class:"hm-stats"}, stat(m.views, "views"), stat(m.likes, "likes"), stat(m.shares, "shares"), stat(m.saves, "saves")),
      h("div",{class:"row tight"},
        h("button",{class:"btn sm", type:"button", onclick:() => openPerf(c.id)},"See the numbers"),
        url ? h("a",{class:"btn sm ghost", href:url, target:"_blank", rel:"noopener"},`Open on ${r.p} ↗`) : null,
        wins.length > 1 ? linkBtn(`All ${wins.length} winners`, () => { S.anTab = "instagram"; S.igSub = "wins"; setView("analytics"); }) : null)));
}
// what's waiting on me: requests, my posts this week that aren't up, and posts I owe numbers for
function todoCard(me, open, myPosts){
  const owe = needsNumbers(true);
  const postRow = c => h("button",{class:"item slim", type:"button", onclick:() => openItem(c.id)},
    h("span",{class:"pf", style:`--c:${BRANDS[c.brand].c}`}, icon(PLATFORMS[c.platform].icon, 14)),
    h("div",{class:"item-b"}, h("div",{class:"t"}, c.title), h("div",{class:"meta"}, `${daysUntil(c.publishDate) === 0 ? "Today" : fmtShort(c.publishDate)} · ${c.platforms.join(" + ")}`)));
  const n = open.length + myPosts.length + owe.length;
  if (gConnected()) return dayCard(open, myPosts, owe, postRow);
  return card("My to-do", linkBtn("Add a task", () => openTask(null)),
    n ? h("div",{class:"list"},
      ...myPosts.slice(0, 3).map(postRow),
      ...open.slice(0, 4).map(t => taskRow(t)),
      owe.length ? h("button",{class:"item slim", type:"button", onclick:() => { fillNumbers(owe); setView("analytics"); }},
        h("span",{class:"pf", style:"--c:var(--accent)"}, icon("analytics", 14)),
        h("div",{class:"item-b"}, h("div",{class:"t"}, `Add numbers to ${owe.length} post${owe.length === 1 ? "" : "s"}`), h("div",{class:"meta"},"Analytics → Sheet"))) : null)
      : h("div",{class:"empty"},"Nothing waiting on you. 🎉"),
    h("div",{class:"more"}, linkBtn(open.length > 4 ? `All requests (${open.length} for you)` : "All requests", () => { S.reqFilter = "mine"; setView("requests"); })),
    connectRow());
}
// minutes after midnight from "1:30 PM" or "1:30–2:15 PM" (am/pm taken from the end when the start has none)
function mins(t){
  const m = String(t || "").match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i); if (!m) return null;
  const ap = (m[3] || (String(t).match(/(am|pm)/i) || [])[1] || "").toLowerCase();
  let hr = +m[1] % 12; if (ap === "pm") hr += 12; return hr * 60 + (+m[2] || 0);
}
// once someone connects Google: today's schedule in time order (hub and Google together), then the to-do list
function dayCard(open, myPosts, owe, postRow){
  const d = today(), rows = [];
  for (const e of gEventsOn(d)) rows.push({at:e.allDay ? -1 : new Date(e.start).getHours() * 60 + new Date(e.start).getMinutes(), end:e.allDay ? 1440 : new Date(e.end).getHours() * 60 + new Date(e.end).getMinutes(),
    el:h("a",{class:"item slim gc-it", href:e.link || "https://calendar.google.com", target:"_blank", rel:"noopener"},
      h("span",{class:"gc-t"}, e.allDay ? "All day" : gTime(e.start)), h("i",{class:"gc-sq", style:`--c:${e.color || "#4285f4"}`}),
      h("div",{class:"item-b"}, h("div",{class:"t"}, e.title), h("div",{class:"meta"}, `Google Calendar${e.cal ? " · " + e.cal : ""}`)))});
  if (nextMeeting() === d){ const t = S.meetCfg?.time || "", a = mins(t), b = mins(t.split(/[–-]/)[1]);
    rows.push({at:a ?? -1, end:b ?? a ?? 1440, el:h("button",{class:"item slim gc-it", type:"button", onclick:() => openMeeting(d)},
      h("span",{class:"gc-t"}, a == null ? "Today" : t.split(/[–-]/)[0].trim()), h("span",{class:"pf", style:"--c:var(--muted)"}, icon("video", 14)),
      h("div",{class:"item-b"}, h("div",{class:"t"},"Media team meeting"), h("div",{class:"meta"}, `Hub${b != null ? " · until " + t.split(/[–-]/)[1].trim() : ""}`)))}); }
  for (const c of posts().filter(c => c.publishDate === d && !isDone(c))){ const a = mins(c.time);
    rows.push({at:a ?? 1439, end:a ?? 1439, el:h("button",{class:"item slim gc-it", type:"button", onclick:() => openItem(c.id)},
      h("span",{class:"gc-t"}, c.time || "Today"), h("span",{class:"pf", style:`--c:${BRANDS[c.brand].c}`}, icon(PLATFORMS[c.platform].icon, 14)),
      h("div",{class:"item-b"}, h("div",{class:"t"}, `${c.title} goes up`), h("div",{class:"meta"}, `Hub · ${c.platforms.join(" + ")}`)))}); }
  rows.sort((a, b) => a.at - b.at);
  const now = new Date(), nm = now.getHours() * 60 + now.getMinutes(), list = [];
  let drawn = false;
  for (const r of rows){
    if (!drawn && r.at > nm){ list.push(h("div",{class:"gc-now"}, h("span",{}, gTime(now.toISOString())), h("i"))); drawn = true; }
    if (r.end < nm) r.el.classList.add("gc-past");
    list.push(r.el);
  }
  if (rows.length && !drawn) list.push(h("div",{class:"gc-now"}, h("span",{}, gTime(now.toISOString())), h("i")));
  const tasks = gTasks().slice(0, 4).map(t => h("a",{class:"item slim gc-task", href:t.link || "https://tasks.google.com", target:"_blank", rel:"noopener"},
    h("span",{class:"pf"}, h("i",{class:"gc-ring"})),
    h("div",{class:"item-b"}, h("div",{class:"t"}, t.title), h("div",{class:"meta"}, `${!t.due ? "" : (t.due === d ? "Today" : fmtShort(t.due)) + " · "}Google Tasks`))));
  const hubs = [...myPosts.slice(0, 3).map(postRow), ...open.slice(0, 4).map(t => taskRow(t)),
    owe.length ? h("button",{class:"item slim", type:"button", onclick:() => { fillNumbers(owe); setView("analytics"); }},
      h("span",{class:"pf", style:"--c:var(--accent)"}, icon("analytics", 14)),
      h("div",{class:"item-b"}, h("div",{class:"t"}, `Add numbers to ${owe.length} post${owe.length === 1 ? "" : "s"}`), h("div",{class:"meta"},"Analytics → Sheet"))) : null].filter(Boolean);
  return card("My day", linkBtn("Add a task", () => openTask(null)),
    h("div",{class:"gc-sec"}, h("span",{}, `Today · ${parse(d).toLocaleDateString("en-US",{weekday:"short", month:"short", day:"numeric"})}`), staleRow()),
    rows.length ? h("div",{class:"list"}, ...list) : h("div",{class:"empty"},"Nothing on your calendar today."),
    h("div",{class:"gc-sec"},"To do"),
    hubs.length || tasks.length ? h("div",{class:"list"}, ...hubs, ...tasks) : h("div",{class:"empty"},"Nothing waiting on you. 🎉"),
    h("div",{class:"more"}, linkBtn(open.length > 4 ? `All requests (${open.length} for you)` : "All requests", () => { S.reqFilter = "mine"; setView("requests"); })));
}
// everything that went up lately, newest first, so everyone knows
function justUpCard(){
  const ups = [];
  for (const c of posts()) for (const p of c.platforms) if (chOf(c, p).state === "published")
    ups.push({c, p, at:c.ch?.[p]?.publishedAt || (c.publishDate ? c.publishDate + "T12:00:00" : ""), url:safeUrl(c.postUrls?.[p] || c.ch?.[p]?.link || "")});
  ups.sort((a, b) => b.at.localeCompare(a.at));
  return card("Just went up", linkBtn("Calendar", () => setView("calendar")),
    ups.length ? h("div",{class:"list"}, ...ups.slice(0, 5).map(u => h("div",{class:"item slim hm-up"},
      h("span",{class:"pf", style:`--c:${BRANDS[u.c.brand].c}`}, icon(PLATFORMS[u.p]?.icon || "link", 14)),
      h("button",{class:"item-b link-plain", type:"button", onclick:() => openItem(u.c.id, u.p)}, h("div",{class:"t"}, u.c.title), h("div",{class:"meta"}, `${u.p} · ${u.at ? relTime(u.at) : ""}`)),
      u.url ? h("a",{class:"hm-go", href:u.url, target:"_blank", rel:"noopener", "aria-label":`Open on ${u.p}`},"↗") : null)))
      : h("div",{class:"empty"},"Nothing up yet."));
}
// one line per channel, last 30 days against the 30 before (the same numbers as Analytics › Overview)
function numbersCard(chans){
  const d30 = ymd(addDays(parse(today()), -30)), d60 = ymd(addDays(parse(today()), -60));
  const pctCh = (a, b) => b ? Math.round((a - b) / b * 100) : null;
  const delta = (d, unit) => d == null ? null : h("span",{class:"delta " + (d >= 0 ? "up" : "down")}, `${d >= 0 ? "▲" : "▼"} ${unit ? Math.abs(d).toFixed(1) : Math.abs(d)}${unit || "%"}`);
  // Instagram: average views per post (a total would just follow how many posts went up)
  const ig = funnelRows().filter(r => r.p === "Instagram"), v = r => r.m?.views ?? r.m?.live?.views;
  const igNow = ig.filter(r => r.date >= d30), igBefore = ig.filter(r => r.date >= d60 && r.date < d30);
  const avg = a => { const k = a.filter(r => v(r) != null); return k.length ? Math.round(k.reduce((s, r) => s + +v(r), 0) / k.length) : 0; };
  const views = avg(igNow), viewsB = avg(igBefore);
  const wins = new Set(igNow.filter(r => r.winner).map(r => r.c.id)).size;
  // Newsletter: issues sent, open rate (real opens only)
  const nl = nlIssues(), nlNow = nl.filter(r => r.date >= d30), nlB = nl.filter(r => r.date >= d60 && r.date < d30);
  const rate = a => { const d = a.reduce((s, r) => s + (r.delivered || 0), 0); return d ? a.reduce((s, r) => s + (r.opensNoMpp ?? r.opens ?? 0), 0) / d * 100 : null; };
  const or = rate(nlNow), orB = rate(nlB);
  // LinkedIn: page impressions
  const days = liDays(), imp = a => a.reduce((s, x) => s + (x.imp || 0), 0);
  const liNow = imp(days.filter(x => x.date > d30)), liB = imp(days.filter(x => x.date > d60 && x.date <= d30));
  const row = (p, tab, big, d, sub, has) => h("button",{class:"hm-cr", type:"button", onclick:() => { S.anTab = tab; setView("analytics"); }},
    h("span",{class:"ax-ico", style:`background:${{Instagram:"#E1306C", Newsletter:"#1b1d22", LinkedIn:"#0A66C2"}[p]}`}, icon(PLATFORMS[p].icon, 12)),
    h("span",{class:"hm-cr-l"}, h("b",{}, p), h("small",{}, sub)),
    h("span",{class:"hm-cr-v"}, h("b",{}, has ? big : "—"), has ? d : null));
  return card("Last 30 days", linkBtn("Analytics", () => setView("analytics")),
    h("div",{class:"hm-crs"},
      row("Instagram", "instagram", short(views), delta(pctCh(views, viewsB)), `views per post · ${igNow.length} post${igNow.length === 1 ? "" : "s"} · ${wins} winner${wins === 1 ? "" : "s"}`, ig.length > 0),
      row("Newsletter", "newsletter", or == null ? "—" : `${or.toFixed(1)}%`, or != null && orB != null ? delta(+(or - orB).toFixed(1), " pts") : null, `open rate · ${nlNow.length} issue${nlNow.length === 1 ? "" : "s"} sent`, nl.length > 0),
      row("LinkedIn", "linkedin", short(liNow), delta(pctCh(liNow, liB)), "page impressions", days.length > 0)),
    chans.length ? chanRow(chans) : null);
}
// our channels as one quiet line per brand: round icons that open the channel (no boxes)
function chanRow(chans){
  const by = new Map();
  for (const [key, label, u] of chans){ const [brand, ...kind] = label.split(" "); if (!by.has(brand)) by.set(brand, []); by.get(brand).push([key, kind.join(" "), u]); }
  return h("div",{class:"hm-ch"}, ...[...by].map(([brand, list]) => h("div",{class:"hm-ch-b"},
    h("span",{class:"hm-ch-n", style:`--c:var(--${/foundhers/i.test(brand) ? "foundhers" : "fiesta"})`}, brand),
    ...list.map(([key, kind, u]) => h("a",{class:"hm-ch-i", href:u, target:"_blank", rel:"noopener", title:`${brand} ${kind}`, "aria-label":`${brand} ${kind}`,
      style:`--c:var(--${/foundhers/i.test(key) ? "foundhers" : "fiesta"})`}, icon(/^ig/.test(key) ? "instagram" : /^li/.test(key) ? "linkedin" : "link", 16))))));
}
function viewHome(){
  const me = S.team.find(t => t.id === S.meId);
  initGcal();
  if (!me) return [h("div",{class:"hello"}, h("h1",{},"Welcome!"), h("p",{},"Your account isn't linked to a team card yet. Ask an admin to add your email on the Access page."))];
  const open = S.tasks.filter(isMyTask).filter(t => !t.done).sort((a, b) => (a.due || "9").localeCompare(b.due || "9"));
  const myPosts = posts().filter(c => ownersFor(c).includes(me.id) && !isDone(c) && c.publishDate && daysUntil(c.publishDate) >= 0 && daysUntil(c.publishDate) <= 7)
    .sort((a, b) => a.publishDate.localeCompare(b.publishDate));
  const todayN = posts().filter(c => c.publishDate === today()).length;
  const chans = CHANNELS.map(([key, label, def]) => [key, label, channelUrl(key, def)]).filter(([, , u]) => u);
  const bits = [todayN ? `${todayN} going up today` : "Nothing going up today", open.length ? `${open.length} task${open.length === 1 ? "" : "s"} for you` : null].filter(Boolean);
  return [
    h("div",{class:"hello"}, h("h1",{}, `Hi ${me.name.split(/\s+/)[0]}`), h("p",{}, bits.join(" · ") + ".")),
    meetingBar(),
    h("div",{class:"hm-top"}, winnerCard(), todoCard(me, open, myPosts)),
    section("This week", "What goes live Monday to Sunday", h("div",{class:"row tight"},
        gConnected() ? h("label",{class:"gc-tog"}, (() => { const x = h("input",{type:"checkbox", role:"switch"}); x.checked = S.gcalWeek !== false; x.onchange = () => { S.gcalWeek = x.checked; renderMain(); }; return x; })(), "My Google Calendar") : null,
        linkBtn("Calendar", () => setView("calendar"))),
      h("div",{class:"card week-card"}, weekAgenda(posts(), 0))),
    h("div",{class:"hm-bottom"}, justUpCard(), numbersCard(chans))
  ];
}

registerView("home", viewHome);
