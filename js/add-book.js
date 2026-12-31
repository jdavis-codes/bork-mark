// The Add a book sheet: copies the audio, and the book text, page scan and extras if given, onto the device.
// The files are picked here, or fetched from a shared folder (shared.js) whose link was opened or copied.

import { openAudio } from './audio/container.js';
import { storeText } from './book-files.js';
import { canRead, folderOf, linkTo } from './drive.js';
import { storeExtras } from './extras.js';
import { showHome } from './intro.js';
import { freeHue } from './library.js';
import { openBook } from './player.js';
import { readBook } from './sources/index.js';
import { guessFirstNumbered, pdfCover, readPdfPages } from './sources/pdf.js';
import { fromDoc, resolveMeta, save, state } from './state.js';
import { coverOf, fetchBook, joinCard, lookUp, offersSignIn, reconnect } from './shared.js';
import { store } from './storage.js';
import { $, el, fmt, icon, setFill, toast } from './ui/dom.js';

// On iOS the file picker greys out M4B audiobooks whatever the input says it accepts (audio/*, .m4b):
// the system does not count them as audio. So there the audio input accepts anything, and a file that
// is not audio is turned away when it is read, as on any device.
const onIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform));
if (onIOS) $('addAudio').removeAttribute('accept');
const installed = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
import { closeSheet } from './ui/sheets.js';
import { detail, log, mb } from './log.js';

// The four files a book can have. Only the audio is required.
const PICKS = [
  { key: 'Audio', hint: 'M4B, M4A or MP3 · required' },
  { key: 'Text', hint: 'EPUB, Markdown or text · exact quotes' },
  { key: 'Pdf', hint: 'PDF of the print edition · page numbers' },
  { key: 'Extras', hint: 'PDF that came with the audiobook · figures, notes' },
];
function renderPick({ key, hint }) {
  const f = $('add' + key).files[0];
  $('add' + key + 'Name').textContent = f ? f.name + ' · ' + (f.size < 1048576 ? Math.max(1, Math.round(f.size / 1024)) + ' KB' : (f.size / 1048576).toFixed(0) + ' MB') : hint;
  $('pick' + key).classList.toggle('chosen', !!f);
}
// A book is added from one of two sheets: Add a book, or the one for a book that arrived by link
// (see openGot). `at` is the one in use, so progress and problems are said where the reader is looking.
const ADD = { dlg: 'addDlg', status: 'addStatus', progress: 'addProgress', fill: 'addFill' };
const GOT = { dlg: 'gotDlg', status: 'gotStatus', progress: 'gotProgress', fill: 'gotFill' };
let at = ADD;
// Progress while a book is being added: a message, and how far along (0 to 1).
function addSay(msg, frac) {
  $(at.status).textContent = msg; $(at.status).className = 'muted';
  $(at.progress).style.visibility = frac == null ? 'hidden' : 'visible';   // keeps its space, so the sheet doesn't jump
  if (frac != null) setFill($(at.fill), frac);
}
function addBusy(on) {
  $(at.dlg).classList.toggle('busy', on);
  if (at === GOT) { $('gotGo').disabled = on || !got; $('gotClose').disabled = on; return; }
  $('addGo').disabled = on || !$('addAudio').files[0];
  $('addCancel').disabled = on; $('addPaste').disabled = on;
  for (const { key } of PICKS) $('add' + key).disabled = on;
}
const warn = (msg) => { addSay(msg); $(at.status).className = 'warn'; };
function openAdd() {
  at = ADD;
  for (const pick of PICKS) { $('add' + pick.key).value = ''; renderPick(pick); }
  $('addPaste').hidden = !canRead;
  addSay(''); addBusy(false);
  if (!$('addDlg').open) $('addDlg').showModal();
}
$('addBtn').addEventListener('click', () => openAdd());

