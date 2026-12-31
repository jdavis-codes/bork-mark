// Where one has been in a book (#histDlg, the History button right of the skip buttons; a panel on the
// desk): down the drawer the clock, newest at the top; across it the place in the book. Listening is
// a wedge: from where play was pressed, its base runs along that moment as far as the session got in
// the book and its upright up to when it ended, the line itself the long side. Not listening is
// dashed: a wait goes straight up at the place it was paused, a jump crosses its own row to where
// it landed. Each event has its clock time and icon on the left; a tap picks it and Go, beside the
// drawer, moves there.
//
// The listening is noted here as it happens (book.listens, on this device only); the moves are the
// jump list's (jumps.js, book.jumps). Two switches in code, not settings: HISTORY takes the feature
// out (no button, nothing noted), ROUNDED false draws plain straight lines instead of rounded corners.

import { chapterAt, cur, seek } from './player.js';
import { onJump } from './jumps.js';
import { save, state } from './state.js';
import { $, audio, bookPaused, bookTime, calm, fmt, toast } from './ui/dom.js';
import { closeSheet, openSheet } from './ui/sheets.js';

const HISTORY = true;   // false: the feature is gone, as before it was added
const ROUNDED = true;   // false: straight lines, every corner sharp

// ---------- noting the listening ----------
// book.listens: [{ a, b, s, e }]: from a to b in the book (seconds), between s and e (ms, the clock).
const KEEP = 200;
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
function close(at) {
  const o = open;
  open = null;
  if (!o) return;
  if (at != null && o.id === (cur && cur.book.id)) { o.b = Math.max(o.a, at); o.e = Date.now(); }   // a jump: the stretch ends where it left from
  if (o.e - o.s < 2000 || o.b - o.a < 1.5) return;
  const b = state.books.find((x) => x.id === o.id);
  if (!b) return;
  const list = b.listens || (b.listens = []), last = list[list.length - 1], one = { a: Math.round(o.a), b: Math.round(o.b), s: o.s, e: o.e };
  // a moment's pause carries on the same stretch
  if (last && Math.abs(last.b - one.a) < 3 && one.s - last.e < 10000) { last.b = one.b; last.e = one.e; } else list.push(one);
  if (list.length > KEEP) list.splice(0, list.length - KEEP);
  save();
}
if (HISTORY) {
  // Looked at every second (a few sums), and at once when the player starts or stops; drawn again every 4 s while open.
  let n = 0;
  setInterval(() => { tick(); if (++n % 4 === 0 && $('histDlg').open) render(); }, 1000);
  for (const type of ['play', 'pause']) audio.addEventListener(type, () => setTimeout(tick, 50));
  document.addEventListener('visibilitychange', () => { if (document.hidden) tick(); });
  onJump((from) => { if (open) { close(from); } if ($('histDlg').open) render(); });
}

