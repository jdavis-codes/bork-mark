// Where one has been in a book, drawn as a snake (#histDlg, the clock button beside About this book):
// down the page, the real time things happened, newest at the top; across it, the place in the book.
// Listening is a thick stretch of the snake, a move (a skip, a chapter, a bookmark played) a thin
// arch across to where it landed, a bookmark a pin where and when it was made. Long quiet times
// between are folded to a fixed gap with the date and time on it, so the page scrolls at an even
// pace. A tap on the snake offers to go to that place.
//
// The listening is noted here as it happens (book.listens), a few seconds at a time; the moves
// are the jump list's (jumps.js, book.jumps).

import { chapterAt, cur, seek } from './player.js';
import { chapterName } from './chapter-names.js';
import { save, state } from './state.js';
import { $, audio, bookPaused, bookTime, el, fmt } from './ui/dom.js';
import { closeSheet, openSheet } from './ui/sheets.js';

// ---------- noting the listening ----------
// book.listens: [{ a, b, s, e }]: from a to b in the book (seconds), between s and e (ms, the clock).
const KEEP = 400;
let open = null;   // the stretch being listened to now: { id, a, b, s, e }
function tick() {
  if (!cur) { close(); return; }
  const t = bookTime(), now = Date.now(), rate = Math.max(0.5, audio.playbackRate || 1);
  if (bookPaused()) { close(); return; }
  // still the same stretch while the book has moved about as far as the clock has
  if (open && open.id === cur.book.id && Math.abs((t - open.b) - (now - open.e) / 1000 * rate) < 12 && t >= open.b - 1) { open.b = t; open.e = now; return; }
  close();
  open = { id: cur.book.id, a: t, b: t, s: now, e: now };
}
function close() {
  const o = open;
  open = null;
  if (!o || o.e - o.s < 4000 || o.b - o.a < 3) return;
  const b = state.books.find((x) => x.id === o.id);
  if (!b) return;
  const list = b.listens || (b.listens = []), last = list[list.length - 1], one = { a: Math.round(o.a), b: Math.round(o.b), s: o.s, e: o.e };
  // a moment's pause carries on the same stretch
  if (last && Math.abs(last.b - one.a) < 3 && one.s - last.e < 90000) { last.b = one.b; last.e = one.e; } else list.push(one);
  if (list.length > KEEP) list.splice(0, list.length - KEEP);
  save();
}
setInterval(tick, 4000);
document.addEventListener('visibilitychange', () => { if (document.hidden) { tick(); if (open && open.e - open.s > 4000) { const o = open; close(); open = { ...o, a: o.b, s: o.e }; } } });

// ---------- the drawing ----------
const PXMIN = 4;          // px a minute while something is happening (an hour: 240 px)
const FOLD = 20 * 60000;  // quieter than this, and the time between is folded
const GAP = 46;           // px a folded time takes, with its date on it
const TOP = 18, L = 58, R = 14;
const ns = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs) => { const n = document.createElementNS(ns, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); return n; };
const day = (t) => new Date(t).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
const clock = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).replace(/\s?([AP])M$/i, (x, p) => p.toLowerCase() + 'm');   // 11:51pm: it fits the margin

function events(b) {
  const listens = [...(b.listens || [])];
  if (open && open.id === b.id && open.e - open.s > 2000) listens.push({ a: open.a, b: open.b, s: open.s, e: open.e });
  const jumps = (b.jumps || []).filter((j) => j.when);
  const marks = b.marks.filter((m) => m.created);
  return { listens, jumps, marks };
}
// The clock folded into stretches: [{ top, bottom }] (ms, newest first), each with its y.
function stretches(times) {
  const sorted = [...times].sort((x, y) => y - x), out = [];
  for (const t of sorted) {
    const s = out[out.length - 1];
    if (s && s.from - t < FOLD) s.from = t; else out.push({ to: t, from: t });
  }
  let y = TOP;
  for (const s of out) { s.y = y; s.h = Math.max(24, (s.to - s.from) / 60000 * PXMIN); y += s.h + GAP; }
  return { list: out, height: y - GAP + 30 };
}
function yAt(st, t) {
  for (const s of st.list) if (t <= s.to + 1 && t >= s.from - 1) return s.y + (s.to - t) / 60000 * PXMIN;
  // between stretches (shouldn't happen): the nearest edge
  let best = st.list[0];
  for (const s of st.list) if (Math.abs(s.to - t) < Math.abs(best.to - t)) best = s;
  return best.y;
}

