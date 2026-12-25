// The library heals itself, without a word. The record of the books (state.js) is kept in
// localStorage, and an iPhone has handed that back empty while every book's files (storage.js)
// were still on the device (2026-12-09, straight after an update): the app opened as new. So:
// - a copy of the record is kept with the files, written a moment after every save. A launch that
//   finds no record, or one with nothing in it, takes the copy and starts again with it.
// - a book whose files are on the device but which is in neither the record nor Recently deleted is
//   made a book again from its files (its bookmarks are not in its files: a shared book's come
//   back from its folder when its link is opened again, which finds this book and connects it).
// Each launch logs what it found, to learn more the next time.

import { openAudio } from './audio/container.js';
import { freeHue, renderLibrary } from './library.js';
import { flushLog, log } from './log.js';
import { guessFirstNumbered } from './sources/pdf.js';
import { found, KEY, NS, onSave, resolveMeta, save, state } from './state.js';
import { store, stored } from './storage.js';

const COPY = ['library', 'record.json'];   // a folder beside the books' own, in the same namespace
// Safari can refuse OPFS writes for an entire background session. Coalesce
// changes during a write and back off failures without delaying localStorage.
let ready = false, timer = null, writing = false, dirty = false, delay = 3000;
function scheduleCopy() {
  if (!ready) return;
  dirty = true;
  if (!writing && !timer) timer = setTimeout(keepCopy, delay);
}
async function keepCopy() {
  clearTimeout(timer); timer = null;
  if (!ready || writing) return;
  writing = true;
  dirty = false;
  try {
    await store('write', COPY[0], COPY[1], new Blob([JSON.stringify(state)], { type: 'application/json' }));
    delay = 3000;
  } catch (err) {
    log('copy of the library not kept: ' + ((err && err.message) || err));
    delay = Math.min(delay * 2, 60000);
    dirty = true;
  } finally {
    writing = false;
    if (dirty) scheduleCopy();
  }
}
onSave(scheduleCopy);
document.addEventListener('visibilitychange', () => {
  if (timer && (document.visibilityState === 'hidden' || delay > 3000)) keepCopy();
});

// The folders of books on the device (this copy of the app's own: the two copies' are told apart by their names).
async function bookFolders() {
  const ids = [];
  try {
    const root = await navigator.storage.getDirectory();
    for await (const [name, handle] of root.entries()) {
      if (handle.kind !== 'directory' || !name.startsWith(NS) || (!NS && name.startsWith('dev.'))) continue;
      const id = name.slice(NS.length);
      if (/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(id)) ids.push(id);
    }
  } catch (e) { /* no listing here: nothing to find */ }
  return ids;
}
// A book again, from its files.
async function rebuild(id) {
  const audio = await stored(id, 'audio');
  if (!audio || !audio.size) return null;
  const src = await openAudio(audio);
  const json = async (name) => { const f = await stored(id, name); if (!f) return null; try { return JSON.parse(await f.text()); } catch (e) { return null; } };
  const meta = await stored(id, 'text') ? await json('meta') : null, pages = await json('pagesrc'), extras = await json('extras');
  const book = {
    id, fromAudio: { title: src.tags.title || '', author: src.tags.author || '' }, fromText: {},
    audioName: 'audiobook.' + (/mp3/i.test(src.kind) ? 'mp3' : 'm4b'), kind: src.kind, duration: src.duration, chapters: src.chapters,
    hasCover: !!(await stored(id, 'cover')), hasText: !!meta, textName: meta ? 'book text' : '', pageCount: meta && meta.pages ? meta.pages.length : 0,
    position: 0, speed: 1, added: audio.lastModified || Date.now(), marks: [], hue: freeHue(state.books), recovered: Date.now(),
  };
  if (pages && pages.pages) { book.hasPagePdf = true; book.pageSrcName = 'pages.pdf'; book.pageFirst = guessFirstNumbered(pages.pages) || 1; }
  if (extras) { book.hasExtras = true; book.extrasName = 'extras.pdf'; book.extrasPages = extras.count || 0; }
  resolveMeta(book);
  return book;
}