// Files dropped on the library (a computer) go where they belong in Add a book, which opens for them:
// the audio, the text, and a PDF as the extras unless its name says it is the print edition's scan.
const SLOT = [
  [/\.(m4b|m4a|mp3|aac)$/i, 'Audio'], [/\.(epub|md|markdown|mdown|txt|text)$/i, 'Text'],
  [/(scan|print|pages?)\b.*\.pdf$/i, 'Pdf'], [/\.pdf$/i, 'Extras'],
];
const carriesFiles = (e) => !!e.dataTransfer && [...e.dataTransfer.types].includes('Files') && !$('library').hidden;
window.addEventListener('dragover', (e) => {
  if (!carriesFiles(e)) return;
  e.preventDefault(); e.dataTransfer.dropEffect = 'copy';
  document.documentElement.classList.add('dropping');
});
window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.documentElement.classList.remove('dropping'); });
window.addEventListener('drop', (e) => {
  document.documentElement.classList.remove('dropping');
  if (!carriesFiles(e)) return;
  e.preventDefault();
  if ($('addDlg').classList.contains('busy')) return;
  const files = [...e.dataTransfer.files], took = [];
  if (!$('addDlg').open) openAdd();
  for (const f of files) {
    const slot = (SLOT.find(([re]) => re.test(f.name)) || [])[1];
    if (!slot || took.includes(slot)) continue;
    const dt = new DataTransfer(); dt.items.add(f);
    $('add' + slot).files = dt.files;
    $('add' + slot).dispatchEvent(new Event('change'));
    took.push(slot);
  }
  log('add: ' + took.length + ' of ' + files.length + ' dropped files taken');
  if (!took.length) warn('Those files aren’t an audiobook, a book’s text or a PDF.');
});

// A book someone shared arrives by its link, which opens the sheet further down. The Home Screen
// app has no address bar to put a link in, and a link tapped in Messages opens in Safari, which
// keeps its own books. So Add a book has one button for it: copy the link, then tap. The
// clipboard is read at that tap (iOS shows its Paste bubble); there is no field to type in.
// Nothing to take: the chip itself says so for a moment, with a shake, then fades back to its name.
const PASTE = 'Add shared book from clipboard';
let pasteTimer = null;
function pasteSays(text) {
  const chip = $('addPaste'), label = $('addPasteText');
  clearTimeout(pasteTimer);
  chip.classList.remove('no', 'fading'); void chip.offsetWidth;   // so a second tap shakes again
  label.textContent = text; chip.classList.add('no');
  pasteTimer = setTimeout(() => {
    chip.classList.add('fading');
    pasteTimer = setTimeout(() => { label.textContent = PASTE; chip.classList.remove('no', 'fading'); }, 260);
  }, 2600);
}
$('addPaste').addEventListener('click', async () => {
  let text = '';
  try { text = await navigator.clipboard.readText(); } catch (e) { /* not allowed, or nothing there */ }
  const folder = /drive=|\/folders\/|[?&]id=/.test(text) ? folderOf(text) : '';   // a link, not any long word that happens to be copied
  if (!folder) { pasteSays('No BorkMark or Drive link detected'); return; }
  const had = state.books.find((x) => x.drive && x.drive.folder === folder);
  closeSheet($('addDlg'));
  if (had) { await openBook(had.id); toast('Already in your library'); return; }
  setTimeout(() => openGot(folder), 240);   // once Add a book has slid away
});