const goBtn = $('histGo');   // kept: the drawing is redone around it
let hits = [];   // what a tap can land on: { x1, y1, x2, y2, t1, t2 }
function draw() {
  const b = cur.book, box = $('histBody'), W = Math.max(240, box.clientWidth), dur = Math.max(1, b.duration);
  const x = (t) => L + Math.max(0, Math.min(1, t / dur)) * (W - L - R);
  const { listens, jumps, marks } = events(b), now = Date.now();
  const times = [now];
  for (const l of listens) times.push(l.s, l.e);
  for (const j of jumps) times.push(j.when);
  for (const m of marks) times.push(m.created);
  box.replaceChildren();
  hits = [];
  $('histEmpty').hidden = listens.length + jumps.length > 0;
  const st = stretches(times), H = st.height, svg = svgEl('svg', { width: W, height: H, viewBox: '0 0 ' + W + ' ' + H, class: 'histsvg' });
  const y = (t) => yAt(st, t);
  // the book across the top: a line, and each chapter's number where there's room
  const ch = b.chapters && b.chapters.length > 1 ? b.chapters : [];
  const axis = svgEl('g', { class: 'axis' });
  let lastX = -99;
  ch.forEach((c, i) => {
    const cx = x(c.start);
    svg.append(svgEl('line', { x1: cx, x2: cx, y1: 0, y2: H, class: 'chline' }));
    if (cx - lastX < 18) return;
    lastX = cx;
    const n = svgEl('text', { x: cx, y: 12, class: 'chnum', 'text-anchor': 'middle' });
    n.textContent = chapterName(c.title || '', b).num || String(i + 1);
    axis.append(n);
  });
  // each stretch: a soft band, its date and time where it starts (newest end), and a mark every 15 minutes
  for (const s of st.list) {
    svg.append(svgEl('rect', { x: L - 6, y: s.y - 8, width: W - L - R + 12, height: s.h + 16, rx: 8, class: 'stretch' }));
    const d = svgEl('text', { x: 6, y: s.y + 4, class: 'when' });
    d.textContent = clock(s.to);
    svg.append(d);
    const dd = svgEl('text', { x: 6, y: s.y + 15, class: 'whenday' });
    dd.textContent = day(s.to);
    svg.append(dd);
    const step = 15 * 60000;
    for (let t = Math.floor(s.to / step) * step; t > s.from; t -= step) {
      const ty = y(t);
      if (ty - s.y < 26) continue;
      svg.append(svgEl('line', { x1: L - 10, x2: L - 4, y1: ty, y2: ty, class: 'tick' }));
      const tt = svgEl('text', { x: 6, y: ty + 3, class: 'ticklabel' });
      tt.textContent = clock(t);
      svg.append(tt);
    }
  }
  // the path through it all, oldest first: listening thick, moves as arches, pauses dotted
  const steps = [...listens.map((l) => ({ kind: 'l', t: l.s, l })), ...jumps.map((j) => ({ kind: 'j', t: j.when, j }))].sort((p, q) => p.t - q.t);
  let prev = null;
  const join = (px, py) => { if (prev && (Math.abs(prev.x - px) > 0.5 || Math.abs(prev.y - py) > 0.5)) svg.append(svgEl('path', { d: 'M' + prev.x + ' ' + prev.y + ' L' + px + ' ' + py, class: 'pause' })); };
  for (const p of steps) {
    if (p.kind === 'l') {
      const x1 = x(p.l.a), y1 = y(p.l.s), x2 = x(p.l.b), y2 = y(p.l.e);
      join(x1, y1);
      svg.append(svgEl('path', { d: 'M' + x1 + ' ' + y1 + ' L' + x2 + ' ' + y2, class: 'listen' }));
      hits.push({ x1, y1, x2, y2, t1: p.l.a, t2: p.l.b });
      prev = { x: x2, y: y2 };
    } else {
      const x1 = x(p.j.from), x2 = x(p.j.to), yy = y(p.j.when), lift = Math.min(14, 4 + Math.abs(x2 - x1) / 6);
      join(x1, yy);
      svg.append(svgEl('path', { d: 'M' + x1 + ' ' + yy + ' C' + x1 + ' ' + (yy - lift) + ' ' + x2 + ' ' + (yy - lift) + ' ' + x2 + ' ' + yy, class: 'move' }));
      svg.append(svgEl('circle', { cx: x2, cy: yy, r: 2.6, class: 'land' }));
      hits.push({ x1: x2, y1: yy, x2, y2: yy, t1: p.j.to, t2: p.j.to });
      prev = { x: x2, y: yy };
    }
  }
  // now, at the top
  const nx = x(bookTime()), ny = y(now);
  if (prev) join(nx, ny);
  svg.append(svgEl('circle', { cx: nx, cy: ny, r: 5.5, class: 'now' }));
  hits.push({ x1: nx, y1: ny, x2: nx, y2: ny, t1: bookTime(), t2: bookTime() });
  // bookmarks, where and when they were made
  for (const m of marks) {
    const mx = x(m.t), my = y(m.created);
    svg.append(svgEl('path', { d: 'M' + (mx - 3.5) + ' ' + (my - 11) + 'h7v10l-3.5-2.6L' + (mx - 3.5) + ' ' + (my - 1) + 'z', class: 'pin' }));
    hits.push({ x1: mx, y1: my - 6, x2: mx, y2: my - 6, t1: m.t, t2: m.t });
  }
  // the book's chapters across the top, in the pinned heading so they stay while the snake scrolls
  const top = $('histAxis'), off = box.getBoundingClientRect().left - top.getBoundingClientRect().left;
  top.setAttribute('width', top.clientWidth || W); top.replaceChildren(axis);
  axis.setAttribute('transform', 'translate(' + off + ' 0)');
  box.append(svg, goBtn);
}
// A tap: the nearest place on the snake, and a button to go there.
let goTo = null;
function nearest(px, py) {
  let best = null;
  for (const h of hits) {
    const dx = h.x2 - h.x1, dy = h.y2 - h.y1, len = dx * dx + dy * dy, k = len ? Math.max(0, Math.min(1, ((px - h.x1) * dx + (py - h.y1) * dy) / len)) : 0;
    const qx = h.x1 + k * dx, qy = h.y1 + k * dy, d = Math.hypot(px - qx, py - qy);
    if (!best || d < best.d) best = { d, x: qx, y: qy, t: h.t1 + k * (h.t2 - h.t1) };
  }
  return best && best.d < 22 ? best : null;
}
$('histBody').addEventListener('click', (e) => {
  if (e.target.closest('#histGo')) return;
  const r = $('histBody').getBoundingClientRect(), hit = nearest(e.clientX - r.left, e.clientY - r.top);
  const go = goBtn;
  if (!hit) { go.hidden = true; goTo = null; return; }
  goTo = hit.t;
  const d = hit.t - bookTime(), c = chapterAt(cur.book, hit.t);
  go.replaceChildren(el('b', '', '▶ ' + fmt(hit.t)), el('span', '', (d < 0 ? '−' : '+') + fmt(Math.abs(d)) + (c.count > 1 ? ' · ' + chapterName(c.title || '', cur.book).name : '')));
  go.hidden = false;
  go.style.left = Math.max(8, Math.min(r.width - go.offsetWidth - 8, hit.x - go.offsetWidth / 2)) + 'px';
  go.style.top = (hit.y + 12) + 'px';
});
goBtn.addEventListener('click', () => { if (goTo == null) return; seek(goTo); closeSheet($('histDlg')); });
$('histBtn').addEventListener('click', () => {
  tick();
  goBtn.hidden = true;
  openSheet($('histDlg'));
  requestAnimationFrame(() => { draw(); $('histDlg').scrollTop = 0; });
});
$('histClose').addEventListener('click', () => closeSheet($('histDlg')));
new ResizeObserver(() => { if ($('histDlg').open && cur) draw(); }).observe($('histBody'));
