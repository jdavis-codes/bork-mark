// The jump list: each time the place is moved (a skip, a chapter chosen, a drag along the
// timeline, a bookmark, a search result, a figure), where it left from is kept, and Back
// (#jumpBack, beside the skip buttons) returns there, one jump at a time; Forward (#jumpFwd, on the
// other side) undoes a Back, until a new move is made.

import { chapterAt, cur, seek } from './player.js';
import { save } from './state.js';
import { $, bookTime, fmt, setText, toast } from './ui/dom.js';
import { showMenu } from './ui/menu.js';

const NEAR = 1;            // seconds: less than this is no move at all
const KEEP = 60;           // jumps kept for a book
const SHOWN = 30 * 60000;  // Back is offered for this long after the last jump

// book.jumps: [{ from, to, when }], oldest first; book.jumpsWhen is when the list last changed,
// which decides between this device's list and the one in a shared folder (shared.js).
// Called by `seek` with where the place was and where it is going.
export function noteJump(from, to) {
  if (!cur || Math.abs(to - from) < NEAR) return;
  const b = cur.book, list = b.jumps || (b.jumps = []), now = Date.now();
  list.push({ from: Math.round(from), to: Math.round(to), when: now });   // every move its own entry, skips too: nothing is grouped
  b.ahead = [];   // a new move: nothing to go forward to
  if (list.length > KEEP) list.splice(0, list.length - KEEP);
  b.jumpsWhen = now;
  save();
  renderJump();
}
const latest = () => { const l = cur && cur.book.jumps; return l && l.length ? l[l.length - 1] : null; };
// Back: to where the last jump left from, and that jump is forgotten.
export function jumpBack() {
  const j = latest();
  if (!j) return;
  const b = cur.book, here = bookTime();
  b.jumps.pop(); b.jumpsWhen = Date.now();
  (b.ahead || (b.ahead = [])).push({ at: Math.round(here), from: j.from, when: Date.now() });   // Forward comes back here
  seek(j.from, true);
  save();
  renderJump();
  toast('Back to ' + fmt(j.from));
}
// Forward: to where the last Back left from, and the jump is put back on the list.
export function jumpForward() {
  const b = cur && cur.book, f = b && b.ahead && b.ahead[b.ahead.length - 1];
  if (!f) return;
  b.ahead.pop();
  b.jumps.push({ from: Math.round(bookTime()), to: f.at, when: Date.now() }); b.jumpsWhen = Date.now();
  seek(f.at, true);
  save();
  renderJump();
  toast('Forward to ' + fmt(f.at));
}
// The buttons: Back shown for a while after a jump, Forward for a while after a Back, each saying where it goes.
export function renderJump() {
  renderForward();
  const btn = $('jumpBack'), j = latest(), on = !!j && Date.now() - j.when < SHOWN;
  if (btn.hidden === on) btn.hidden = !on;
  if (!on) return;
  setText($('jumpBackTime'), fmt(j.from));
  const label = 'Back to ' + fmt(j.from) + ', where you were before the last jump';
  if (btn.getAttribute('aria-label') !== label) { btn.setAttribute('aria-label', label); btn.title = label; }
}
function renderForward() {
  const btn = $('jumpFwd'), a = cur && cur.book.ahead, f = a && a[a.length - 1], on = !!f && Date.now() - f.when < SHOWN;
  if (btn.hidden === on) btn.hidden = !on;
  if (!on) return;
  setText($('jumpFwdTime'), fmt(f.at));
  const label = 'Forward to ' + fmt(f.at) + ', where you were before going back';
  if (btn.getAttribute('aria-label') !== label) { btn.setAttribute('aria-label', label); btn.title = label; }
}
$('jumpFwd').addEventListener('click', () => jumpForward());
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
