// The player's timeline, on a phone and on a wide screen alike: the chapter's line, split around a
// drawn handle (the slider's own is there to be dragged, unseen), with a bookmark on the line for each
// bookmark in the chapter (one's own and the others', in their colours) and a picture for each picture
// or table; pointing at one (a tap on a phone) shows its quote or picture. And the mini player's bar,
// with the bookmarks in the stretch it spans hanging from it.

import { estimateTime, jumpToFigure } from './figures.js';
import { stored } from './storage.js';
import { figureName, openFigure } from './viewer.js';
import { readerColor, selectQuote } from './follow.js';
import { chapterAt, cur, play, seek } from './player.js';
import { miniSpan } from './screens.js';
import { pinIcon } from './trim.js';
import { showMark } from './marks.js';
import { $, audio, bookTime, el, fmt, icon } from './ui/dom.js';
import { log } from './log.js';

// Fill the same visible height as the bookmark within the 24-unit icon box.
const PICTURE = 'M2 2.5h20v19H2zM2 17l6-6 5 5 4-4 5 5';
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

// Use the unscaled circle for hover. Its shadow, cutout and animation never enlarge the target.
function bindDot(input, ticks = input) {
  let dragging = false;
  input.addEventListener('pointermove', (e) => {
    if (dragging || e.pointerType !== 'mouse') return;
    const dot = ticks.querySelector('.dot');
    if (!dot) return;
    const r = dot.getBoundingClientRect();
    const distance = Math.hypot(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2));
    ticks.classList.toggle('ondot', e.target === input && distance <= dot.offsetWidth / 2);
  });
  input.addEventListener('pointerleave', () => { if (!dragging) ticks.classList.remove('ondot'); });
  input.addEventListener('pointerdown', (e) => {
    if (e.target !== input) return;
    dragging = true;
    ticks.classList.add('ondot');
  });
  for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, () => {
    if (dragging) { dragging = false; ticks.classList.remove('ondot'); }
  });
}
bindDot($('scrub'), track);
bindDot($('libTrack'));