// ---------- the history as events ----------
// The listening and the jumps, oldest first, as plays, pauses and jumps: { kind, at } or
// { kind: 'jump', from, to, playing }, each with its `when`. A stretch that ended at a jump didn't
// pause; a place moved without a jump being noted (Back forgets its own) is a jump all the same.
// Pauses shorter than this, where the book carried on from where it stopped and wasn't moved
// meanwhile, aren't drawn: the stretches either side show as one. Only the drawing: book.listens
// keeps every stretch as it was.
const QUIET = 30 * 60000;
function stretches(b) {
  const list = (b.listens || []).slice();
  let live = false;   // the last stretch is still being listened to
  if (open && open.id === b.id && open.b > open.a) { list.push(open); live = !bookPaused(); }
  const moved = (b.jumps || []).map((j) => j.when).filter(Boolean);
  const out = [];
  for (const l of list) {
    const p = out[out.length - 1];
    if (p && l.s - p.e < QUIET && Math.abs(l.a - p.b) < 15 && !moved.some((w) => w > p.e - 2000 && w < l.s + 2000)) { p.b = l.b; p.e = l.e; }
    else out.push({ a: l.a, b: l.b, s: l.s, e: l.e });
  }
  return { list: out, live };
}
function history(b) {
  const items = [], { list, live } = stretches(b);
  list.forEach((l, i) => {
    items.push({ kind: 'play', at: l.a, when: l.s });
    if (!live || i < list.length - 1) items.push({ kind: 'pause', at: l.b, when: l.e });
  });
  for (const j of b.jumps || []) if (j.when) items.push({ kind: 'jump', from: j.from, to: j.to, when: j.when });
  items.sort((x, y) => x.when - y.when || (x.kind === 'pause' ? -1 : 1));
  const out = [];
  let on = false, at = null;
  for (const h of items) {
    const p = out[out.length - 1];
    if (h.kind === 'jump') {
      if (p && p.kind === 'pause' && h.when - p.when < 6000 && Math.abs(h.from - p.at) < 12) { out.pop(); on = true; }   // ended by the jump
      out.push({ ...h, playing: on }); at = h.to;
      continue;
    }
    if (h.kind === 'play' && at != null && Math.abs(h.at - at) > 15) {   // moved without a note
      const through = p && p.kind === 'pause' && h.when - p.when < 10000;
      if (through) out.pop();
      out.push({ kind: 'jump', from: at, to: h.at, when: h.when - 1, playing: through });
    }
    out.push(h); on = h.kind === 'play'; at = h.at;
  }
  return out;
}
const GROUP = 20000;   // ms: jumps closer than this are one bend, and a play this soon after a jump belongs to it
// The events: where each was (`from`), where it left the place (`to`) and whether the book played afterwards (`on`).
function trail(hist) {
  const ev = [];
  for (const h of hist) {
    const p = ev[ev.length - 1], jump = h.kind === 'jump';
    const e = jump ? { kind: 'jump', from: h.from, to: h.to, when: h.when, last: h.when, on: h.playing, n: 1 }
      : { kind: h.kind, from: h.at, to: h.at, when: h.when, last: h.when, on: h.kind === 'play', n: 1 };
    const soon = p && p.kind === 'jump' && e.when - p.last < GROUP;
    if (soon && e.kind === 'play' && Math.abs(e.from - p.to) < 20) p.on = true;          // jumped, then played: one event
    else if (soon && jump) { p.to = e.to; p.last = e.when; p.on = e.on; p.n++; }          // a burst of skips: one bend
    else if (p && !jump && e.kind === (p.on ? 'play' : 'pause') && Math.abs(e.from - p.to) < 20) continue;   // nothing changed
    else ev.push(e);
  }
  return ev;
}
// Where each event sits down the drawer (px), now at the top: eased, so a minute and a day both read.
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function place(ev, now) {
  let y = 30;
  for (let i = ev.length - 1; i >= 0; i--) {
    const m = ((ev[i + 1] ? ev[i + 1].when : now) - ev[i].when) / 60000;   // minutes to the event above
    y += clamp(24 + 26 * Math.log2(1 + Math.max(0, m)), 54, 300);   // 1 min 54 px, 10 min 114, an hour 178, a day 296
    ev[i].y = y;
  }
  return { top: 30, height: (ev.length ? ev[0].y : 30) + 64 };
}

