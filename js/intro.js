// The intro guide.

import { applyIcon, ICON_COLORS, iconColor, setIconColor } from './app-icon.js';
import { welcome } from './logo.js';
import { detail } from './log.js';
import { save, state } from './state.js';
import { $, el, icon, toast } from './ui/dom.js';
import { closeSheet } from './ui/sheets.js';

// Shown once to someone with an empty library; Settings can show it again.
// It ends on three steps about the files and the app: what a book is made of (`kinds`), what a
// Home Screen app is and why to have one (`app`, left out where that is what is running), and how
// to add it (`home`).
const INTRO = [
  { art: 'M7 4h10v16l-5-4-5 4z', title: 'Bookmarks you can read',
    body: 'BorkMark is an audio|book cata|logue, player and book|mark|ing tool. When a book|mark is added, the app tran|scribes the audio locally and matches it with text sources to pro|vide read|able and citable quo|ta|tions.' },
  { art: 'M6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM20 4L8.1 15.9M14.5 14.5L20 20M8.1 8.1L12 12', title: 'Trim, cite and share',
    // {marks}, {search}: a tab's own picture, set in the line beside its name; *word*: stressed; |: where a word may be
    // broken at a line's end, with a hyphen (renderIntro). The text is set justified, like a book's, and breaks only there.
    body: 'The {marks} Book|marks tab lets you view, com|ment on and edit quotes. In Set|tings you can choose how much text is cap|tured auto|mat|i|cally, by time or by para|graphs. Drag or tap to trim quickly, then copy or share: a cus|tom cita|tion comes with it.' },
  { art: 'M10.500 16.500a6 6 0 1 0 0-12 6 6 0 0 0 0 12zM15 15l5 5', title: 'Real text search',
    body: 'The {search} Search tab lets you search the full text, then jump there in the audio or book|mark di|rectly. Book|marks are search|able with text *and* fuzzy, meaning-based match|ing.' },
  { art: 'M4 14v-2a8 8 0 0 1 16 0v2M4 14h3v6H5a1 1 0 0 1-1-1zM20 14h-3v6h2a1 1 0 0 0 1-1z', title: 'Bookmark with your phone stowed',
    body: 'By default, the skip-forward com|mand your head|phones send, often a dou|ble tap, makes a book|mark in|stead. Change what the for|ward and back com|mands do in Set|tings at any time, for fast, phone-free short|cuts.' },
  { art: 'M7 3h10a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM9.500 13.500v-2a2.500 2.500 0 0 1 5 0v2M8.500 13.500h7V17.500h-7z', title: 'Local storage, first',
    body: 'Shared fea|tures are op|tional. By default all books and data are stored locally, in this browser’s own stor|age on your phone, like an app’s files. Even audio pro|cess|ing and tran|scrip|tion hap|pen here, with a small model that is down|loaded once.' },
  { art: 'M5 5a2 2 0 0 1 2-2h12v15H7a2 2 0 0 0-2 2zM5 20a2 2 0 0 0 2 2h12v-4M9 8h6', title: 'BorkMark merges multiple formats', kinds: true,
    body: 'Just an audio file is required.' },
  // Its picture: an arrow into a phone with apps on it.
  { art: 'M2 12h6M5.500 9l3 3-3 3M13 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM14.500 7.800h.010M17.500 7.800h.010M14.500 11h.010M17.500 11h.010', title: 'It works best as an app', app: true,
    body: 'BorkMark is de|signed as a full app: it works best if you add the page to your Home Screen. There it loads off|line and keeps your books. It can also be used in a browser, but its data may be de|leted.',
    other: 'BorkMark is de|signed as a full app: it works best if you in|stall it. Then it loads off|line and keeps your books. It can also be used in a browser tab, but its data may be de|leted.' },
  { art: 'M12 15V3M8 7l4-4 4 4M5 11v8a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-8', title: 'Add it to your Home Screen', home: true, body: '', other: '' },
];
const INLINE = { marks: 'M7 4h10v16l-5-4-5 4z', search: 'M10.500 16.500a6 6 0 1 0 0-12 6 6 0 0 0 0 12zM15 15l5 5' };   // as on the tabs
let introAt = 0;
// Someone arriving by a link to a shared book sees the guide first, with a note on its first step
// saying so; `after` then opens that book's sheet, however the guide is closed.
let after = null;
// A shared book's link, when there is one. On an iPhone a link only ever opens in Safari, and the
// app on the Home Screen keeps its own books, so the `app` step then has a button that copies the
// link (it has to be copied before Safari is left) and the `home` step ends with where it goes.
// `only`: those two steps by themselves, opened from the shared book's sheet (showHome).
let link = '', only = false;
const along = () => onIOS && !!link && !installed();
const steps = () => INTRO.filter((s) => (!only || s.app || s.home) && !(s.app && installed()));
// Chrome, Edge and other Chromium browsers let a page offer its own install
// button: they hand over an event to keep, and the button replays it. Safari
// has nothing like it, so there the guide shows the steps instead.
let installOffer = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installOffer = e; if ($('introDlg').open) renderIntro(); });
window.addEventListener('appinstalled', () => { installOffer = null; toast('Installed'); if ($('introDlg').open) renderIntro(); });
$('introInstall').addEventListener('click', async () => {
  if (!installOffer) return;
  const offer = installOffer; installOffer = null;
  offer.prompt();
  await offer.userChoice.catch(() => {});
  renderIntro();
});
const installed = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
const onIOS = /iPhone|iPad|iPod/.test(navigator.userAgent);
function renderIntro() {
  const all = steps(), step = all[introAt], last = introAt === all.length - 1;
  // The Home Screen step shows how to get there, unless that is where we are.
  const done = step.home && installed();
  // The Home Screen step shows the icon itself, with colours to pick from.
  const tile = !!step.home && !done;
  $('introArt').classList.toggle('tile', tile);
  $('introIcon').hidden = !tile;
  if (tile) { $('introArt').replaceChildren(iconImg); showIcon(applyIcon()); }
  else $('introArt').replaceChildren(icon(done ? 'M5 12.5l4.5 4.500L19 7.500' : step.art));
  $('introTitle').textContent = done ? 'You’re all set' : step.home && !onIOS ? 'Install it to keep your books' : step.title;
  $('introBody').hidden = !!step.home && !done;   // the step before has said why
  const says = done ? 'Opened from here, your books and bookmarks are kept. In a browser tab, a website’s saved files can be cleared to save space.' : (step.home || step.app) && !onIOS ? step.other : step.body;
  $('introBody').replaceChildren(...says.replace(/\|/g, '\u00ad').split(/(\{\w+\}|\*[^*]+\*)/).map((part) => (/^\{\w+\}$/.test(part) && INLINE[part.slice(1, -1)] ? icon(INLINE[part.slice(1, -1)], 'inline') : /^\*.+\*$/.test(part) ? el('em', '', part.slice(1, -1)) : part)));
  for (const li of $('introHow').querySelectorAll('.forlink')) li.hidden = !along();
  $('introCopy').hidden = !step.app || !along();
  if (step.app) $('introCopy').textContent = 'Copy your shared book link';
  const offer = !!step.home && !done && !!installOffer;
  $('introInstall').hidden = !offer;
  $('introHow').hidden = !step.home || done || offer || !onIOS;
  $('introNote').hidden = !step.home || done || offer || onIOS;
  $('introStep').classList.toggle('compact', (!!step.home && !done) || !!step.kinds);
  $('introKinds').hidden = !step.kinds;
  $('introArrow').hidden = !step.home || done || !onIOS;
  $('introDots').replaceChildren(...all.map((_, k) => el('span', k === introAt ? 'on' : '')));
  $('introShared').hidden = !after || introAt > 0;
  $('introNext').textContent = last ? (only ? 'Done' : after ? 'See the book' : state.books.length ? 'Done' : 'Add a book') : 'Next';
  $('introSkip').textContent = introAt || only ? 'Back' : 'Skip';
  // A step taller than the screen scrolls, and starts at its top.
  requestAnimationFrame(() => { $('introDlg').scrollTop = 0; });
  // Restart the slide-in for the new step.
  const box = $('introStep'); box.style.animation = 'none'; void box.offsetWidth; box.style.animation = '';
}
// The guide opens under the welcome screen, which then gets out of its way.
// The icon's picture on that step, and its colours: the presets, then any colour.
const iconImg = Object.assign(document.createElement('img'), { alt: 'The app’s icon' });
function showIcon(drawn) {
  drawn.then((url) => { iconImg.src = url; }, () => {});
  const now = iconColor().toLowerCase();
  let preset = false;
  for (const b of $('introIcon').querySelectorAll('button')) {
    const on = b.dataset.c === now;
    b.setAttribute('aria-pressed', on); preset = preset || on;
  }
  $('introIcon').querySelector('.custom').classList.toggle('on', !preset);
  $('iconPick').value = now;
}
for (const [value, shown, name] of ICON_COLORS) {
  const b = el('button', 'swatch');
  b.type = 'button'; b.dataset.c = shown; b.style.setProperty('--c', shown); b.setAttribute('aria-label', name);
  b.addEventListener('click', () => showIcon(setIconColor(value)));
  $('introIcon').insertBefore(b, $('introIcon').querySelector('.custom'));
}
$('iconPick').addEventListener('change', (e) => showIcon(setIconColor(e.target.value)));
$('introCopy').addEventListener('click', async () => {
  let done = true;
  try { await navigator.clipboard.writeText(link); } catch (e) { done = false; }
  $('introCopy').textContent = done ? 'Copied' : 'Couldn’t copy';
});
// The short steps (a picture, a title, a paragraph) are set like a page of a book: justified, in
// one column width, and all as tall as the one with the most text, so the sheet keeps its height
// and the title its place from one to the next. Justified lines open gaps between words where a
// line falls short, and how short depends on the width and on the device's own type. So the width
// is chosen here, once the sheet is open: of the widths that fit, the one whose worst line falls
// least short (then whose lines fall least short in all).
function sizeBody() {
  const body = $('introBody'), was = [...body.childNodes], box = $('introStep');
  const texts = steps().filter((s) => !s.kinds && !s.home && s.body).map((s) => (!onIOS && s.other ? s.other : s.body).replace(/\{\w+\}/g, '▢').replace(/\*/g, '').replace(/\|/g, '\u00ad'));
  if (!texts.length) return;
  body.style.minHeight = '0'; body.style.textAlign = 'left';
  box.style.removeProperty('--measure');
  const room = box.clientWidth, range = document.createRange();
  let best = null;
  for (let w = Math.min(room, 250); w <= room; w += 3) {
    body.style.maxWidth = w + 'px';
    let worst = 0, sum = 0, tall = 0;
    for (const t of texts) {
      body.textContent = t;
      range.selectNodeContents(body);
      const lines = [...range.getClientRects()];
      lines.slice(0, -1).forEach((r) => { const short = (w - r.width) / w; worst = Math.max(worst, short); sum += short; });
      tall = Math.max(tall, body.offsetHeight);
    }
    if (!best || worst < best.worst - 0.004 || (Math.abs(worst - best.worst) <= 0.004 && sum < best.sum)) best = { w, worst, sum, tall };
  }
  body.replaceChildren(...was);
  body.style.minHeight = ''; body.style.textAlign = ''; body.style.maxWidth = '';
  box.style.setProperty('--measure', best.w + 'px'); box.style.setProperty('--tallest', best.tall + 'px');
  detail('guide: text set ' + best.w + ' px wide of ' + room + ', its shortest line ' + Math.round(best.worst * 100) + '% short');
}
// The Home Screen step by itself, over the sheet of a shared book whose link is `shared`.
export function showHome(shared) { after = null; only = true; link = shared || ''; introAt = 0; $('introStep').style.removeProperty('--dir'); renderIntro(); $('introDlg').showModal(); sizeBody(); }
// `shared`: the link of the shared book the guide leads to, if any.
export function showIntro(then, shared) { only = false; link = shared || ''; after = typeof then === 'function' ? then : null; introAt = 0; $('introStep').style.removeProperty('--dir'); renderIntro(); $('introDlg').showModal(); sizeBody(); welcome(); }
$('introNext').addEventListener('click', () => {
  if (introAt < steps().length - 1) { turn(1); return; }
  const toAdd = !state.books.length && !after && !only;
  closeSheet($('introDlg'));
  if (toAdd) setTimeout(() => $('addBtn').click(), 240);
});
$('introSkip').addEventListener('click', () => { if (introAt) turn(-1); else closeSheet($('introDlg')); });
// One step on or back, coming in from the side it lies on. Stops at either end.
function turn(by) {
  const to = introAt + by;
  if (to < 0 || to >= steps().length) return;
  introAt = to;
  $('introStep').style.setProperty('--dir', by);
  renderIntro();
}
// A sideways swipe turns the step, like pages: left for the next, right for the one before. It has to
// be clearly sideways, so that pulling the sheet down to close it and scrolling stay as they are.
let swipe = null;
$('introDlg').addEventListener('touchstart', (e) => {
  swipe = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
}, { passive: true });
$('introDlg').addEventListener('touchend', (e) => {
  if (!swipe) return;
  const t = e.changedTouches[0], dx = t.clientX - swipe.x, dy = t.clientY - swipe.y;
  swipe = null;
  if (Math.abs(dx) > 48 && Math.abs(dx) > 2 * Math.abs(dy)) turn(dx < 0 ? 1 : -1);
}, { passive: true });
$('introDlg').addEventListener('touchcancel', () => { swipe = null; }, { passive: true });
$('introDlg').addEventListener('close', () => {
  state.introSeen = true; save(true);
  only = false; link = '';
  if (after) { const run = after; after = null; setTimeout(run, 60); }
});
$('introShow').addEventListener('click', () => { closeSheet($('settingsDlg')); setTimeout(() => showIntro(), 240); });
