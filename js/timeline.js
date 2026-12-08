// The player's timeline, on a phone and on a wide screen alike: the chapter's line, split around a
// drawn handle (the slider's own is there to be dragged, unseen), with a bookmark on the line for each
// bookmark in the chapter (one's own and the others', in their colours) and a picture for each picture
// or table; pointing at a bookmark (a tap on a phone) shows its quote. And the mini player's bar,
// with the bookmarks in the stretch it spans hanging from it.

import { estimateTime } from './figures.js';
import { readerColor, selectQuote } from './follow.js';
import { chapterAt, cur, play, seek } from './player.js';
import { miniSpan } from './screens.js';
import { pinIcon } from './trim.js';
import { $, audio, bookTime, el, fmt, icon } from './ui/dom.js';
import { log } from './log.js';

const PICTURE = 'M4 5h16v14H4zM4 16l4.5-4.5 4 4 3-3L20 17';
const track = $('deskTicks');

// Every bookmark of the open book: one's own (s null) and, in a shared book, the others' (s their entry).
function marks() {
  const list = cur.book.marks.map((m) => ({ m, s: null }));
  for (const s of cur.shared || []) for (const m of s.marks || []) list.push({ m, s });
  return list;
}

// How far along the chapter is, from the slider's own (see #deskTicks in index.html).
function fill() {
  const f = $('scrub').style.getPropertyValue('--f');
  if (track.style.getPropertyValue('--f') !== f) track.style.setProperty('--f', f);
}
document.addEventListener('input', (e) => { if (e.target.id === 'scrub') fill(); });   // after dom.js has set the slider's own

// The handle grows under the pointer, and while it is dragged, not whenever the pointer is over the line.
let dragging = false;
const onDot = (e) => {
  const d = track.querySelector('.dot');
  if (!d) return;
  const r = d.getBoundingClientRect();
  track.classList.toggle('ondot', dragging || (e.pointerType === 'mouse' && Math.hypot(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2)) < 12));
};
$('scrub').addEventListener('pointermove', onDot);
$('scrub').addEventListener('pointerdown', (e) => { dragging = true; onDot(e); });
for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, () => { if (dragging) { dragging = false; track.classList.remove('ondot'); } });
$('scrub').addEventListener('pointerleave', () => { if (!dragging) track.classList.remove('ondot'); });

// What is in the chapter being read, on its line: a click on one goes to it (with a mouse; on a
// phone the line is the slider's, and they are only shown).
function drawTicks(c) {
  const len = Math.max(1, c.end - c.start);
  track.replaceChildren(el('i', 'dot'));
  const at = (cls, inner, t, label, run) => {
    const b = el('button', 'tick ' + cls);
    b.type = 'button'; b.setAttribute('aria-label', label); b.title = label; b.append(inner);
    b.style.setProperty('--x', ((t - c.start) / len).toFixed(4));
    b.addEventListener('click', run);
    track.append(b);
    return b;
  };
  if (cur.text && cur.meta && cur.meta.figures) cur.meta.figures.forEach((f) => {
    const t = estimateTime(f.at);
    if (t >= c.start && t < c.end) at('fig', icon(PICTURE), t, (f.kind === 'table' ? 'Table' : 'Picture') + ', about ' + fmt(t), () => seek(t));
  });
  for (const { m, s } of marks()) {
    if (m.t < c.start || m.t >= c.end) continue;
    const p = pinIcon(); p.removeAttribute('role'); p.removeAttribute('aria-label');
    const who = s ? m.who || s.name || 'Someone' : '';
    const go = () => {
      hideTip();
      seek(m.t - 1);
      if (document.documentElement.classList.contains('follow') && !document.documentElement.classList.contains('qlist')) selectQuote(m.id, false, true);
    };
    // with a mouse, pointing shows the quote and a click goes there; on a phone a tap shows it and a
    // second tap (or its Play) goes there
    const b = at('bm', p, m.t, (s ? who + '’s bookmark' : 'Your bookmark') + ' at ' + fmt(m.t), () => {
      if (!hover.matches && tipFor !== m) { showTip(b, m, s, go); return; }
      go();
    });
    b.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse' && hover.matches) showTip(b, m, s, go); });
    b.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && hover.matches) hideTip(); });
    b.style.color = readerColor(s);
  }
}