// ---------- a book that arrives by link ----------
// It gets a sheet of its own in place of Add a book: the book's cover, title and what the folder
// holds, the link to the folder, and one button. The folder is looked up as the sheet opens.
let got = null;   // the folder as looked up, once it has answered
// The pieces a folder can hold, as chips: the same pictures and names as the rows of Add a book.
const KINDS = {
  audio: ['Audiobook', 'M4 14v-2a8 8 0 0 1 16 0v2M4 14h3v6H6a2 2 0 0 1-2-2zM20 14h-3v6h1a2 2 0 0 0 2-2z'],
  text: ['Book text', 'M5 5a2 2 0 0 1 2-2h12v15H7a2 2 0 0 0-2 2zM5 20a2 2 0 0 0 2 2h12v-4M9 8h6'],
  pages: ['Page scan', 'M7 3h8l4 4v14H7zM15 3v4h4M10 12h6M10 16h6'],
  extras: ['Extras', 'M8 4h8l4 4v12H8zM16 4v4h4M8 8H4v12h12M11 16v-3M14 16v-5M17 16v-2'],
};
const hours = (s) => (s >= 3600 ? Math.floor(s / 3600) + 'h ' : '') + Math.round((s % 3600) / 60) + 'm';
async function openGot(folder) {
  at = GOT; got = null;
  $('gotTitle').textContent = 'A shared book'; $('gotAuthor').textContent = ''; $('gotHolds').textContent = ''; $('gotKinds').textContent = '';
  $('gotCover').removeAttribute('src'); $('gotCover').style.setProperty('--hue', freeHue(state.books));
  $('gotLink').href = 'https://drive.google.com/drive/folders/' + folder;
  // On an iPhone a link always opens in Safari, never in the Home Screen app, and the two keep
  // their own books. Safari can't tell whether the app is there, so anyone here in Safari is told,
  // with one tap to take the link along. (Tapping a link does not copy it, and a page may only
  // copy at a tap.) In the app, Add a book's chip takes it from there.
  $('gotHomeHow').hidden = !onIOS || installed();
  $('gotHome').hidden = !onIOS || installed(); $('gotCopy').dataset.link = linkTo(folder); $('gotCopyText').textContent = 'Copy link';
  addSay('Looking at the shared folder…'); addBusy(false);
  if (!$('gotDlg').open) $('gotDlg').showModal();
  try {
    const look = await lookUp(folder);
    if (at !== GOT || !$('gotDlg').open) return;
    got = look;
    $('gotTitle').textContent = look.name; $('gotAuthor').textContent = look.author;
    // How long it is (when the folder says), how much there is to download, and whose bookmarks come with it.
    $('gotHolds').textContent = [look.duration ? hours(look.duration) : '', mb(look.size), look.readers ? 'bookmarks from ' + look.readers + (look.readers === 1 ? ' reader' : ' readers') : ''].filter(Boolean).join(' · ');
    $('gotKinds').replaceChildren(...look.kinds.map((k) => { const chip = el('span', 'chip'); chip.append(icon(KINDS[k][1]), KINDS[k][0]); return chip; }));
    addSay(''); addBusy(false);
    coverOf(look).then((blob) => { if (blob && got === look && $('gotDlg').open) $('gotCover').src = URL.createObjectURL(blob); });
  } catch (err) { if (at === GOT) warn((err && err.message) || String(err)); }
}
$('gotClose').addEventListener('click', () => closeSheet($('gotDlg')));
// For someone who has not put the app on their Home Screen: how to, and how to bring this book along.
$('gotHomeHow').addEventListener('click', () => showHome($('gotCopy').dataset.link));
$('gotCopy').addEventListener('click', async () => {
  let done = true;
  try { await navigator.clipboard.writeText($('gotCopy').dataset.link); } catch (e) { done = false; }
  $('gotCopyText').textContent = done ? 'Copied' : 'Couldn’t copy';
});
$('gotDlg').addEventListener('close', () => { if ($('gotCover').src) URL.revokeObjectURL($('gotCover').src); got = null; at = ADD; });
$('gotGo').addEventListener('click', async () => {
  if (!got || $('gotDlg').classList.contains('busy')) return;
  addBusy(true);
  await addShared(got.id, got);
});

