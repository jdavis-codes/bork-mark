// The Add a book sheet: copies the audio, and the book text, page scan and extras if given, onto the device.
// The files are picked here, or fetched from a shared folder whose link is pasted in (shared.js).

import { openAudio } from './audio/container.js';
import { storeText } from './book-files.js';
import { canRead, folderOf } from './drive.js';
import { storeExtras } from './extras.js';
import { freeHue } from './library.js';
import { openBook } from './player.js';
import { readBook } from './sources/index.js';
import { guessFirstNumbered, pdfCover, readPdfPages } from './sources/pdf.js';
import { fromDoc, resolveMeta, save, state } from './state.js';
import { fetchBook, lookUp, reconnect } from './shared.js';
import { store } from './storage.js';
import { $, fmt, setFill, toast } from './ui/dom.js';

// On iOS the file picker greys out M4B audiobooks whatever the input says it accepts (audio/*, .m4b):
// the system does not count them as audio. So there the audio input accepts anything, and a file that
// is not audio is turned away when it is read, as on any device.
if (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform))) $('addAudio').removeAttribute('accept');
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
// Progress while a book is being added: a message, and how far along (0 to 1).
function addSay(msg, frac) {
  $('addStatus').textContent = msg; $('addStatus').className = 'muted';
  $('addProgress').style.visibility = frac == null ? 'hidden' : 'visible';   // keeps its space, so the sheet doesn't jump
  if (frac != null) setFill($('addFill'), frac);
}
function addBusy(on) {
  $('addGo').disabled = on || !($('addAudio').files[0] || folderOf($('addLink').value));
  $('addCancel').disabled = on; $('addLink').disabled = on;
  for (const { key } of PICKS) $('add' + key).disabled = on;
  $('addDlg').classList.toggle('busy', on);
}
function openAdd(link) {
  for (const pick of PICKS) { $('add' + pick.key).value = ''; renderPick(pick); }
  $('addLink').value = link || ''; $('addLinkRow').hidden = !canRead; looked = null;
  addSay(''); addBusy(false);
  if (!$('addDlg').open) $('addDlg').showModal();
  if (link) lookAt();
}
$('addBtn').addEventListener('click', () => openAdd());

// A link to a shared book, pasted in place of picking files. What the folder holds is looked
// up a moment after typing stops, and said under the field before anything is downloaded.
let looked = null, lookTimer = null;   // looked: { folder, result } once the folder has answered
async function lookAt() {
  const folder = folderOf($('addLink').value);
  if (!folder || $('addAudio').files[0] || (looked && looked.folder === folder)) return;
  looked = null;
  addSay('Looking at the shared folder…');
  try {
    const result = await lookUp(folder);
    if (folderOf($('addLink').value) !== folder || $('addDlg').classList.contains('busy')) return;
    looked = { folder, result };
    addSay(result.summary);
  } catch (err) {
    if (folderOf($('addLink').value) !== folder || $('addDlg').classList.contains('busy')) return;
    addSay((err && err.message) || String(err)); $('addStatus').className = 'warn';
  }
}
$('addLink').addEventListener('input', () => {
  addBusy(false); clearTimeout(lookTimer);
  if (!$('addLink').value.trim()) { looked = null; addSay(''); }
  else if (!folderOf($('addLink').value)) { addSay('That isn’t a link to a shared folder'); $('addStatus').className = 'warn'; }
  else lookTimer = setTimeout(lookAt, 500);
});
// Opened from a link (…#drive=ID): the book if it is already here, else the sheet with the link filled in.
// Someone new is shown the guide first: `guide`, when given, is called with what to do after it.
// Resolves to whether there was a link.
export async function openLink(guide) {
  const folder = folderOf(location.hash);
  if (!folder || !canRead) return false;
  history.replaceState(null, '', location.pathname + location.search);   // so reloading doesn't ask again
  const had = state.books.find((b) => b.drive && b.drive.folder === folder);
  if (had) await openBook(had.id); else if (guide) guide(() => openAdd(folder)); else openAdd(folder);
  return true;
}
$('addCancel').addEventListener('click', () => closeSheet($('addDlg')));
for (const pick of PICKS) $('add' + pick.key).addEventListener('change', () => { renderPick(pick); addBusy(false); });
$('addGo').addEventListener('click', async () => {
  const af = $('addAudio').files[0], tf = $('addText').files[0], pf = $('addPdf').files[0], xf = $('addExtras').files[0];
  const folder = af ? '' : folderOf($('addLink').value);
  if ((!af && !folder) || $('addDlg').classList.contains('busy')) return;
  const had = folder && state.books.find((b) => b.drive && b.drive.folder === folder);
  if (had) { closeSheet($('addDlg')); await openBook(had.id); toast('Already in your library'); return; }
  addBusy(true);
  const id = crypto.randomUUID();
  try {
    if (af) await addFiles(id, { af, tf, pf, xf });
    else {
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
      addSay('Looking at the shared folder…', 0);
      const look = looked && looked.folder === folder ? looked.result : await lookUp(folder);
      // A book that is here already, no longer connected to its folder, is connected again.
      const mine = await reconnect(look);
      if (mine) { addBusy(false); closeSheet($('addDlg')); await openBook(mine.id); toast('Connected to the shared book again'); return; }
      const got = await fetchBook(look, id, addSay);
      await addFiles(id, got.files, got);
    }
  } catch (err) {
    log('adding failed: ' + ((err && err.message) || err));
    await store('remove', id).catch(() => {});
    addBusy(false);
    addSay('Could not add this book: ' + ((err && err.message) || err));
    $('addStatus').className = 'warn';
  }
});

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
  if (pdf) { book.hasPagePdf = true; book.pageSrcName = pf.name; book.pageFirst = guessFirstNumbered(pdf.pages) || 1; }
  if (finish) finish(book);
  resolveMeta(book);
  state.books.unshift(book);
  save(true);
  addBusy(false);
  closeSheet($('addDlg'));
  // The speech model is not loaded here: it loads once the book's text is
  // ready and something needs it, so the two heavy steps don't overlap.
  await openBook(id);
  if (pdfProblem) toast('Page scan not added: ' + pdfProblem, 'warn');
  else if (extrasProblem) toast('Extras not added: ' + extrasProblem, 'warn');
}
