// The intro guide.

import { applyIcon, ICON_COLORS, iconColor, setIconColor } from './app-icon.js';
import { welcome } from './logo.js';
import { save, state } from './state.js';
import { $, el, icon, toast } from './ui/dom.js';
import { closeSheet } from './ui/sheets.js';

// Shown once to someone with an empty library; Settings can show it again.
const INTRO = [
  { art: 'M7 4h10v16l-5-4-5 4z', title: 'Bookmarks you can read',
    body: 'Bork Mark plays your audiobooks. Bookmark a passage and it listens to the few seconds you just heard, finds them in the book’s text, and saves them as a quote in the book’s own words.' },
  { art: 'M6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM20 4L8.1 15.9M14.5 14.5L20 20M8.1 8.1L12 12', title: 'Trim, cite and share',
    body: 'Open Bookmarks to read what you saved. Trim a quote to the sentences you want by tapping them or dragging its ends, then copy or share it with a citation.' },
  { art: 'M12 5v14M5 12h14', title: 'Add a book', adds: true,
    body: 'Pick the audio file (M4B, M4A or MP3). Add the EPUB as well to get exact quotes, and a PDF if you want the printed page numbers. Files need to be free of copy protection.' },
  { art: 'M4 14v-2a8 8 0 0 1 16 0v2M4 14h3v6H5a1 1 0 0 1-1-1zM20 14h-3v6h2a1 1 0 0 0 1-1z', title: 'Bookmark without your phone',
    body: 'Out walking or driving, a double or triple press on your headphone button can bookmark instead of skipping. So can next track on a watch. It works with the phone locked, and Settings decides what each button does.' },
  { art: 'M7 3h10a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM9.500 13.500v-2a2.500 2.500 0 0 1 5 0v2M8.500 13.500h7V17.500h-7z', title: 'Everything stays on this device',
    body: 'There is no account and no server. Your books and bookmarks are saved in this browser’s own storage on your phone, like an app’s files, and nothing is uploaded. Even the listening happens here, with a small speech model that is downloaded once.' },
  { art: 'M12 15V3M8 7l4-4 4 4M5 11v8a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-8', title: 'Add it to your Home Screen', home: true,
    body: 'Safari clears a website’s files after a week without a visit. A Home Screen app keeps them.',
    other: 'Installed, it opens in its own window, works offline, and is less likely to have its books cleared.' },
];
let introAt = 0;
// Someone arriving by a link to a shared book sees the guide first, with a note on its first step
// saying so; `after` then opens Add a book with that link, however the guide is closed.
let after = null;
// For them the step on adding a book gives way to one on what a book is made of, just before
// the steps about the Home Screen: they have a book coming, and this is what its folder may hold
// and what they can add to their own.
const KINDS = { art: 'M5 5a2 2 0 0 1 2-2h12v15H7a2 2 0 0 0-2 2zM5 20a2 2 0 0 0 2 2h12v-4M9 8h6', title: 'Bork Mark merges multiple formats', kinds: true,
  body: 'Just an audio file is required.' };
// A shared book's link, when there is one: on an iPhone the Home Screen step then says how to
// take the book along, since the app on the Home Screen keeps its own books and a link only ever
// opens in Safari. `only`: that step by itself, opened from the shared book's sheet (showHome).
let link = '', only = false;
// It takes two steps, in this order because the first has to happen before Safari is left: the
// link is copied (TAKE), then the app is put on the Home Screen, whose own step ends with where
// the link goes. TAKE is also where the Home Screen app is first spoken of, so it says what one
// is. Its picture: an arrow into a phone with apps on it.
const TAKE = { art: 'M2 12h6M5.500 9l3 3-3 3M13 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM14.500 7.800h.010M17.500 7.800h.010M14.500 11h.010M17.500 11h.010', title: 'It works best as a Home Screen app', take: true,
  body: 'Bork Mark is a website you can add to your Home Screen. There it opens like any other app, works offline and keeps your books. That app has a library of its own, apart from Safari’s, so copy this book’s link to add it there.' };
const along = () => onIOS && !!link && !installed();
const withTake = (list) => (along() ? list.flatMap((s) => (s.home ? [TAKE, s] : [s])) : list);
const steps = () => withTake(only ? INTRO.filter((s) => s.home) : after ? INTRO.filter((s) => !s.adds).flatMap((s) => (s.home ? [KINDS, s] : [s])) : INTRO);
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
  $('introBody').textContent = done ? 'Opened from here, your books and bookmarks are kept. In a browser tab, a website’s saved files can be cleared to save space.' : step.home && !onIOS ? step.other
    : step.body;
  for (const li of $('introHow').querySelectorAll('.forlink')) li.hidden = !along();
  $('introCopy').hidden = !step.take;
  if (step.take) $('introCopy').textContent = 'Copy link';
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
// The Home Screen step by itself, over the sheet of a shared book whose link is `shared`.
export function showHome(shared) { after = null; only = true; link = shared || ''; introAt = 0; $('introStep').style.removeProperty('--dir'); renderIntro(); $('introDlg').showModal(); }
// `shared`: the link of the shared book the guide leads to, if any.
export function showIntro(then, shared) { only = false; link = shared || ''; after = typeof then === 'function' ? then : null; introAt = 0; $('introStep').style.removeProperty('--dir'); renderIntro(); $('introDlg').showModal(); welcome(); }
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