// A bookmark's quote and note, over the timeline: beside the bookmark with a mouse, across the
// screen on a phone.
const hover = window.matchMedia('(hover: hover) and (pointer: fine)');
const tip = document.body.appendChild(el('div', 'ticktip'));
tip.id = 'tickTip'; tip.hidden = true; tip.setAttribute('role', 'tooltip');
let tipFor = null;
function hideTip() { tip.hidden = true; tipFor = null; }
function showTip(b, m, s, go) {
  tipFor = m;
  const head = el('div', 'tiphead');
  const who = el('b', '', s ? m.who || s.name || 'Someone' : 'You');
  who.style.color = readerColor(s);
  head.append(who, el('span', 'muted', ' · ' + fmt(m.t)));
  const text = m.status === 'done' ? (m.before || '') + (m.after || '') : m.transcript || '';
  const q = el('p', 'tipquote', text ? '“' + text.trim() + '”' : m.status === 'pending' || m.status === 'working' ? 'Finding the quote…' : 'Not in the book text.');
  tip.replaceChildren(head, q);
  if (m.note) tip.append(el('p', 'tipnote', m.note));
  if (!hover.matches) {
    const playBtn = el('button', 'tipgo', 'Go there');
    playBtn.type = 'button';
    playBtn.addEventListener('click', () => { go(); play(); });
    tip.append(playBtn);
  }
  tip.hidden = false;
  const r = b.getBoundingClientRect(), w = tip.offsetWidth;
  tip.style.bottom = (window.innerHeight - r.top + 8) + 'px';
  tip.style.left = hover.matches ? Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + 'px' : '';
  log('timeline: preview of a bookmark');
}
// a tap anywhere else, a scroll or a new chapter puts it away
document.addEventListener('pointerdown', (e) => { if (!tip.hidden && !tip.contains(e.target) && !e.target.closest('.tick.bm')) hideTip(); }, true);
window.addEventListener('resize', hideTip);

// The mini player's bar (the chapter or the whole book, as the lock screen's): its bookmarks hang
// from it, a little over its edge.
function drawMini(span) {
  const box = $('miniMarks');
  box.replaceChildren();
  for (const { m, s } of marks()) {
    if (m.t < span.start || m.t >= span.start + span.length) continue;
    const p = el('i', 'minipin');
    p.style.setProperty('--x', Math.min(1, (m.t - span.start) / span.length).toFixed(4));
    p.style.color = readerColor(s);
    box.append(p);
  }
}

let drawn = '', miniDrawn = '';
function render() {
  if (!cur) return;
  const sig = marks().map(({ m }) => m.id + ':' + m.t).join('|') + '#' + (cur.meta && cur.meta.figures ? cur.meta.figures.length : 0) + '#' + !!cur.text;
  if (!$('player').hidden) {
    const c = chapterAt(cur.book, bookTime() || cur.book.position || 0), key = c.i + '#' + sig;
    if (key !== drawn) { drawn = key; hideTip(); drawTicks(c); }
    fill();
  }
  if (!$('mini').hidden) {
    const span = miniSpan(cur.book, bookTime() || cur.book.position || 0), key = span.chapter + '#' + sig;
    if (key !== miniDrawn) { miniDrawn = key; drawMini(span); }
  }
}
audio.addEventListener('timeupdate', render);
setInterval(render, 1000);
for (const id of ['player', 'mini']) new MutationObserver(() => { drawn = ''; render(); }).observe($(id), { attributes: true, attributeFilter: ['hidden'] });