// Folders of books on the device that are in neither the library nor Recently deleted: files with
// no book (left by an older version, or by adding a book that was cut short). Settings, Diagnostics
// counts them and can clear them; the suites check that nothing the app does leaves any.
export async function leftovers() {
  const known = new Set([...state.books.map((b) => b.id), ...(state.trash || []).filter((x) => x.kind === 'book').map((x) => x.book.id)]), out = [];
  for (const id of await bookFolders()) {
    if (known.has(id)) continue;
    let bytes = 0;
    const files = [];   // each file in it: { name, size, modified }
    try {
      const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(NS + id);
      for await (const h of dir.values()) if (h.kind === 'file') { const f = await h.getFile(); bytes += f.size; files.push({ name: h.name, size: f.size, modified: f.lastModified }); }
    } catch (e) { /* counted as empty */ }
    out.push({ id, bytes, files: files.sort((x, y) => y.size - x.size) });
  }
  return out;
}
// What a leftover folder's audio says it is (its title and author), for the list in Settings.
export async function leftoverTitle(id) {
  try { const a = await stored(id, 'audio'); if (!a || !a.size) return ''; const t = (await openAudio(a)).tags; return [t.title, t.author].filter(Boolean).join(' · '); } catch (e) { return ''; }
}
export async function clearLeftovers() {
  const list = await leftovers();
  for (const x of list) await store('remove', x.id).catch(() => {});
  log('leftover files cleared: ' + list.length + ' folders, ' + (list.reduce((n, x) => n + x.bytes, 0) / 1048576).toFixed(1) + ' MB');
  return list.length;
}

export async function heal() {
  let copy = null, text = '';
  try { const f = await stored(COPY[0], COPY[1]); if (f) { text = await f.text(); copy = JSON.parse(text); } } catch (e) { copy = null; }
  const has = (s) => !!s && Array.isArray(s.books) && (s.books.length > 0 || (s.trash || []).length > 0);
  const folders = await bookFolders(), known = new Set([...state.books.map((b) => b.id), ...(state.trash || []).filter((x) => x.kind === 'book').map((x) => x.book.id)]);
  const lost = folders.filter((id) => !known.has(id));
  // how much is kept in localStorage, and in what: WebKit has emptied it on passing 2.5 million characters (bug 245479)
  let keys = -1, sizes = '', back = 0;
  try {
    keys = localStorage.length;
    const all = [];
    for (let i = 0; i < keys; i++) { const k = localStorage.key(i); all.push([k, (localStorage.getItem(k) || '').length]); }
    sizes = ' (' + all.reduce((n, x) => n + x[1], 0) + ' characters: ' + all.sort((x, y) => y[1] - x[1]).slice(0, 4).map((x) => x[0].replace('borkmark.', '') + ' ' + x[1]).join(', ') + ')';
  } catch (e) { /* no storage */ }
  log('library record: ' + found + ', ' + state.books.length + ' books, ' + keys + ' things kept' + sizes + '; copy with the files: ' + (copy ? (copy.books || []).length + ' books' : 'none')
    + '; book folders on the device: ' + folders.length + (lost.length ? ', ' + lost.length + ' not in the library' : ''));
  // The record gone, and a copy with something in it: the copy is the record, from the next moment.
  if (!has(state) && has(copy) && !sessionStorage.getItem('borkmark.healed')) {
    try {
      sessionStorage.setItem('borkmark.healed', '1');   // once a sitting: never a loop
      localStorage.setItem(KEY, text);
      log('library restored from the copy kept with the files: ' + copy.books.length + ' books');
      flushLog();
      location.reload();
      return;
    } catch (e) { log('library not restored: ' + ((e && e.message) || e)); }
  }
  if (!has(state) && has(copy)) return;   // could not be restored: the copy is left as it is, not written over
  // A book put back earlier that turned out to be a second copy of one in the library (an old folder
  // left behind, found on a Mac whose record was whole, 2026-12-10): to Recently deleted.
  const twin = (b) => state.books.some((o) => o !== b && !o.recovered && Math.abs(o.duration - b.duration) < 1.5);
  for (const b of state.books.filter((x) => x.recovered && !x.marks.length && twin(x))) {
    state.books.splice(state.books.indexOf(b), 1);
    (state.trash = state.trash || []).push({ kind: 'book', at: Date.now(), book: b });
    back++;
    log('a book put back from the device was a second copy of one in the library: moved to Recently deleted (' + b.title + ')');
  }
  // Books on the device that the record doesn't know are made books again, but only when the record
  // was lost: beside a whole record, a folder it doesn't know is an old one left behind.
  for (const id of has(state) && found === 'ok' ? [] : lost) {
    try {
      const book = await rebuild(id);
      if (!book || state.books.some((b) => b.id === id)) continue;
      state.books.push(book); back++;
      log('book found on the device and put back in the library: ' + book.title + ' (its bookmarks were not with its files)');
    } catch (e) { log('a book folder on the device could not be read: ' + ((e && e.message) || e)); }
  }
  ready = true;
  if (back) { save(true); renderLibrary(); }
  keepCopy();
}