// Opened from a link (…#drive=ID): the book if it is already here, else the sheet for a book that arrives by link.
// Someone new is shown the guide first: `guide`, when given, is called with what to do after it.
// Resolves to whether there was a link.
export async function openLink(guide) {
  const folder = folderOf(location.hash);
  if (!folder || !canRead) return false;
  history.replaceState(null, '', location.pathname + location.search);   // so reloading doesn't ask again
  const had = state.books.find((b) => b.drive && b.drive.folder === folder);
  if (had) await openBook(had.id); else if (guide) guide(() => openGot(folder), linkTo(folder)); else openGot(folder);
  return true;
}
$('addCancel').addEventListener('click', () => closeSheet($('addDlg')));
for (const pick of PICKS) $('add' + pick.key).addEventListener('change', () => { renderPick(pick); addBusy(false); });
$('addGo').addEventListener('click', async () => {
  const af = $('addAudio').files[0], tf = $('addText').files[0], pf = $('addPdf').files[0], xf = $('addExtras').files[0];
  if (!af || $('addDlg').classList.contains('busy')) return;
  addBusy(true);
  const id = crypto.randomUUID();
  try { await addFiles(id, { af, tf, pf, xf }); } catch (err) { await failed(id, err); }
});
async function failed(id, err) {
  log('adding failed: ' + ((err && err.message) || err));
  await store('remove', id).catch(() => {});
  addBusy(false);
  // No on-device file storage at all: an iPhone in Lockdown Mode switches it off for web pages
  // (and the speech model's runtime with it), and so do some private windows.
  if (!navigator.storage || !navigator.storage.getDirectory) { warn('This browser can’t keep books on the device here. On an iPhone in Lockdown Mode, turn Lockdown Mode off for this site (Settings → Privacy & Security → Lockdown Mode → Configure Web Browsing), then reload. A private window can cause this too.'); return; }
  warn('Could not add this book: ' + ((err && err.message) || err));
}
// Adds the book in a shared folder, from whichever sheet is open: `look` is the folder as already
// looked up, if it has been.
async function addShared(folder, look) {
  const id = crypto.randomUUID();
  try {
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    if (!look) { addSay('Looking at the shared folder…', 0); look = await lookUp(folder); }
    // A book that is here already, no longer connected to its folder, is connected again.
    const mine = await reconnect(look);
    if (mine) { addBusy(false); closeSheet($(at.dlg)); await openBook(mine.id); toast('Connected to the shared book again'); return; }
    const fetched = await fetchBook(look, id, addSay);
    await addFiles(id, fetched.files, fetched);
  } catch (err) { await failed(id, err); }
}