// What is in the chapter being read, on its line: a click on one goes to it (with a mouse; on a
// phone the line is the slider's, and they are only shown). Bookmarks that would overlap are drawn
// as one with their number, and pictures likewise; a bookmark and a picture that would overlap
// stand side by side, and either shows both. One that stands for several lists them, to choose from.
const NEAR = 15;   // px: closer than this, two of them overlap
const PAIR = 17;   // px between a picture and a bookmark set side by side
function drawTicks(c) {
  const len = Math.max(1, c.end - c.start), wide = Math.max(1, track.clientWidth - 14);
  track.replaceChildren(el('i', 'dot'));
  // everything there, as { kind, t, label, color, key, fill(box), go }
  const all = [];
  if (cur.text && cur.meta && cur.meta.figures) cur.meta.figures.forEach((f, i) => {
    const t = estimateTime(f.at);
    if (t < c.start || t >= c.end) return;
    const what = f.kind === 'table' ? 'Table' : 'Picture', mine = cur;
    all.push({ kind: 'fig', t, key: f, label: what + ', about ' + fmt(t), fill: (box, small) => {
      const head = el('div', 'tiphead');
      head.append(el('b', '', figureName(f, i)), el('span', 'muted', ' · ' + what + (small ? '' : ', about ' + fmt(t))));   // in a list, its button has the time
      box.append(head);   // (a caption that only says what it is, "Images", has already given way to the name)
      if (f.kind === 'table') return;
      // the picture, which opens it whole in the viewer
      const frame = el('button', 'tippic' + (small ? ' small' : ''));
      frame.type = 'button'; frame.setAttribute('aria-label', 'Open ' + figureName(f, i));
      frame.addEventListener('click', (e) => { e.stopPropagation(); hideTip(); openFigure(i); });
      box.append(frame);
      stored(mine.book.id, 'img-' + f.img).then((file) => {
        if (!file || !frame.isConnected) return;
        const img = el('img'), url = URL.createObjectURL(file);
        tipUrls.push(url); img.alt = ''; img.src = url;
        frame.append(img);
      });
    }, go: () => { hideTip(); jumpToFigure(i); } });   // placed by listening, as from the Figures sheet
  });
  for (const { m, s } of marks()) {
    if (m.t < c.start || m.t >= c.end) continue;
    const who = s ? m.who || s.name || 'Someone' : '';
    all.push({ kind: 'bm', t: m.t, key: m, color: readerColor(s), label: (s ? who + '’s bookmark' : 'Your bookmark') + ' at ' + fmt(m.t), fill: (box) => {
      const head = el('div', 'tiphead');
      const name = el('b', '', s ? who : 'You');
      name.style.color = readerColor(s);
      head.append(name, el('span', 'muted', ' · ' + fmt(m.t)));
      const text = m.status === 'done' ? (m.before || '') + (m.after || '') : m.transcript || '';
      box.append(head, el('p', 'tipquote', text ? '“' + text.trim() + '”' : m.status === 'pending' || m.status === 'working' ? 'Finding the quote…' : 'Not in the book text.'));
      if (m.note) box.append(el('p', 'tipnote', m.note));
    // on a phone, the way to trim it or write a note: its card in the Bookmarks sheet (the desk has it in the margin)
    }, open: hover.matches ? null : () => { hideTip(); showMark(m.id); }, go: () => {
      hideTip();
      seek(m.t - 1);
      if (document.documentElement.classList.contains('follow') && !document.documentElement.classList.contains('qlist')) selectQuote(m.id, false, true);
    } });
  }
  // those of one kind that would overlap become one, at their middle
  const px = (t) => (t - c.start) / len * wide;
  const groups = [];
  for (const kind of ['fig', 'bm']) {
    let g = null;
    for (const it of all.filter((x) => x.kind === kind).sort((x, y) => x.t - y.t)) {
      if (g && px(it.t) - px(g.items[g.items.length - 1].t) < NEAR) g.items.push(it);
      else groups.push(g = { kind, items: [it], dx: 0, with: null });
    }
  }
  for (const g of groups) g.x = g.items.reduce((n, it) => n + px(it.t), 0) / g.items.length;
  // a picture and a bookmark that would overlap: side by side about their middle, the earlier first
  const figs = groups.filter((g) => g.kind === 'fig'), bms = groups.filter((g) => g.kind === 'bm');
  for (const f of figs) {
    const b = bms.filter((x) => !x.with && Math.abs(x.x - f.x) < NEAR).sort((x, y) => Math.abs(x.x - f.x) - Math.abs(y.x - f.x))[0];
    if (!b) continue;
    const mid = (f.x + b.x) / 2, first = f.items[0].t <= b.items[0].t ? f : b, second = first === f ? b : f;
    first.dx = mid - PAIR / 2 - first.x; second.dx = mid + PAIR / 2 - second.x;
    f.with = b; b.with = f;
  }
  for (const g of groups) {
    const list = g.with ? [...g.items, ...g.with.items].sort((x, y) => x.t - y.t) : g.items, one = list.length === 1 ? list[0] : null;
    const b = el('button', 'tick ' + g.kind), label = one ? one.label : g.items.length === 1 ? g.items[0].label : g.items.length + (g.kind === 'bm' ? ' bookmarks' : ' pictures and tables') + ' near ' + fmt(g.items[0].t);
    b.type = 'button'; b.setAttribute('aria-label', label); b.title = label;
    if (g.kind === 'bm') { const p = pinIcon(); p.removeAttribute('role'); p.removeAttribute('aria-label'); b.append(p); b.style.color = g.items[0].color; } else b.append(icon(PICTURE));
    if (g.items.length > 1) b.append(el('small', 'count', String(g.items.length)));
    b.style.setProperty('--x', (g.x / wide).toFixed(4));
    if (g.dx) b.style.setProperty('--dx', g.dx.toFixed(1) + 'px');
    // with a mouse, pointing at one shows what it is and a click goes there; on a phone a tap shows it,
    // and a second tap (or the preview's Jump here) goes there. Several: the list, each one a choice.
    const key = one ? one.key : list.map((x) => x.key);
    b.addEventListener('click', () => { if (!one) showTip(b, key, list, true); else if (!hover.matches && tipFor !== key) showTip(b, key, list); else one.go(); });
    b.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse' && hover.matches && !pinned) showTip(b, key, list); });
    b.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && hover.matches && !pinned) leaveTip(); });
    track.append(b);
  }
}
new ResizeObserver(() => { drawn = ''; }).observe(track);   // what overlaps depends on how wide the line is