// ---------- drawing ----------
const BASE = 5;      // px: the least a session's wedge is wide at its base; a narrower one leans in to its point
const LABEL = 10;    // px: the least room between a place's label and the lines at it
const FILLET = 14;   // px: the most a corner is rounded off
const pt = (q) => q.x.toFixed(1) + ' ' + q.y.toFixed(1);
const M = (a) => 'M' + pt(a);
const Q = (v, q) => `Q${pt(v)} ${pt(q)}`;
const unit = (v) => { const l = Math.hypot(v.x, v.y) || 1; return { x: v.x / l, y: v.y / l }; };
const sub = (p, q) => ({ x: p.x - q.x, y: p.y - q.y });
const len = (p, q) => Math.hypot(q.x - p.x, q.y - p.y);
// A line through points, each corner rounded off by an arc (sharp without ROUNDED).
function path(pts) {
  let d = M(pts[0]);
  for (let i = 1; i < pts.length - 1; i++) {
    const v = pts[i], p = pts[i - 1], q = pts[i + 1], lp = len(p, v), lq = len(q, v);
    const u = unit(sub(p, v)), w = unit(sub(q, v)), cos = clamp(u.x * w.x + u.y * w.y, -1, 1);
    if (!ROUNDED || cos < -0.999 || !lp || !lq) { d += 'L' + pt(v); continue; }
    const tl = Math.min(FILLET, lp / 2, lq / 2), r = tl * Math.tan(Math.acos(cos) / 2), sweep = (-u.x * w.y + u.y * w.x) > 0 ? 1 : 0;
    d += 'L' + pt({ x: v.x + u.x * tl, y: v.y + u.y * tl }) + `A${r.toFixed(1)} ${r.toFixed(1)} 0 0 ${sweep} ` + pt({ x: v.x + w.x * tl, y: v.y + w.y * tl });
  }
  return d + 'L' + pt(pts[pts.length - 1]);
}
const NS = 'http://www.w3.org/2000/svg';
const svgEl = (name, attrs, text) => { const n = document.createElementNS(NS, name); for (const k in attrs) n.setAttribute(k, attrs[k]); if (text != null) n.textContent = text; return n; };
// The action icons, each in a 12 px box.
const ICON = {
  play: '<path d="M2.5 1.2 11 6l-8.5 4.8z" fill="currentColor" stroke="none"/>',
  pause: '<path d="M3.6 1.5v9M8.4 1.5v9" stroke-width="2.4"/>',
  back: '<path d="M2 1.2v3.6h3.6M2.4 4.6A4.6 4.6 0 1 1 2.6 9"/>',
  fwd: '<path d="M10 1.2v3.6H6.4M9.6 4.6A4.6 4.6 0 1 0 9.4 9"/>',
};
const icon = (name, cx, cy) => { const g = svgEl('g', { class: 'ico', transform: `translate(${(cx - 7).toFixed(1)} ${cy - 7}) scale(1.17)` }); g.innerHTML = ICON[name]; return g; };
const clock = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
// How wide a label is drawn, in the drawer's own font (an off-screen canvas measures it).
const pen = document.createElement('canvas').getContext('2d');
let face = '';
const measure = (text, px) => { pen.font = px + 'px ' + face; return pen.measureText(text).width; };
// A chapter's name in lines no wider than `w`, broken between words.
function wrap(text, w) {
  const out = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? line + ' ' + word : word;
    if (line && measure(next, 11.5) > w) { out.push(line); line = word; } else line = next;
  }
  if (line) out.push(line);
  return out.length ? out : [''];
}

