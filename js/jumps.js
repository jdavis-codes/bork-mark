// The jump list: each time the place is moved (a skip, a chapter chosen, a drag along the
// timeline, a bookmark, a search result, a figure), where it left from is kept, and Back
// (#jumpBack, beside the skip buttons) returns there, one jump at a time.

import { chapterAt, cur, seek } from './player.js';
import { save } from './state.js';
import { $, audio, bookTime, fmt, setText, toast } from './ui/dom.js';
import { showMenu } from './ui/menu.js';

const NEAR = 1;            // seconds: less than this is no move at all
const KEEP = 60;           // jumps kept for a book
const SHOWN = 30 * 60000;  // Back is offered for this long after the last jump

// book.jumps: [{ from, to, when }], oldest first; book.jumpsWhen is when the list last changed,
// which decides between this device's list and the one in a shared folder (shared.js).
// Others told of each move noted (history.js ends a stretch of listening there).
const told = [];
export const onJump = (fn) => { told.push(fn); };
// Called by `seek` with where the place was and where it is going.
export function noteJump(from, to) {
  if (!cur || Math.abs(to - from) < NEAR) return;
  const b = cur.book, list = b.jumps || (b.jumps = []), now = Date.now();
  list.push({ from: Math.round(from), to: Math.round(to), when: now });   // every move its own entry, skips too: nothing is grouped
  if (list.length > KEEP) list.splice(0, list.length - KEEP);
  b.jumpsWhen = now;
  save();
  for (const fn of told) fn(from, to);
  renderJump();
}
const latest = () => { const l = cur && cur.book.jumps; return l && l.length ? l[l.length - 1] : null; };
// Back: to where the last jump left from, and that jump is forgotten.
export function jumpBack() {
  const j = latest();
  if (!j) return;
  cur.book.jumps.pop(); cur.book.jumpsWhen = Date.now();
  const d = j.from - bookTime();
  seek(j.from, true);
  save();
  renderJump();
  toast((d < 0 ? 'Back ' : 'Forward ') + fmt(Math.abs(d)) + ', to where you were');
}
// How far the last jump's starting place is from here: −1:30 behind, +2:10 ahead. The player already
// says where in the book this is, so the button gives the distance, not a time of its own.
const delta = (j) => { const d = Math.round(j.from - bookTime()); return (d < 0 ? '−' : '+') + fmt(Math.abs(d)); };
// The button: shown for a while after a jump, saying how far back (or on) it goes.
export function renderJump() {
  const btn = $('jumpBack'), j = latest(), on = !!j && Date.now() - j.when < SHOWN;
  if (btn.hidden === on) btn.hidden = !on;
  if (!on) return;
  const by = delta(j);
  setText($('jumpBackTime'), by);
  const label = 'Back ' + by.slice(1) + (by[0] === '−' ? ' behind' : ' ahead') + ', to where you were before the last jump';
  if (btn.getAttribute('aria-label') !== label) { btn.setAttribute('aria-label', label); btn.title = label; }
}
// …which changes as the book plays: the label follows, written only when it changes.
audio.addEventListener('timeupdate', () => { if (cur && !$('jumpBack').hidden) renderJump(); });
setInterval(() => { if (cur) renderJump(); }, 60000);
// A tap goes back. Held, or with the other mouse button: the list, to go to any place left from.
const ago = (when) => { const m = Math.round((Date.now() - when) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' d ago'; };
function showList() {
  const list = [...(cur.book.jumps || [])].reverse().slice(0, 12);
  if (!list.length) return;
  const c = (t) => { const x = chapterAt(cur.book, t); return x.count > 1 ? ' · ' + String(x.title).slice(0, 28) : ''; };
  showMenu($('jumpBack').getBoundingClientRect(), list.map((j) => ({ label: fmt(j.from) + c(j.from) + ' · ' + ago(j.when), run: () => { seek(j.from); toast('Moved to ' + fmt(j.from)); } })), { clear: matchMedia('(min-width: 1000px)').matches });
}
let held = null, wasHeld = false;
$('jumpBack').addEventListener('pointerdown', () => { wasHeld = false; clearTimeout(held); held = setTimeout(() => { wasHeld = true; showList(); }, 550); });
for (const type of ['pointerup', 'pointerleave', 'pointercancel']) $('jumpBack').addEventListener(type, () => clearTimeout(held));
$('jumpBack').addEventListener('contextmenu', (e) => { e.preventDefault(); clearTimeout(held); if (!wasHeld) { wasHeld = true; showList(); } });
$('jumpBack').addEventListener('click', () => { if (wasHeld) { wasHeld = false; return; } jumpBack(); });
// What a move to `t` would be, for a button that makes it: the time, and how far from here.
export function jumpWords(t) {
  const now = bookTime(), d = t - now, a = chapterAt(cur.book, now).i, z = chapterAt(cur.book, t).i, n = Math.abs(z - a);
  return { at: fmt(t), from: (d < 0 ? '−' : '+') + fmt(Math.abs(d)) + (n ? ', ' + n + (n === 1 ? ' chapter ' : ' chapters ') + (z > a ? 'on' : 'back') : '') };
}
