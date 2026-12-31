// BorkMark: starts the app. Each part lives in its own module under js/;
// importing them wires up their buttons. What runs at launch is below.

import { openLink } from './js/add-book.js';
import { folderOf } from './js/drive.js';
import { showIntro } from './js/intro.js';
import { renderLibrary } from './js/library.js';
import { detail, lastCrash, mb } from './js/log.js';
import { renderSettings } from './js/settings-sheet.js';
import { retryModel, warmModel } from './js/speech.js';
import { save, settings, state } from './js/state.js';
import { cur, prepareBook } from './js/player.js';
import { showLibrary } from './js/screens.js';
import { heal } from './js/heal.js';
import { purgeTrash } from './js/trash.js';
import { $ } from './js/ui/dom.js';
import { autoUpdate } from './js/updates.js';

// The screens and sheets: importing each one wires up its buttons.
import './js/book-files.js';
import './js/exchange.js';
import './js/extras.js';
import './js/feedback.js';
import './js/figures.js';
import './js/follow.js';
import './js/info.js';
import './js/marks.js';
import './js/player.js';
import './js/screens.js';
import './js/search.js';
import './js/shared.js';
import './js/sleep.js';
import './js/theme.js';
import './js/trim.js';
import './js/viewer.js';
import './js/wall.js';
import './js/desk/layout.js';
import './js/desk/panels.js';
import './js/desk/menus.js';
import './js/desk/libbar.js';
import './js/timeline.js';
import './js/history.js';
import './js/phone/menus.js';

// No pinch zoom: the app is laid out for the screen, like a native one. iOS
// ignores user-scalable=no in the viewport tag, so its pinch gesture is stopped here.
for (const type of ['gesturestart', 'gesturechange']) document.addEventListener(type, (e) => e.preventDefault(), { passive: false });

autoUpdate();
renderSettings();

// A bookmark that was mid-transcription when the app closed is not retried
// automatically: if it crashed the app once, it would do so on every launch.
for (const b of state.books) {
  for (const m of b.marks) {
    if (m.status === 'working') { m.status = 'error'; m.error = 'The app closed while finding this quote. Tap Retry to try again.'; }
  }
  // Likewise naming chapters by itself; the button in About this book still works.
  if (lastCrash && /^naming chapters/.test(lastCrash.stage) && typeof b.autoNaming === 'number') b.autoNaming = 'done';
}
save(true);

if (lastCrash) {
  $('crashNote').hidden = false;
  $('crashText').textContent = 'Last time, the app closed unexpectedly while ' + lastCrash.stage
    + (lastCrash.playing ? ' (audio was playing).' : '.') + ' Bookmarks are safe; any unfinished quote has a Retry button.';
}
$('crashDismiss').addEventListener('click', () => { $('crashNote').hidden = true; });
$('modelAgain').addEventListener('click', retryModel);
$('modelRetry').addEventListener('click', () => { $('crashNote').hidden = true; warmModel().catch(() => {}); });

// Load the model at launch, before any audio is playing. Skipped once after
// a crash during loading so the app can't get stuck in a crash loop.
const crashedLoading = lastCrash && /speech model/.test(lastCrash.stage);
$('modelRetry').hidden = !crashedLoading;
if (state.books.length && !crashedLoading) warmModel().catch(() => {});

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
purgeTrash();   // what was deleted over ten days ago goes for good
renderLibrary();
heal();   // the record against the files on the device (heal.js)
// The book that was open last time is opened again, paused, behind the library: the mini player is there to carry on.
if (state.books.some((b) => b.id === settings.openBook)) {
  prepareBook(settings.openBook).then((show) => { if (show && !cur) { show(); showLibrary(); } }).catch(() => {});
}
if (navigator.storage && navigator.storage.estimate) {
  // Asked again at each launch (adding a book asks too): storage the browser
  // has agreed to keep is not cleared to make room, books and model alike.
  const kept = state.books.length && navigator.storage.persist ? navigator.storage.persist().catch(() => false) : Promise.resolve(false);
  Promise.all([navigator.storage.estimate(), kept]).then(([{ usage, quota }, kept]) => detail('launch: ' + state.books.length + ' books, storage ' + mb(usage || 0) + ' of ' + mb(quota || 0) + (kept ? ' (kept)' : ' (may be cleared)')
    + ', ' + (navigator.hardwareConcurrency || '?') + ' cores, screen ' + screen.width + '×' + screen.height + ' @' + devicePixelRatio)).catch(() => {});
}
// Someone new sees the guide. Opened from a link to a shared book, it says so, and the book is offered after it.
const isNew = !state.books.length && !state.introSeen && !lastCrash;
openLink(isNew ? showIntro : null).then((linked) => { if (!linked && isNew) showIntro(); });
// A link followed while the app is already open only changes the address's ending: no reload.
addEventListener('hashchange', () => { openLink(); });
// Installed on Android or a computer (Chrome, Edge), a link to the app opens in the app, and when
// it is open already the browser hands the link to that window (launch_handler in the manifest)
// in place of loading it afresh, so whatever is playing carries on. The first launch's own
// address arrives this way too, and has been dealt with above.
if (window.launchQueue) {
  let first = true;
  window.launchQueue.setConsumer((launch) => {
    const folder = !first && launch && launch.targetURL ? folderOf(launch.targetURL) : '';
    first = false;
    if (folder) location.hash = 'drive=' + folder;   // taken up by the hashchange above
  });
}
