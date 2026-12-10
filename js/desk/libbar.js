// The library on a wide screen in the same frame as the player: the strip down the left edge, and
// the mini player made the player's bar (what is playing; back, play and forward over the timeline,
// with its bookmarks; speed, sleep and Bookmark). On a phone the mini player stays as it is.

import { addMark } from '../marks.js';
import { chapterAt, cur, pause, play, seek } from '../player.js';
import { pinIcon } from '../trim.js';
import { speedMenu, sleepMenu } from './menus.js';
import { closePanel } from './panels.js';
import { readerColor } from '../follow.js';
import { $, bookPaused, bookTime, el, fmt, icon, setAttr, setText } from '../ui/dom.js';

const wide = window.matchMedia('(min-width: 1000px) and (min-height: 560px)');
const PLAY = 'M8 5v14l11-7z', PAUSE = 'M7 5h4v14H7zM13 5h4v14h-4z';
export const atLibDesk = () => !!(wide.matches && $('player').hidden && !$('library').hidden);

// ---------- the strip ----------
const strip = el('nav', 'deskstrip');
strip.id = 'libStrip'; strip.setAttribute('aria-label', 'BorkMark');
const stripButton = (label, d, run) => {
  const b = el('button'); b.type = 'button'; b.setAttribute('aria-label', label); b.title = label;
  b.append(typeof d === 'string' ? icon(d) : d);
  b.addEventListener('click', run);
  strip.append(b);
  return b;
};
const home = stripButton('Library', 'M5 4h3v16H5zM10 4h3v16h-3zM15.4 4.6l2.9-.8 3.7 15.4-2.9.8z', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
home.setAttribute('aria-pressed', 'true');
const playing = stripButton('Open the player', 'M4 14v-2a8 8 0 0 1 16 0v2M4 14h3v6H6a2 2 0 0 1-2-2zM20 14h-3v6h1a2 2 0 0 0 2-2z', () => $('miniOpen').click());
strip.append(el('span', 'end'));
// Settings opens as a panel beside the strip, as in the player (panels.js); a second click closes it
const settingsBtn = stripButton('Settings', $('settingsBtn').querySelector('svg').cloneNode(true), () => {
  const d = $('settingsDlg');
  if (d.open && d.classList.contains('panel')) closePanel(d); else $('settingsBtn').click();
});
document.body.append(strip);

// ---------- the bar ----------
$('libBack').addEventListener('click', () => $('backward').click());
$('libFwd').addEventListener('click', () => $('forward').click());
$('libPlay').addEventListener('click', () => { if (bookPaused()) play(); else pause(); });
$('libMark').addEventListener('click', () => addMark());
$('libSpeed').addEventListener('click', () => speedMenu($('libSpeed')));
$('libSleep').addEventListener('click', () => sleepMenu($('libSleep')));

// The timeline, as the player's: the chapter being read, split around a drawn handle, with a bookmark on
// the line for each bookmark in it; a click or a drag on it goes there.
const track = $('libTrack'), dot = el('i', 'dot');
let chap = -1, marksDrawn = '';
function drawMarks(c) {
  const b = cur.book, len = Math.max(1, c.end - c.start), list = b.marks.map((m) => ({ m, s: null }));
  for (const s of cur.shared || []) for (const m of s.marks || []) list.push({ m, s });
  track.replaceChildren(dot);
  for (const { m, s } of list) {
    if (m.t < c.start || m.t >= c.end) continue;
    const btn = el('button', 'tick bm'), p = pinIcon();
    p.removeAttribute('role'); p.removeAttribute('aria-label');
    btn.type = 'button'; btn.append(p); btn.style.color = readerColor(s);
    btn.style.setProperty('--x', ((m.t - c.start) / len).toFixed(4));
    btn.setAttribute('aria-label', 'Bookmark at ' + fmt(m.t)); btn.title = 'Bookmark at ' + fmt(m.t);
    btn.addEventListener('pointerdown', (e) => e.stopPropagation());
    btn.addEventListener('click', () => seek(m.t - 1));
    track.append(btn);
  }
}
const at = (e) => { const r = track.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left - 7) / (r.width - 14))); };
track.addEventListener('pointerdown', (e) => {
  if (!cur) return;
  track.setPointerCapture(e.pointerId);
  const c = chapterAt(cur.book, bookTime()), go = (ev) => seek(c.start + at(ev) * (c.end - c.start));
  go(e);
  const move = (ev) => go(ev), stop = () => { track.removeEventListener('pointermove', move); track.removeEventListener('pointerup', stop); };
  track.addEventListener('pointermove', move); track.addEventListener('pointerup', stop);
});

function render() {
  const on = atLibDesk() && !!cur;
  document.documentElement.classList.toggle('desklib', atLibDesk());
  playing.hidden = !cur;
  setAttr(settingsBtn, 'aria-pressed', String($('settingsDlg').open && $('settingsDlg').classList.contains('panel')));
  if (!on) return;
  const b = cur.book, t = bookTime() || b.position || 0, c = chapterAt(b, t), len = Math.max(1, c.end - c.start);
  $('libPlay').querySelector('path').setAttribute('d', bookPaused() ? PLAY : PAUSE);
  setAttr($('libPlay'), 'aria-label', bookPaused() ? 'Play' : 'Pause');
  setText($('libElapsed'), fmt(t - c.start)); setText($('libRemaining'), '−' + fmt(c.end - t));
  const f = String(Math.max(0, Math.min(1, (t - c.start) / len)).toFixed(4));
  if (track.style.getPropertyValue('--f') !== f) track.style.setProperty('--f', f);
  setText($('libSpeedLabel'), $('speedLabel').textContent);
  setText($('libSleepLabel'), $('sleepLabel').textContent);
  for (const [id, from] of [['libBack', 'backwardLabel'], ['libFwd', 'forwardLabel']]) setText($(id).querySelector('text'), $(from).textContent);
  const sig = c.i + '#' + b.marks.length + '#' + (cur.shared || []).reduce((n, s) => n + (s.marks || []).length, 0);
  if (c.i !== chap || sig !== marksDrawn) { chap = c.i; marksDrawn = sig; drawMarks(c); }
}
setInterval(render, 500);
$('audio').addEventListener('timeupdate', render);
for (const id of ['player', 'library']) new MutationObserver(render).observe($(id), { attributes: true, attributeFilter: ['hidden'] });
wide.addEventListener('change', render);
render();

// Settings, opened here, stops at the top of this bar (index.html, --libbar): measured, since the bar
// is not as tall as the player's, whose height (--deskbar) the panels use there.
new ResizeObserver(() => {
  const h = Math.round($('libFoot').getBoundingClientRect().height);
  if (h && document.documentElement.style.getPropertyValue('--libbar') !== h + 'px') document.documentElement.style.setProperty('--libbar', h + 'px');
}).observe($('libFoot'));