let sel = null;   // the picked row
// Keep the button and its shaded hit area mounted across live redraws, even during a click.
// The clock, icons and labels are ink only. The button carries their full description.
function eventRow(key) {
  const row = svgEl('g', { class: 'ev', role: 'button', tabindex: 0, 'aria-pressed': 'false', 'data-key': key });
  row.append(svgEl('rect', { class: 'band', x: 6, rx: 8 }), svgEl('g', { 'pointer-events': 'none', 'aria-hidden': 'true' }));
  row.addEventListener('click', (k) => { k.stopPropagation(); pick(row); });
  row.addEventListener('keydown', (k) => { if (k.key === 'Enter' || k.key === ' ') { k.preventDefault(); pick(row); } });
  return row;
}
const plot = svgEl('g', { 'pointer-events': 'none' });
$('histSvg').append(plot);
function draw(root, b) {
  const now = Date.now(), pos = bookTime(), W = Math.round(root.getBoundingClientRect().width) || 300, GUT = 60;
  // The gutter (each event's clock time, then its icon) is on the side the drawer opens from, next to
  // the player and Go: the left on a phone, the right on the desk. The book still runs left to right.
  const mirror = $('histDlg').classList.contains('panel');
  const x0 = mirror ? 14 : GUT + 52, x1 = mirror ? W - GUT - 52 : W - 14;   // the book's start and end
  const lo = mirror ? 4 : GUT + 50, hi = mirror ? W - GUT - 48 : W - 4;     // where a place's label may go
  const gx = (k) => (mirror ? W - k : k);                                    // a distance into the gutter
  const clockAt = { x: gx(14), 'text-anchor': mirror ? 'end' : 'start' };
  const dur = b.duration || 1, X = (t) => x0 + clamp(t / dur, 0, 1) * (x1 - x0);
  const chap = (t) => String(chapterAt(b, t).title || '');
  const ev = trail(history(b)), box = place(ev, now);
  face = getComputedStyle(root).fontFamily || 'system-ui';
  plot.replaceChildren();
  root.setAttribute('viewBox', `0 0 ${W} ${box.height}`); root.setAttribute('height', box.height);
  root.classList.toggle('playing', !bookPaused());
  const defs = svgEl('defs', {});
  defs.innerHTML = `<linearGradient id="histAge" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="${box.height}"><stop offset="0" style="stop-color:var(--accent)"/><stop offset="1" style="stop-color:var(--accent);stop-opacity:0.5"/></linearGradient>` +
    `<linearGradient id="histFade" gradientUnits="userSpaceOnUse" x1="0" y1="${box.height - 64}" x2="0" y2="${box.height - 14}"><stop offset="0" style="stop-color:var(--accent);stop-opacity:0.5"/><stop offset="1" style="stop-color:var(--accent);stop-opacity:0"/></linearGradient>`;
  plot.append(defs);
  const head = { x: X(pos), y: box.top };
  if (!ev.length) plot.append(svgEl('text', { class: 'none', x: lo, y: box.top + 44 }, 'Your listening and jumps will show here.'));

  // The line runs from each event's place to the next: solid while listening (a session's wedge),
  // dashed while not (a wait straight up, a jump across its row).
  for (const e of ev) plot.append(svgEl('line', { class: 'grid', x1: gx(GUT + (e.kind === 'jump' && e.on ? 44 : 28)), x2: gx(W), y1: e.y, y2: e.y }));   // a faint rule from each clock time and its icon
  const sessions = [], chains = [], tips = new Map(), starts = new Map(), key = (p) => p.x.toFixed(1) + ',' + p.y.toFixed(1);
  let chain = null;
  const dash = (p, q) => { if (len(p, q) < 0.5) return; if (chain && key(chain[chain.length - 1]) === key(p)) chain.push(q); else chains.push(chain = [p, q]); };
  const node = (e) => ({ x: X(e.to), y: e.y });
  ev.forEach((e, i) => {
    const a = node(e), next = ev[i + 1], top = next ? { x: X(next.from), y: next.y } : head;
    if (e.on) {
      const s = { a, top, c: { x: Math.max(top.x, a.x + BASE), y: a.y } };   // a right triangle: base at the start time, upright at the place it reached
      sessions.push(s); starts.set(key(a), s); tips.set(key(top), s); chain = null;
      e.corner = s.c;
      if (next && next.kind === 'jump') dash(top, node(next));
    } else {
      const v = { x: a.x, y: top.y };
      dash(a, v);
      dash(v, next && next.kind === 'jump' ? node(next) : top);
    }
  });
  // Where a dashed line meets a session, the wedge's corner on the outside of that turn is rounded, so
  // the snake's outer side runs smooth. Into a session from the right, the dash runs in along the base and
  // curls round the line's corner and up it; from the left, the far corner of the base is rounded. Out of
  // a tip to the right, the line rounds over into the dash; to the left, the tip's point is rounded off.
  if (ROUNDED) for (const p of chains) {
    const n = p.length - 1, s1 = starts.get(key(p[n])), s0 = tips.get(key(p[0]));
    if (s1) {
      const u = unit(sub(p[n], p[n - 1])), { a, top } = s1, tl = Math.min(FILLET, len(p[n], p[n - 1]) / 2, len(a, top) / 2, s1.c.x - a.x), w = unit(sub(top, a));   // the curl stays within the base
      if (u.x < -0.5) { s1.inner = { p: { x: a.x + tl, y: a.y }, q: { x: a.x + w.x * tl, y: a.y + w.y * tl } }; p[n] = s1.inner.p; }
      else if (u.x > 0.5) s1.foot = true;
    }
    if (s0) {
      const u = unit(sub(p[1], p[0])), { a, top } = s0, tl = Math.min(FILLET, len(p[0], p[1]) / 2, len(a, top) / 2), d = unit(sub(top, a));
      if (u.x > 0.5) { s0.tip = { p: { x: top.x - d.x * tl, y: top.y - d.y * tl }, q: { x: top.x + u.x * tl, y: top.y } }; p[0] = s0.tip.q; }
      else if (u.x < -0.5) s0.point = true;
    }
  }
  let wedges = '', lines = '';
  for (const s of sessions) {
    const { a, c, top, inner, tip } = s, dc = unit(sub(top, c)), d = unit(sub(top, a));
    // The wedge: base, outer edge, tip, back down its line, each rounded corner a curve with the corner as its handle.
    let f;
    if (s.foot) { const k = Math.min(FILLET, (c.x - a.x) * 0.9, len(c, top) / 2); f = M({ x: c.x - k, y: c.y }) + Q(c, { x: c.x + dc.x * k, y: c.y + dc.y * k }); }
    else f = M(c);
    if (tip) {   // cut off where the line's curve crosses the outer edge
      const side = (q) => (top.x - c.x) * (q.y - c.y) - (top.y - c.y) * (q.x - c.x), inside = side(a) > 0, pts = [];
      for (let k = 0; k <= 16; k++) { const t = k / 16, m = 1 - t, q = { x: m * m * tip.p.x + 2 * m * t * top.x + t * t * tip.q.x, y: m * m * tip.p.y + 2 * m * t * top.y + t * t * tip.q.y }; if ((side(q) > 0) !== inside) break; pts.push(q); }
      f += pts.reverse().map((q) => 'L' + pt(q)).join('');
    } else if (s.point) {
      const k = Math.min(FILLET, len(c, top), len(a, top)) * 0.5;
      f += 'L' + pt({ x: top.x - dc.x * k, y: top.y - dc.y * k }) + Q(top, { x: top.x - d.x * k, y: top.y - d.y * k });
    } else f += 'L' + pt(top);
    wedges += f + 'L' + pt(inner ? inner.q : a) + (inner ? Q(a, inner.p) : '') + 'Z';
    lines += (inner ? M(inner.p) + Q(a, inner.q) : M(a)) + 'L' + pt(tip ? tip.p : top) + (tip ? Q(top, tip.q) : '');
  }
  if (ev.length) {
    if (ev[0].kind !== 'play') plot.append(svgEl('path', { class: 'tail', d: `M${X(ev[0].to)} ${ev[0].y}V${box.height - 14}` }));
    plot.append(svgEl('path', { class: 'wedge', d: wedges }), svgEl('path', { class: 'dash', d: chains.map(path).join('') }), svgEl('path', { class: 'line', d: lines }));
  }

  // Update the rows newest first, preserving focus and hover when the plot changes.
  const old = new Map([...root.querySelectorAll('.ev')].map((row) => [row.dataset.key, row]));
  let previous = plot;
  const dayOf = (t) => new Date(t).toDateString();
  let lastDay = dayOf(now);
  plot.append(svgEl('text', { class: 'clock', ...clockAt, y: box.top + 4 }, 'now'));
  for (let i = ev.length - 1; i >= 0; i--) {
    const e = ev[i], x = X(e.to), above = ev[i + 1] ? ev[i + 1].y : box.top, below = i ? ev[i - 1].y : e.y + 60;
    const half = Math.min(27, (e.y - above) / 2, (below - e.y) / 2);
    const d = e.to - e.from, jump = e.kind === 'jump';
    const what = !jump ? (e.kind === 'play' ? 'Played' : 'Paused')
      : `Jumped ${d < 0 ? 'back' : 'forward'} ${fmt(Math.abs(d))}${e.n > 1 ? ' in ' + e.n + ' skips' : ''}${e.on ? ' and played' : ''}`;
    const words = `${what} at ${clock(e.when)}. ${fmt(e.to)}${chap(e.to) ? ', ' + chap(e.to) : ''}.`;
    const id = e.kind + '-' + e.when, row = old.get(id) || eventRow(id);
    old.delete(id);
    if (previous.nextElementSibling !== row) previous.after(row);
    previous = row;
    row.setAttribute('aria-label', words);
    row.dataset.to = e.to;
    row.dataset.y = e.y;
    const band = row.firstElementChild, g = row.lastElementChild;
    band.setAttribute('y', e.y - half);
    band.setAttribute('width', W - 12);
    band.setAttribute('height', half * 2);
    g.replaceChildren();
    const pair = jump && e.on, first = mirror && pair ? W - GUT - 33 : gx(GUT + 17);   // read left to right on either side
    g.append(icon(jump ? (d < 0 ? 'back' : 'fwd') : e.kind, first, e.y));
    if (pair) g.append(icon('play', first + 16, e.y));
    if (!(i && Math.abs(e.to - ev[i - 1].to) < 30)) {   // still where the event below left it: the place is already named there
      // Clear of everything at the event: the line from below (at the place a jump left from), the jump's
      // dashes along this row, the line going on up, and a session's wedge above it. On the side with room
      // for all of it, the one away from the bend first; where neither has, on the roomier side, the
      // chapter's name shortened to fit, measured as it will be drawn.
      const fx = jump ? X(e.from) : x, l0 = Math.min(x, fx), r0 = Math.max(x, fx, e.on ? e.corner.x : x);
      const room = { L: l0 - LABEL - lo, R: hi - r0 - LABEL }, time = fmt(e.to), full = chap(e.to);
      const need = (n) => Math.max(measure(time, 13), measure(n, 11.5));
      const first = e.on || fx > x ? 'L' : 'R', other = first === 'L' ? 'R' : 'L';
      const side = need(full) <= room[first] ? first : need(full) <= room[other] ? other : room.L > room.R ? 'L' : 'R';
      // The name is never shortened: too long for the room beside the line, it goes onto more lines (no
      // narrower than 96 px), and where it still doesn't fit it runs over the lines, kept inside the drawer.
      const right = side === 'R', lines = wrap(full, clamp(room[side], 96, hi - lo)), w = Math.max(measure(time, 13), ...lines.map((l) => measure(l, 11.5)));
      const lx = right ? Math.min(r0 + LABEL, hi - w) : Math.max(l0 - LABEL, lo + w), anchor = right ? 'start' : 'end';
      const ch = svgEl('text', { class: 'ch', x: lx, y: e.y + 13, 'text-anchor': anchor });
      lines.forEach((l, k) => ch.append(svgEl('tspan', { x: lx, dy: k ? 14 : 0 }, l)));
      g.append(svgEl('text', { class: 'at', x: lx, y: e.y - 3, 'text-anchor': anchor }, time), ch);
    }
    const day = dayOf(e.when);
    if (day !== lastDay) g.append(svgEl('text', { class: 'day', ...clockAt, y: e.y - 9 }, new Date(e.when).toLocaleDateString([], { weekday: 'short' })));
    g.append(svgEl('text', { class: 'clock', ...clockAt, y: e.y + 3.5 }, clock(e.when)));
    lastDay = day;
  }
  old.forEach((row) => row.remove());
  if (sel && !sel.isConnected) unpick();
  // Now: its place beside it, the name whole, kept inside the drawer as the events' are.
  const hx = head.x, roomR = hi - hx - 11, roomL = hx - 11 - lo, full = chap(pos);
  const right = measure(full, 11.5) <= roomR || roomR >= roomL, anchor = right ? 'start' : 'end';
  const rows = wrap(full, clamp(right ? roomR : roomL, 96, hi - lo)), w = Math.max(measure(fmt(pos), 13), ...rows.map((l) => measure(l, 11.5)));
  const lx = right ? Math.min(hx + 11, hi - w) : Math.max(hx - 11, lo + w);
  const ch = svgEl('text', { class: 'ch', x: lx, y: head.y + 13, 'text-anchor': anchor });
  rows.forEach((l, k) => ch.append(svgEl('tspan', { x: lx, dy: k ? 14 : 0 }, l)));
  // While playing the halo beats behind a still dot: SVG's own animation, its radius changed rather than
  // scaled, timed by the drawing's clock, which runs on while the history is drawn again, so the beat
  // goes on unbroken. (Not `.head`: borky.css moves any `.playing .head`.)
  const halo = svgEl('circle', { class: 'pulse', cx: hx, cy: head.y, r: 8 }), dot = svgEl('circle', { class: 'nowdot', cx: hx, cy: head.y, r: 4 });
  if (!bookPaused() && !calm.matches) {
    const beat = (el, name, values) => el.append(svgEl('animate', { attributeName: name, values, dur: '1.8s', begin: '0s', repeatCount: 'indefinite', calcMode: 'spline', keyTimes: '0;0.5;1', keySplines: '0.45 0 0.55 1;0.45 0 0.55 1' }));
    beat(halo, 'r', '7;10;7'); beat(halo, 'opacity', '0.28;0.1;0.28');
  }
  plot.append(halo, dot,
    svgEl('text', { class: 'at', x: lx, y: head.y - 1, 'text-anchor': anchor }, fmt(pos)), ch);
}

