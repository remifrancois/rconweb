import type { PublicData } from "./public-data.js";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** JSON that is safe inside a <script> element. */
const jsonForScript = (v: unknown) => JSON.stringify(v).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");

/** index.html with the data embedded (so it also works from file://); app.js refreshes data.json every 60 s when served over HTTP(S). */
export function indexHtml(d: PublicData): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'self'; script-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'">
<title>${esc(d.event.name)}</title>
<link rel="stylesheet" href="style.css">
</head>
<body>
<main id="app"><p class="muted">Loading…</p></main>
<noscript><p class="muted">This page needs JavaScript. The raw data is in data.json.</p></noscript>
<script type="application/json" id="boot">${jsonForScript(d)}</script>
<script src="app.js"></script>
</body>
</html>
`;
}

export const STYLE_CSS = `*{box-sizing:border-box}
html{background:#000;color:#f5f5f5;font:16px/1.5 system-ui,-apple-system,Segoe UI,sans-serif}
body{margin:0}
main{max-width:70rem;margin:0 auto;padding:1.25rem}
h1{font-size:clamp(1.8rem,5vw,3rem);margin:.2rem 0}
h2{font-size:1.15rem;text-transform:uppercase;letter-spacing:.08em;border-bottom:1px solid #444;padding-bottom:.35rem;margin:2rem 0 .8rem}
h3,h4,h5{margin:1rem 0 .3rem}
a{color:#fff}
.muted{color:#a3a3a3}
.badge{display:inline-block;border:1px solid #fff;padding:.1rem .6rem;border-radius:99px;font-size:.8rem}
.grid{display:grid;gap:.75rem;grid-template-columns:repeat(auto-fill,minmax(15rem,1fr))}
.card{border:1px solid #444;border-radius:.6rem;padding:.7rem .9rem;background:#0a0a0a}
.card.hot{border-color:#fff;box-shadow:0 0 0 1px #fff}
.row{display:flex;justify-content:space-between;gap:.5rem}
.row.win{font-weight:700}
.mono{font-family:ui-monospace,Menlo,monospace}
.tl{list-style:none;margin:0;padding:0}
.tl li{display:flex;gap:1rem;padding:.4rem 0;border-bottom:1px solid #222}
.tl li.past{color:#777}
.tl li.now{font-weight:700;border-left:3px solid #fff;padding-left:.6rem}
.tl time{min-width:4.5rem;font-variant-numeric:tabular-nums}
.tag{font-size:.7rem;border:1px solid #666;border-radius:4px;padding:0 .35rem;margin-left:.4rem}
.seats{display:grid;gap:3px;overflow-x:auto}
.seat{min-width:3.2rem;border:1px solid #333;border-radius:4px;padding:.15rem .25rem;font-size:.7rem;line-height:1.2;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.seat b{display:block;color:#a3a3a3;font-weight:400}
.seat.taken{background:#fff;color:#000}
.seat.taken b{color:#444}
.rounds{display:flex;gap:.75rem;overflow-x:auto;padding-bottom:.5rem}
table{border-collapse:collapse}
td{padding:.2rem .8rem;border-bottom:1px solid #222}
.rounds>div{display:grid;gap:.5rem;align-content:start;min-width:13rem}
@media (max-width:40rem){main{padding:.8rem}.tl li{flex-direction:column;gap:0}}
`;

export const APP_JS = `(function () {
"use strict";
function h(tag, attrs) {
  var e = document.createElement(tag);
  if (attrs) for (var k in attrs) e.setAttribute(k, attrs[k]);
  for (var i = 2; i < arguments.length; i++) add(e, arguments[i]);
  return e;
}
function add(e, c) {
  if (c === null || c === undefined || c === false) return;
  if (Array.isArray(c)) c.forEach(function (x) { add(e, x); });
  else e.appendChild(typeof c === "object" ? c : document.createTextNode(String(c)));
}
function inl(list) {
  return list.map(function (n) {
    if (n.t === "bold") return h("strong", null, n.v);
    if (n.t === "italic") return h("em", null, n.v);
    if (n.t === "link") return /^(https?:|mailto:)/i.test(n.href) ? h("a", { href: n.href, rel: "noopener noreferrer", target: "_blank" }, n.v) : n.v;
    return n.v;
  });
}
function md(blocks) {
  return blocks.map(function (b) {
    if (b.t === "heading") return h("h" + (b.level + 2), null, inl(b.c));
    if (b.t === "p") return h("p", null, inl(b.c));
    return h(b.t === "ol" ? "ol" : "ul", null, b.items.map(function (i) { return h("li", null, inl(i)); }));
  });
}
function section(title, items) { return items === null ? null : h("section", null, h("h2", null, title), items); }
function time(iso) { return new Date(iso).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" }); }
function schedule(d) {
  if (!d.schedule.length) return null;
  var now = Date.now(), cur = -1;
  d.schedule.forEach(function (i, n) { if (new Date(i.at).getTime() <= now) cur = n; });
  return h("ul", { class: "tl" }, d.schedule.map(function (i, n) {
    var cls = n < cur ? "past" : n === cur ? "now" : "";
    var tag = n === cur ? "NOW" : n === cur + 1 ? "NEXT" : "";
    return h("li", { class: cls }, h("time", null, time(i.at)), h("div", null, i.title, tag && h("span", { class: "tag" }, tag), i.description && h("div", { class: "muted" }, i.description)));
  }));
}
function seating(d) {
  var s = d.seating, by = {};
  s.seats.forEach(function (x) { by[x.seat] = x; });
  var g = h("div", { class: "seats" });
  g.style.gridTemplateColumns = "repeat(" + s.cols + ",minmax(3.2rem,1fr))";
  for (var r = 0; r < s.rows; r++) for (var c = 1; c <= s.cols; c++) {
    var id = String.fromCharCode(65 + r) + c, p = by[id];
    g.appendChild(h("div", { class: "seat" + (p ? " taken" : ""), title: p ? p.name + (p.team ? " (" + p.team + ")" : "") : id }, h("b", null, id), p ? p.name : ""));
  }
  return s.seats.length ? g : null;
}
function bracket(t) {
  var rounds = {};
  t.matches.forEach(function (m) { var k = m.bracket + " " + m.round; (rounds[k] = rounds[k] || []).push(m); });
  var cols = Object.keys(rounds).map(function (k) {
    return h("div", null, rounds[k].map(function (m) {
      var sc = function (i) { return m.maps.length === 1 ? m.maps[0]["s" + i] : m.maps.filter(function (x) { return x["s" + i] > x["s" + (3 - i)]; }).length; };
      var row = function (n, i) { return h("div", { class: "row" + (m.winner && m.winner === n ? " win" : "") }, h("span", null, n || "TBD"), h("span", { class: "mono" }, m.maps.length ? sc(i) : "")); };
      return h("div", { class: "card" + (m.status === "live" ? " hot" : "") }, h("div", { class: "muted" }, m.label + (m.status === "live" ? " · LIVE" : "")), row(m.team1, 1), row(m.team2, 2));
    }));
  });
  var table = t.standings.length ? h("table", null, t.standings.map(function (r) { return h("tr", null, h("td", null, r.team), h("td", null, r.wins + "-" + r.losses), h("td", null, r.points + " pts")); })) : null;
  return h("div", null, h("h3", null, t.name + (t.champion ? " — " + t.champion : "")), h("div", { class: "rounds" }, cols), table);
}
function mvp(label, m) { return m ? h("div", { class: "card" }, h("div", { class: "muted" }, label), h("strong", null, m.name), " " + (m.team || ""), h("div", { class: "mono" }, m.kills + "/" + m.deaths + " K/D · " + m.headshots + " HS")) : null; }
function render(d) {
  var root = document.getElementById("app");
  root.textContent = "";
  document.title = d.event.name;
  var meta = [d.event.venue, d.event.startsAt ? time(d.event.startsAt) : ""].filter(Boolean).join(" · ");
  add(root, h("header", null, h("h1", null, d.event.name), h("p", { class: "muted" }, meta), d.event.closed && h("span", { class: "badge" }, "Finished")));
  add(root, section("Live", d.live.length ? h("div", { class: "grid" }, d.live.map(function (m) {
    return h("div", { class: "card hot" }, h("div", { class: "muted" }, m.server + " · " + m.map), h("div", { class: "row" }, h("span", null, m.team1), h("b", { class: "mono" }, m.score1)), h("div", { class: "row" }, h("span", null, m.team2), h("b", { class: "mono" }, m.score2)));
  })) : null));
  add(root, section("Match calls", d.calls.length ? h("ul", { class: "tl" }, d.calls.map(function (c) { return h("li", null, h("time", null, time(c.at)), h("div", null, [c.team1, c.team2].filter(Boolean).join(" vs ") + (c.text ? " (" + c.text + ")" : ""), c.seats && h("div", { class: "muted" }, "Seats " + c.seats))); })) : null));
  add(root, section("Schedule", schedule(d)));
  add(root, section("Announcements", d.announcements.length ? d.announcements.map(function (a) { return h("div", { class: "card" }, h("strong", null, (a.pinned ? "📌 " : "") + a.title), h("div", { class: "muted" }, time(a.createdAt)), md(a.body)); }) : null));
  add(root, section("Brackets", d.tournaments.length ? d.tournaments.map(bracket) : null));
  var r = d.results;
  var cards = [mvp("Event MVP", r.eventMvp), mvp("Best K/D", r.bestKd), mvp("Best headshot rate", r.bestHs)].filter(Boolean);
  var pods = r.podiums.filter(function (p) { return p.podium.length; }).map(function (p) { return h("div", { class: "card" }, h("strong", null, p.tournament), p.podium.map(function (x) { return h("div", null, x.place + ". " + x.team); }), mvp("MVP", p.mvp)); });
  add(root, section("Results", cards.length || pods.length ? h("div", { class: "grid" }, pods, cards) : null));
  add(root, section("Teams", d.teams.length ? h("div", { class: "grid" }, d.teams.map(function (t) { return h("div", { class: "card" }, h("strong", null, t.name), t.tag && h("span", { class: "tag" }, t.tag), h("div", { class: "muted" }, t.players.join(", "))); })) : null));
  add(root, section("Seating", seating(d)));
  add(root, section("Rules", d.rules.length ? md(d.rules) : null));
  add(root, h("p", { class: "muted" }, "Updated " + time(d.generatedAt)));
}
var data = JSON.parse(document.getElementById("boot").textContent);
render(data);
setInterval(function () {
  if (/^https?:$/.test(location.protocol)) {
    fetch("data.json", { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) { if (d) data = d; }).catch(function () {}).then(function () { render(data); });
  } else render(data);
}, 60000);
})();
`;