// Makes a book of these files under the ID given and opens it: af the audio, tf the text (or doc,
// a text already read), pf the page scan, xf the extras, cf a cover to use in place of the files'
// own. A book fetched from a shared folder has its audio in the store already (audioKept), under
// the name audioName, `extra` is added to what is saved of the book, and `finish(book)` has the last word on it.
async function addFiles(id, { af, tf, doc: read, pf, xf, cf }, { audioName = af.name, audioKept = false, textName = tf ? tf.name : '', extra = {}, finish = null } = {}) {
  let t0 = performance.now();
  const took = () => { const ms = Math.round(performance.now() - t0); t0 = performance.now(); return ms + ' ms'; };
  const from = audioKept ? 0.8 : 0;   // a fetched book's bar is mostly its download, which is over
  log('adding a book: ' + audioName + ' (' + mb(af.size) + ')' + (tf ? ' + ' + tf.name + ' (' + mb(tf.size) + ')' : '') + (pf ? ' + ' + pf.name + ' (' + mb(pf.size) + ')' : '') + (xf ? ' + extras ' + xf.name : ''));
  addSay('Reading the audiobook…', from);
  const src = await openAudio(af, (p) => addSay('Reading the audiobook…', from + p * 0.05));
  detail('audio read: ' + src.kind + ', ' + fmt(src.duration) + ', ' + src.chapters.length + ' chapters, cover ' + (src.tags.cover ? mb(src.tags.cover.size) : 'none') + ', ' + took());
  let doc = read || null;
  if (tf) {
    addSay('Reading the book text…', from || 0.1); doc = await readBook(tf);
    detail('text read: ' + doc.text.length + ' characters, ' + doc.toc.length + ' contents entries, ' + doc.pages.length + ' pages, '
      + doc.figures.length + ' figures, ' + doc.images.length + ' pictures (' + mb(doc.images.reduce((n, x) => n + x.size, 0)) + '), ' + took());
  }
  if (!audioKept) {
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    await store('write', id, 'audio', af, (p) => addSay('Copying the audiobook… ' + Math.round(p * 100) + '%', 0.15 + p * 0.7));
    detail('audio copied: ' + took());
  }
  if (doc) { await storeText(id, doc); detail('text stored: ' + took()); }
  // A page scan that can't be used shouldn't stop the book being added.
  let pdf = null, pdfProblem = '';
  if (pf) {
    try {
      pdf = await readPdfPages(pf, (p) => addSay('Reading the page scan… ' + Math.round(p * 100) + '%', 0.85 + p * 0.15));
      await store('write', id, 'pagesrc', new Blob([JSON.stringify(pdf)], { type: 'application/json' }));
      await store('write', id, 'pagepdf', pf);
      detail('page scan read: ' + pdf.pages.length + ' pages, ' + took());
    } catch (err) { pdf = null; pdfProblem = (err && err.message) || String(err); }
  }
  // The cover: the audio's, else the EPUB's, else the page scan's first page. (A cover of
  // one's own is picked later, from the Cover tile in About this book.)
  let cover = cf || src.tags.cover || (doc && doc.cover) || null;
  if (!cover && pdf) {
    try { cover = await pdfCover(pf); detail('cover from the page scan: ' + mb(cover.size)); } catch (err) { /* no cover then */ }
  }
  if (cover) { await store('write', id, 'cover', cover); detail('cover stored: ' + (cover === cf ? 'from the shared folder' : cover === src.tags.cover ? 'from the audio' : doc && cover === doc.cover ? 'from the EPUB' : 'from the page scan') + ', ' + mb(cover.size)); }
  const book = {
    id, fromAudio: { title: src.tags.title || '', author: src.tags.author || '' },
    fromText: fromDoc(doc),
    audioName, kind: src.kind, duration: src.duration, chapters: src.chapters,
    hasCover: !!cover, hasText: !!doc, textName: doc ? textName || 'added' : '', pageCount: doc ? doc.pages.length : 0,
    position: 0, speed: 1, added: Date.now(), marks: [], hue: freeHue(state.books), ...extra,
  };
  // Likewise the extras.
  let extrasProblem = '';
  if (xf) {
    try { await storeExtras(book, xf, (p) => addSay('Reading the extras… ' + Math.round(p * 100) + '%', 0.9 + p * 0.1)); detail('extras stored: ' + took()); }
    catch (err) { extrasProblem = (err && err.message) || String(err); }
  }
  if (pdf) { book.hasPagePdf = true; book.pageSrcName = pf.name; book.pageFirst = guessFirstNumbered(pdf.pages) || 1; if (doc) book.scanUnchecked = true; }   // checked against the text once both are loaded (matchScan)
  if (finish) finish(book);
  resolveMeta(book);
  state.books.unshift(book);
  save(true);
  addBusy(false);
  // A shared book, with nobody signed in to Google here: the sheet stays, the book opening behind
  // it, to offer the sign-in that sends one's own bookmarks to the folder (joinCard).
  const sheet = $(at.dlg), offer = !!book.drive && offersSignIn();
  if (!offer) closeSheet(sheet);
  // The speech model is not loaded here: it loads once the book's text is
  // ready and something needs it, so the two heavy steps don't overlap.
  await openBook(id);
  if (offer && sheet.open) {
    addSay('Downloaded to your library.');
    const card = joinCard(book, () => closeSheet(sheet));
    sheet.classList.add('joined'); sheet.append(card);
    sheet.addEventListener('close', () => { card.remove(); sheet.classList.remove('joined'); }, { once: true });
  }
  if (pdfProblem) toast('Page scan not added: ' + pdfProblem, 'warn');
  else if (extrasProblem) toast('Extras not added: ' + extrasProblem, 'warn');
}