// ---------- the drawer ----------
function render() {
  if (!cur || !$('histDlg').open) return;
  draw($('histSvg'), cur.book);
  placeGo();
}
// Two steps back: a tap picks a row (again, or anywhere else, lets it go); Go makes the move.
function pick(row) {
  const again = sel === row;
  unpick();
  if (again) return;
  sel = row;
  sel.setAttribute('aria-pressed', 'true');
  placeGo();
  $('histGo').focus({ preventScroll: true });
}
function unpick() {
  if (sel) sel.setAttribute('aria-pressed', 'false');
  sel = null;
  $('histGo').hidden = true;
}
// Go sits just outside the drawer, level with the picked row. It scrolls with the row.
function placeGo() {
  if (!sel) return;
  const go = $('histGo');
  go.hidden = false;
  go.style.top = sel.dataset.y + 'px';
  go.setAttribute('aria-label', 'Go to ' + fmt(Number(sel.dataset.to)));
}
$('histGo').addEventListener('click', () => {
  if (!sel || !cur) return;
  const t = Number(sel.dataset.to);
  unpick();
  seek(t);
  toast('Moved to ' + fmt(t));
  render();
  $('histScroll').scrollTo({ top: 0, behavior: 'smooth' });
});
$('histSvg').addEventListener('click', unpick);
// On a phone, a tap on the dimmed player beside the drawer closes it.
$('histDlg').addEventListener('click', (e) => {
  const d = $('histDlg');
  if (!d.classList.contains('panel') && (e.target === d || e.target === $('histScroll'))) closeSheet(d);
});
// …and so does a swipe to the right: the drawer follows the finger, and past a third of its width, or
// with a flick, it goes; otherwise it springs back. Up and down is left to the scrolling.
{
  const d = $('histDlg');
  let g = null;
  d.addEventListener('touchstart', (e) => {
    g = null;
    if (d.classList.contains('panel') || d.classList.contains('closing') || e.touches.length !== 1) return;
    g = { x: e.touches[0].clientX, y: e.touches[0].clientY, at: e.timeStamp, dx: 0, on: false };
  }, { passive: true });
  d.addEventListener('touchmove', (e) => {
    if (!g) return;
    const dx = e.touches[0].clientX - g.x, dy = e.touches[0].clientY - g.y;
    if (!g.on) {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      if (dx <= 0 || Math.abs(dy) > Math.abs(dx)) { g = null; return; }
      g.on = true;
      d.classList.add('dragging'); d.style.transition = 'none';
    }
    if (e.cancelable) e.preventDefault();
    g.dx = Math.max(0, dx);
    d.style.transform = `translateX(${g.dx}px)`;
  }, { passive: false });
  const release = (e) => {
    const was = g;
    g = null;
    if (!was || !was.on) return;
    d.classList.remove('dragging');
    const speed = was.dx / Math.max(1, e.timeStamp - was.at), w = $('histBody').offsetWidth;
    if (e.type === 'touchend' && (was.dx > w / 3 || (speed > 0.5 && was.dx > 30))) { d.style.transition = ''; closeSheet(d); return; }
    d.style.transition = 'transform 0.2s';
    d.style.transform = '';
    setTimeout(() => { d.style.transition = ''; }, 220);
  };
  d.addEventListener('touchend', release);
  d.addEventListener('touchcancel', release);
}
$('histDlg').addEventListener('keydown', (k) => { if (k.key === 'Escape' && sel) { k.preventDefault(); k.stopPropagation(); unpick(); } });
$('histDlg').addEventListener('close', unpick);
$('histClose').addEventListener('click', () => closeSheet($('histDlg')));
$('histBtn').hidden = !HISTORY;
$('histBtn').addEventListener('click', () => {
  if (!cur) return;
  tick();
  unpick();
  openSheet($('histDlg'));
  $('histScroll').scrollTop = 0;
  requestAnimationFrame(render);   // once the drawer has its width
});
addEventListener('resize', () => { if ($('histDlg').open) render(); });