// What a bookmark or picture on the timeline is (its quote and note, or the picture), over the
// timeline: beside it with a mouse, across the screen on a phone, with Jump here.
const hover = window.matchMedia('(hover: hover) and (pointer: fine)');
const tip = document.body.appendChild(el('div', 'ticktip'));
tip.id = 'tickTip'; tip.hidden = true; tip.setAttribute('role', 'tooltip');
let tipFor = null, tipUrls = [], pinned = false, leaving = null;   // pinned: opened by a click on one that stands for several, and stays until something is chosen
function hideTip() {
  clearTimeout(leaving);
  tip.hidden = true; tipFor = null; pinned = false;
  tip.classList.remove('choose');
  for (const u of tipUrls) URL.revokeObjectURL(u);
  tipUrls = [];
}
// With a mouse the pointer may cross from a mark to its list: it is put away a moment after leaving both.
function leaveTip() { clearTimeout(leaving); leaving = setTimeout(() => { if (!pinned) hideTip(); }, 220); }
tip.addEventListener('pointerenter', () => clearTimeout(leaving));
tip.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && !pinned) leaveTip(); });
// list: what the mark stands for. One: its quote or picture (and Jump here on a phone). Several:
// each a row to choose. pin: keep it up until one is chosen or something else is clicked.
function showTip(b, key, list, pin) {
  hideTip();
  tipFor = key; pinned = !!pin;
  tip.replaceChildren();
  if (list.length === 1) {
    list[0].fill(tip);
    if (!hover.matches) {   // a phone: its buttons in a row at the foot, Open in Bookmarks beside Jump here
      const acts = el('div', 'tipacts'), jump = el('button', 'tipgo', 'Jump here');
      if (list[0].open) {
        const open = el('button', 'tipgo tipopen', 'Open in Bookmarks');
        open.type = 'button';
        open.addEventListener('click', (e) => { e.stopPropagation(); list[0].open(); });
        acts.append(open);
      }
      jump.type = 'button';
      jump.addEventListener('click', () => { list[0].go(); play(); });
      acts.append(jump);
      tip.append(acts);
    }
  } else {
    tip.classList.add('choose');
    // what is in it, first: how many of each
    const nb = list.filter((x) => x.kind === 'bm').length, nf = list.length - nb;
    const count = el('div', 'tipcount');
    count.setAttribute('aria-label', [nb && nb + (nb === 1 ? ' bookmark' : ' bookmarks'), nf && nf + (nf === 1 ? ' picture or table' : ' pictures and tables')].filter(Boolean).join(' and '));
    const n = (svg, k) => { const x = el('span', 'n'); x.setAttribute('aria-hidden', 'true'); x.append(svg, String(k)); count.append(x); };
    if (nb) { const p = pinIcon(); p.removeAttribute('role'); p.removeAttribute('aria-label'); n(p, nb); }
    if (nf) n(icon(PICTURE), nf);
    tip.append(count);
    // each one with its own way there: the time, at its top right; with a mouse the whole row goes too
    for (const it of list) {
      const row = el('div', 'tipopt'), go = el('button', 'tiprowgo');
      // how far from here, back or on (a picture's is a guess until it is listened for: ~); its own time is in its heading
      const d = it.t - bookTime(), far = (it.kind === 'fig' ? '~' : '') + (d < 0 ? '−' : '+') + fmt(Math.abs(d));
      go.type = 'button'; go.setAttribute('aria-label', 'Jump to ' + it.label + ', ' + far.replace('−', 'minus ') + ' from here');
      go.append(icon('M7 5v14l11-7z'), document.createTextNode(far));
      go.addEventListener('click', (e) => { e.stopPropagation(); it.go(); if (!hover.matches) play(); });
      const btns = el('div', 'tiprowbtns');   // at the row's top right: its jump, and under it Open
      btns.append(go);
      row.append(btns);
      if (it.open) {   // a bookmark on a phone: Open in Bookmarks, under its jump
        const open = el('button', 'tiprowgo tiprowopen');
        open.type = 'button'; open.setAttribute('aria-label', 'Open ' + it.label + ' in Bookmarks');
        const p = pinIcon(); p.removeAttribute('role'); p.removeAttribute('aria-label');
        open.append(p, document.createTextNode('Open'));
        open.addEventListener('click', (e) => { e.stopPropagation(); it.open(); });
        btns.append(open);
      }
      it.fill(row, true);
      if (hover.matches) row.addEventListener('click', () => it.go());
      tip.append(row);
    }
  }
  tip.hidden = false;
  const r = b.getBoundingClientRect(), w = tip.offsetWidth;
  tip.style.bottom = (window.innerHeight - r.top + 8) + 'px';
  tip.style.setProperty('--room', Math.max(160, r.top - 8 - 16) + 'px');   // no further up than the top of the screen, less a margin (index.html)
  tip.style.left = hover.matches ? Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + 'px' : '';
  log('timeline: preview' + (list.length > 1 ? ' of ' + list.length : ''));
}
// a tap anywhere else, a scroll or a new chapter puts it away
document.addEventListener('pointerdown', (e) => { if (!tip.hidden && !tip.contains(e.target) && !e.target.closest('.tick')) hideTip(); }, true);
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
