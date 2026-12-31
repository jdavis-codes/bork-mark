// Shared books: a Google Drive folder that holds a book's files and one bookmarks file per reader.
// Fetching such a book onto this device, showing the other readers' bookmarks, publishing one's
// own, and putting a book of one's own into a new folder. The Drive calls themselves are in drive.js.
//
// A folder made here is laid out for whoever opens it in Drive: the book itself at the top (the
// audio, its text, the PDFs, the cover), each reader's bookmarks to read in Notes, the book's
// pictures in Figures, and what only the app reads in “BorkMark data” (see DIRS). Where a
// file sits makes no difference to reading it: the folder is listed one level down, and files
// are told apart by name, so a folder made by hand, or laid out flat by an older version, works too.
//
// A folder holds the audio, and whichever of these there are: the text (an EPUB, Markdown or plain
// text), a PDF page scan, an extras PDF, a cover picture, and each reader's bookmarks. Those are
// two files: `<reader>.bork.json` for the app, and `<reader>.bork.md` beside it, which is only
// for reading (it opens cleanly in Google Drive). A `.bork.md` with no `.bork.json` beside it is
// an export in the format of exchange.js, or from before there were two, and is read as that. A folder made by hand works as it is. One made here also has `bork.json`,
// which names each file and gives the book's details, and carries the text as this app keeps it
// (the text, what was found in it, its pictures), since the EPUB itself is not kept. It also holds
// what the sharer's copy has worked out by listening, so that nobody else's has to: the chapters'
// names, and where in the text the audio has been heard to be (see infoOf).

import { chapterName, chaptersChanged, keepAudioChapters } from './chapter-names.js';
import { removeCover, removePageScan, removeText, showCover, usePageScan, useText } from './book-files.js';
import { removeExtras, useExtras } from './extras.js';
import { newBorky } from './borky.js';
import * as drive from './drive.js';
import { bookmarksData, bookmarksMarkdown, markFrom, readBookmarks, sameBook } from './exchange.js';
import { renderJump } from './jumps.js';
import { crumb, detail, leavingNow, log, mb } from './log.js';
import { avatar, renderMarks } from './marks.js';
import { chapterAt, cur, seek } from './player.js';
import { runQueue } from './queue.js';
import { rematch } from './quotes.js';
import { META, onSave, resolveMeta, save, settings, state } from './state.js';
import { metaChanged } from './info.js';
import { download, store, stored } from './storage.js';
import { trashMark } from './trash.js';
import { busy } from './ui/busy.js';
import { $, bookPaused, el, fmt, icon, setAttr, setText, toast } from './ui/dom.js';
import { closeSheet, openSheet } from './ui/sheets.js';

const MARKS = /\.bork\.md$/i, DATA = /\.bork\.json$/i, AUDIO = /\.(m4b|m4a|mp3|aac)$/i, TEXT = /\.(epub|md|markdown|mdown|txt|text)$/i, PDF = /\.pdf$/i, PICTURE = /\.(jpe?g|png|webp)$/i;
const MANIFEST = 'bork.json';
const said = (err) => (err && err.message) || String(err);
// ---------- how a folder made here is laid out ----------
const DIRS = { notes: 'Notes', figures: 'Figures', data: 'BorkMark data' };
const DIRS_WERE = { data: 'Bork Mark data' };   // as folders made before the name lost its space call it: still found
// Which of those a file belongs in, by its name: '' for the top of the folder.
const dirFor = (name) => (MARKS.test(name) ? 'notes' : /^figure-\d+/.test(name) ? 'figures' : DATA.test(name) || name === MANIFEST || name === 'book-text.json' ? 'data' : '');
// The folder a file of that name goes in: one of the three, made the first time it is needed by
// the sharer's copy (nobody else can make one), or the top. `listing` is the folder as just listed, if it has been.
async function placeFor(b, name, listing) {
  const key = dirFor(name), dirs = b.drive.dirs || (b.drive.dirs = {});
  if (!key) return b.drive.folder;
  if (!dirs[key]) {
    const f = listing || await drive.folder(b.drive.folder);
    dirs[key] = f.dirs[DIRS[key]] || f.dirs[DIRS_WERE[key]] || (b.drive.owner ? await drive.makeFolder(DIRS[key], b.drive.folder) : '');
  }
  return dirs[key] || b.drive.folder;
}
// A folder laid out flat by an older version is put in order by the sharer's copy: each file
// that belongs in one of the three folders is moved there. Its name, and so everything that reads it, stays the same.
async function tidy(b) {
  const f = await drive.folder(b.drive.folder);
  let moved = 0;
  for (const x of f.files) {
    if (x.dir || !dirFor(x.name)) continue;
    await drive.move(x.id, await placeFor(b, x.name, f), b.drive.folder);
    moved++;
  }
  b.drive.layout = 2;
  save(true);
  if (moved) log('tidied the shared folder: ' + moved + ' files into folders');
}
// A picture's kind, from how its file begins, so a figure has a name Drive can open.
const PICTURES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml' };
async function pictureExt(blob) {
  const h = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
  return h[0] === 0x89 && h[1] === 0x50 ? '.png' : h[0] === 0xff && h[1] === 0xd8 ? '.jpg' : h[0] === 0x47 && h[1] === 0x49 ? '.gif' : h[0] === 0x52 && h[8] === 0x57 ? '.webp' : h[0] === 0x3c ? '.svg' : '';
}

// The files that hold readers' bookmarks: each .bork.json, and each .bork.md that has none beside it.
const readerFiles = (files) => files.filter((f) => DATA.test(f.name) || (MARKS.test(f.name) && !files.some((x) => x.name === f.name.replace(MARKS, '.bork.json'))));

// ---------- what is in a folder ----------
// Which file is which: by bork.json when the folder has one, else by kind of file. Of two PDFs,
// the one named like extras is the extras.
function sortFolder(files, named) {
  const by = (name) => (name && files.find((f) => f.name === name)) || null;
  const marks = readerFiles(files);
  if (named) return { audio: by(named.audio), text: by(named.text), textMeta: by(named.textMeta), images: (named.images || []).map(by), pages: by(named.pages), extras: by(named.extras), cover: by(named.cover), marks };
  const rest = files.filter((f) => !MARKS.test(f.name) && !DATA.test(f.name) && f.name !== MANIFEST);
  const audio = rest.filter((f) => AUDIO.test(f.name) || /^audio\//.test(f.type)).sort((x, y) => y.size - x.size)[0] || null;
  const texts = rest.filter((f) => TEXT.test(f.name)), pdfs = rest.filter((f) => PDF.test(f.name));
  const extras = pdfs.find((f) => /extra|supplement|companion|figure|bonus/i.test(f.name)) || null;
  return { audio, text: texts.find((f) => /\.epub$/i.test(f.name)) || texts[0] || null, textMeta: null, images: [], pages: pdfs.find((f) => f !== extras) || null, extras,
    cover: rest.find((f) => PICTURE.test(f.name)) || null, marks };
}
// Looks a folder up: { id, name, author, parts, info, size, holds, kinds, readers, duration, summary }. `info` is bork.json's contents, when it is there.
export async function lookUp(id) {
  const f = await drive.folder(id), manifest = f.files.find((x) => x.name === MANIFEST);
  let info = null;
  if (manifest) try { info = JSON.parse(await (await drive.fetchFile(manifest)).text()); } catch (e) { /* unreadable: go by the kinds of file */ }
  const parts = sortFolder(f.files, info && info.files);
  if (!parts.audio) throw new Error('No audiobook in that folder');
  const all = [parts.audio, parts.text, parts.textMeta, parts.pages, parts.extras, parts.cover, ...parts.images].filter(Boolean);
  const size = all.reduce((n, x) => n + x.size, 0);
  const has = ['audio', parts.text ? 'text' : '', parts.pages ? 'page scan' : '', parts.extras ? 'extras' : ''].filter(Boolean).join(', ');
  const holds = mb(size) + ' · ' + has + (parts.marks.length ? ' · bookmarks from ' + parts.marks.length + (parts.marks.length === 1 ? ' reader' : ' readers') : '');
  // `kinds` names the pieces the folder has, as Add a book names them; `duration` is the audio's length in seconds, when bork.json says.
  const kinds = ['audio', parts.text ? 'text' : '', parts.pages ? 'pages' : '', parts.extras ? 'extras' : ''].filter(Boolean);
  return { id, name: (info && info.title) || f.name, author: (info && info.author) || '', parts, info, seen: manifest ? manifest.modified : '', size, holds,
    kinds, readers: parts.marks.length, duration: (info && Number(info.duration)) || 0,
    summary: ((info && info.title) || f.name) + ' · ' + holds };
}

// Fetches a looked-up book's files for the Add a book sheet. The audio goes straight into the
// store under the new book's ID; the rest are small enough to hand over in memory.
// Resolves to what addFiles in add-book.js takes: { files, audioName, audioKept, extra }.
// The cover picture of a looked-up book, when the folder has one as a file of its own (a cover
// inside the audio file can't be seen until that is downloaded). Resolves to a Blob or null.
export const coverOf = (look) => (look.parts.cover ? drive.fetchFile(look.parts.cover).catch(() => null) : Promise.resolve(null));

export async function fetchBook(look, bookId, say) {
  const { parts, info } = look;
  log('fetching a shared book: ' + look.summary);
  await download(bookId, 'audio', drive.source(parts.audio), (p) => say('Downloading the audiobook… ' + Math.round(p * 100) + '%', p * 0.8));
  const files = { af: await stored(bookId, 'audio') };
  // Anything but the audio that can't be fetched is left out rather than stopping the book.
  const optional = async (what, get) => { try { return await get(); } catch (err) { log(what + ' not fetched: ' + said(err)); return null; } };
  say('Fetching the rest…', 0.8);
  if (parts.text && parts.textMeta) {
    files.doc = await optional('text', async () => {
      const kept = JSON.parse(await (await drive.fetchFile(parts.textMeta)).text()), images = [];
      for (const f of parts.images) images.push(f ? await drive.fetchFile(f) : new Blob([]));
      return { text: await (await drive.fetchFile(parts.text)).text(), toc: kept.toc || [], pages: kept.pages || [], figures: kept.figures || [], images, ...Object.fromEntries(META.map((k) => [k, (info && info[k]) || ''])) };
    });
  } else if (parts.text) files.tf = await optional('text', () => drive.fetchFile(parts.text));
  if (parts.pages) files.pf = await optional('page scan', () => drive.fetchFile(parts.pages));
  if (parts.extras) files.xf = await optional('extras', () => drive.fetchFile(parts.extras));
  if (parts.cover) files.cf = await optional('cover', () => drive.fetchFile(parts.cover));
  const extra = { drive: { folder: look.id, name: look.name } };
  if (info) extra.fromText = Object.fromEntries(META.map((k) => [k, String(info[k] || '')]));   // the details as the sharer had them
  if (files.doc) extra.drive.text = true;   // the sharer's very text, so places in it mean the same here
  // Once the book is made: the chapter names and the rest of what the sharer's copy worked out.
  const finish = (book) => { applyInfo(book, info); book.drive.infoSeen = look.seen; book.drive.pieces = { ...((info && info.changed) || {}) }; };   // the pieces as fetched
  return { files, audioName: parts.audio.name, audioKept: true, textName: (info && info.textName) || undefined, extra, finish };
}

// ---------- the other readers' bookmarks ----------
// Kept with the open book as cur.shared: [{ id, modified, who, marks }], one entry per reader's
// file. They are shown in the Bookmarks sheet among one's own, and never mixed into book.marks.
// A copy stays on the device so they are there offline.
const AGAIN = 60000;   // not asked for more often than this
function theirMarks(file, source) {
  let meta = {}, marks = [], whole = true;   // whole: read as written (an unreadable file is not an empty one)
  if (DATA.test(file.name)) { try { const j = JSON.parse(source); meta = j || {}; whole = Array.isArray(meta.marks); marks = (Array.isArray(meta.marks) ? meta.marks : []).filter((k) => k && typeof k.t === 'number' && k.t >= 0); } catch (e) { whole = false; /* unreadable: nothing from this reader */ } }
  else ({ meta, marks } = readBookmarks(source));
  const who = String(meta.by || file.name.replace(MARKS, '').replace(DATA, '').replace(/-[0-9a-f]{4}$/, '') || 'A reader').slice(0, 40);
  const person = { by: who, name: String(meta.name || who).slice(0, 80), email: String(meta.email || '').slice(0, 120), photo: /^https:\/\//.test(meta.photo || '') ? String(meta.photo).slice(0, 400) : '' };
  // Where they are in the book, when the folder shows that (renderProgress).
  if (Number(meta.at) >= 0 && meta.at !== '' && meta.at != null) Object.assign(person, { at: Number(meta.at), atWhen: Number(meta.atWhen) || 0 });
  // One's own jump list (jumps.js), which rides with the place.
  if (Array.isArray(meta.jumps) && Number(meta.jumpsWhen) > 0) Object.assign(person, { jumps: meta.jumps.filter((j) => j && j.from >= 0 && j.to >= 0 && j.when > 0).slice(-60).map((j) => ({ from: Number(j.from), to: Number(j.to), when: Number(j.when) })), jumpsWhen: Number(meta.jumpsWhen) });
  return { person, raw: whole ? marks : null, marks: marks.filter((k) => k.before || k.after || k.transcript || k.note).map((k) => ({
    id: file.id + ':' + k.t, who, t: k.t, created: Number(k.created) || 0,
    status: k.status === 'done' && (k.before || k.after) ? 'done' : 'heard',
    before: k.before || '', after: k.after || '', transcript: k.transcript || '', page: k.page || '', section: k.section || '', note: k.note ? String(k.note) : '',
  })) };
}
export async function loadShared(mine) {
  if (!mine.book.drive) return;
  const kept = await stored(mine.book.id, 'shared');
  renderSync();
  if (kept && cur === mine && !mine.shared) try { mine.shared = JSON.parse(await kept.text()); renderMarks(); renderShare(); } catch (e) { /* fetched again below */ }
  await refreshShared(mine);
  sync();   // anything waiting from before goes now (once signed in, if the sign-in is still being renewed)
  if (cur === mine) checkIn(drive.failing() ? RETRY : EVERY);
}
// `force`: whatever the time since the last look (the regular check-in). `quiet`: an unchanged folder is not logged.
export async function refreshShared(mine, force, quiet) {
  const b = mine.book;
  if (!b.drive || !drive.canRead || !navigator.onLine || mine.refreshing || (!force && Date.now() - (mine.sharedAt || 0) < AGAIN)) return;
  mine.sharedAt = Date.now(); mine.refreshing = true;
  try {
    const f = await drive.folder(b.drive.folder), had = new Map((mine.shared || []).map((s) => [s.id, s])), now = [];
    if (b.drive.gone) { delete b.drive.gone; save(true); log('the shared folder is back'); renderShare(); }
    if (f.dirs[DIRS.notes] && b.drive.notes !== f.dirs[DIRS.notes]) { b.drive.notes = f.dirs[DIRS.notes]; save(true); }
    // The sharer's chapter names, when bork.json has changed since it was last read.
    const manifest = f.files.find((x) => x.name === MANIFEST);
    if (manifest && !b.drive.owner && manifest.modified !== b.drive.infoSeen) {
      let info = null;
      try { info = JSON.parse(await (await drive.fetchFile(manifest)).text()); } catch (e) { /* unreadable: leave the names as they are */ }
      if (cur !== mine) return;
      b.drive.infoSeen = manifest.modified;
      if (applyInfo(b, info)) { detail('chapter names taken from the shared folder'); chaptersChanged(); } else save(true);
      if (b.drive.detailsNew) { delete b.drive.detailsNew; save(true); detail('book details taken from the shared folder'); if (cur === mine) metaChanged(); }
      renderShare();
      if (info) await takePieces(mine, info, f);
    }
    const own = [], me = myEmail();
    for (const file of readerFiles(f.files).filter((x) => x.id !== b.drive.mine)) {
      if (file.id === b.drive.data && file.modified === b.drive.dataSeen) { own.push({ file }); continue; }   // one's own, as it was last read
      const same = file.id !== b.drive.data && had.get(file.id);
      if (same && same.modified === file.modified) { now.push(same); continue; }
      const { person, marks, raw } = theirMarks(file, await (await drive.fetchFile(file)).text());
      if (file.id === b.drive.data || (me && DATA.test(file.name) && person.email.toLowerCase() === me)) own.push({ file, raw, at: person.at, atWhen: person.atWhen, jumps: person.jumps, jumpsWhen: person.jumpsWhen });
      else now.push({ id: file.id, modified: file.modified, who: person.by, ...person, marks });
    }
    relabel(now);
    if (cur !== mine) return;
    takeOwn(mine, own, f.files);
    const changed = JSON.stringify(now) !== JSON.stringify(mine.shared || []);
    mine.shared = now;
    if (changed || !quiet) detail('shared bookmarks: ' + now.length + ' readers, ' + now.reduce((n, s) => n + s.marks.length, 0) + ' bookmarks' + (changed ? '' : ' (no change)'));
    if (changed) { store('write', b.id, 'shared', new Blob([JSON.stringify(now)], { type: 'application/json' })).catch(() => {}); renderMarks(); renderShare(); }
  } catch (err) {
    if (!leavingNow()) log('shared bookmarks not refreshed: ' + said(err) + (err.status ? ' (' + err.status + ')' : ', no answer'));
    if (err.status === 404 && cur === mine) folderGone(b);
    // No answer at all, as an iPhone gives for a moment after the app comes back (and once for
    // 12 minutes): asked again shortly, for as long as it lasts.
    if (!err.status && cur === mine && !document.hidden) checkIn(RETRY);
  } finally { mine.refreshing = false; }
  sync();
}
// ---------- checking in ----------
// While a shared book is open and on screen, its folder is read every minute (the others'
// bookmarks, and one's own from this account's other devices) and whatever is waiting is sent:
// not only when a bookmark is saved. A request that got no answer is asked again 5 s later, for
// as long as that lasts: it never reached Google, so it counts against nothing. Hidden, nothing
// is asked (iOS freezes the page anyway): leaving sends what is waiting, and coming back looks
// again (no more than once a minute, so a glance at the app costs nothing).
const EVERY = 60000, RETRY = 5000;
let checkTimer = null;
function checkIn(ms, force = true) { clearTimeout(checkTimer); checkTimer = setTimeout(() => checkNow(force), ms); }
async function checkNow(force) {
  checkTimer = null;
  const mine = cur;
  if (!mine || !mine.book.drive || document.hidden) return;
  await refreshShared(mine, force, true);
  await sync();
  if (cur === mine && !document.hidden && !checkTimer) checkIn(drive.failing() ? RETRY : EVERY);
}
document.addEventListener('visibilitychange', () => {
  clearTimeout(checkTimer); checkTimer = null;
  if (!cur || !cur.book.drive) return;
  if (document.visibilityState === 'visible') checkIn(0, false); else sync();
});

// The folder can't be found: deleted, in the bin, or no longer shared by link. Nothing is reset
// by itself, since it may come back (refreshShared clears this when it does) and the others'
// bookmarks already fetched are worth keeping meanwhile. Sending stops, and the Sharing sheet says
// so and offers to stop sharing. One's own bookmarks are the book's, on the device, all along.
function folderGone(b) {
  if (b.drive.gone) return;
  b.drive.gone = true;
  save(true);
  log('the shared folder can’t be found');
  renderShare(); renderSync();
}

// ---------- one account, several devices ----------
// A reader file that carries one's own email address is one's own, whichever device wrote it:
// every copy of the app signed in to that account reads and writes the same pair of files (the
// one whose ID sorts first, so that all of them choose alike), and the others are put in the bin
// the next time bookmarks are sent. Nothing checks the address beyond its being in the file.
// The bookmarks are merged one by one. A bookmark is the same on every device by when it was
// made (`created`); what can differ is its quote and its note (`sig`). `drive.known` holds each
// one as this device last saw it in the file, which tells who changed what: in the file and
// unknown here is new, and added; known but no longer in the file was deleted on another device,
// and goes to Recently deleted here; known and no longer here was deleted here, and is not
// brought back; changed only in the file is taken, changed here is kept (and sent). Where both
// differ and that record can't say who changed it (a device new to the file has none), the one
// changed last wins: each bookmark carries when its quote or note last changed (`edited`, noted
// by `stampEdits` at every save). Before that, a device new to the file kept its own older note
// and sent it over a newer one made elsewhere.
const myEmail = () => ((settings.shareWho && settings.shareWho.email) || '').toLowerCase();
const keyOf = (m) => String(Number(m.created) || 0);
const sig = (m) => (m.status === 'done' ? (m.before || '') + '¦' + (m.after || '') : '') + '|' + (m.note || '');
const stemOf = (name) => name.replace(DATA, '').replace(MARKS, '');
// Notes when a bookmark's quote or note has changed since the last save (`drive.own`: each as it was then).
function stampEdits(b) {
  const own = b.drive.own || (b.drive.own = {}), now = Date.now();
  for (const m of b.marks) {
    const key = keyOf(m), s = sig(m);
    if (own[key] !== undefined && own[key] !== s) m.edited = now;
    own[key] = s;
  }
}
// Whether the file's bookmark k is to replace m, which differs from it.
function theirsWins(m, k, known) {
  if (m.status === 'done' && k.status !== 'done') return false;
  if (sig(m) === known) return true;                      // unchanged here since it was last seen in the file
  if (known !== undefined && sig(k) === known) return false;   // unchanged there
  return (Number(k.edited) || 0) > (m.edited || 0);
}
// own: [{ file, raw }] for each of one's files in the folder (raw: its bookmarks, or nothing when
// it has not changed since it was read); all: the folder's files.
function takeOwn(mine, own, all) {
  const b = mine.book, d = b.drive;
  if (!own.length) return;
  // One's place in the book, as this account last sent it from another device (or from this one,
  // before its record was lost): taken when it was sent after the place last moved here, the book
  // is paused, and it is somewhere else.
  const place = own.filter((o) => typeof o.at === 'number' && o.atWhen).sort((x, y) => y.atWhen - x.atWhen)[0];
  if (place && cur === mine && bookPaused() && place.atWhen > (b.posWhen || 0) + 5000 && Math.abs(place.at - (b.position || 0)) > 15) {
    log('place taken from the shared folder: ' + fmt(place.at) + ' (here it was ' + fmt(b.position || 0) + ')');
    seek(place.at);
    b.posWhen = place.atWhen;
    toast('Picked up at ' + fmt(place.at) + ', where you were on your other device');
  }
  // The jump list, as it was last changed on any of one's devices: the newer list is the one kept.
  const hops = own.filter((o) => o.jumps && o.jumpsWhen).sort((x, y) => y.jumpsWhen - x.jumpsWhen)[0];
  if (hops && hops.jumpsWhen > (b.jumpsWhen || 0)) { b.jumps = hops.jumps; b.jumpsWhen = hops.jumpsWhen; if (cur === mine) renderJump(); }
  const first = own.map((o) => o.file).sort((x, y) => (x.id < y.id ? -1 : 1))[0];
  if (first.id !== d.data) {
    // Another device's file is the one to use: this device has seen none of it yet.
    const md = all.find((x) => x.name === stemOf(first.name) + '.bork.md');
    Object.assign(d, { data: first.id, mine: md ? md.id : '', stem: stemOf(first.name), known: {}, dataSeen: '', sum: '' });
    log('bookmarks from another device signed in to the same account: using its file, ' + first.name);
  }
  d.spare = own.filter((o) => o.file.id !== d.data).flatMap((o) => [o.file.id, (all.find((x) => x.name === stemOf(o.file.name) + '.bork.md') || {}).id]).filter(Boolean);
  // Until the sign-in said whose they are, one's own files were listed among the others'.
  const ids = new Set(own.map((o) => o.file.id)), others = (mine.shared || []).filter((s) => !ids.has(s.id));
  if (mine.shared && others.length !== mine.shared.length) {
    mine.shared = others;
    store('write', b.id, 'shared', new Blob([JSON.stringify(others)], { type: 'application/json' })).catch(() => {});
    renderMarks(); renderShare();
  }
  const known = d.known || (d.known = {}), here = new Map(b.marks.map((m) => [keyOf(m), m]));
  let added = 0, taken = 0, gone = 0;
  const add = (k) => { const m = markFrom(k); b.marks.push(m); here.set(keyOf(m), m); if (d.own) d.own[keyOf(m)] = sig(m); added++; };
  for (const o of own) {
    if (!o.raw) continue;
    const main = o.file.id === d.data, there = new Map(o.raw.filter((k) => k.t <= b.duration + 1).map((k) => [keyOf(k), k]));
    for (const [key, k] of there) {
      const m = here.get(key);
      if (!m) { if (!(key in known)) add(k); if (main && !(key in known)) known[key] = sig(k); continue; }
      if (!main) continue;
      if (sig(m) !== sig(k) && !theirsWins(m, k, known[key])) d.sum = '';   // this device's is the one to keep: sent again
      else if (sig(m) !== sig(k)) {
        // In place: an open note editor, and anything else holding the bookmark, keeps the same one.
        const id = m.id;
        for (const f of Object.keys(m)) delete m[f];
        Object.assign(m, markFrom(k), { id });
        if (d.own) d.own[key] = sig(m);   // taken, not changed here
        taken++;
      }
      known[key] = sig(k);
    }
    if (!main) continue;
    for (const key of Object.keys(known)) {
      if (there.has(key)) continue;
      const m = here.get(key);
      if (m) { b.marks = b.marks.filter((x) => x !== m); trashMark(b, m); here.delete(key); gone++; }
      delete known[key];
    }
    d.dataSeen = o.file.modified;
  }
  if (added || taken || gone) {
    b.marks.sort((x, y) => y.created - x.created);
    log('bookmarks from another device: ' + added + ' added, ' + taken + ' changed, ' + gone + ' deleted');
    renderMarks(); rematch(); runQueue();
  }
  save(true);
}

// ---------- publishing one's own ----------
// A short mark of what the bookmarks file would hold, to tell whether it has changed since it was published.
function marksSum(b) {
  let h = 5381;
  for (const m of b.marks) for (const c of m.t + '|' + m.status + '|' + (m.before || '') + (m.after || '') + (m.transcript || '') + '|' + (m.note || '')) h = ((h << 5) + h + c.charCodeAt(0)) | 0;
  return b.marks.length + ':' + h;
}
// What each reader is called, so that no two are called the same: the first name; with the last
// name's initial where two share a first name (“James D.”); the whole last name where they share
// that initial too. people: [{ key, name }]. Resolves to a Map of key to label.
export function nameLabels(people) {
  const parts = people.map((p) => { const w = String(p.name || '').trim().split(/\s+/).filter(Boolean); return { key: p.key, first: w[0] || 'A reader', last: w.length > 1 ? w[w.length - 1] : '' }; });
  const tally = (of) => { const n = new Map(); for (const p of parts) n.set(of(p), (n.get(of(p)) || 0) + 1); return n; };
  const first = (p) => p.first.toLowerCase(), initial = (p) => first(p) + ' ' + p.last.slice(0, 1).toLowerCase();
  const firsts = tally(first), initials = tally(initial);
  return new Map(parts.map((p) => [p.key, firsts.get(first(p)) < 2 || !p.last ? p.first : initials.get(initial(p)) < 2 ? p.first + ' ' + p.last.slice(0, 1).toUpperCase() + '.' : p.first + ' ' + p.last]));
}
// Gives each reader in the list, and each of their bookmarks, the label they go by here (one's own name counts among them).
function relabel(list) {
  const mine = settings.shareWho && settings.shareWho.name;
  const labels = nameLabels([...(mine ? [{ key: 'me', name: mine }] : []), ...list.map((s) => ({ key: s.id, name: s.name || s.by || s.who }))]);
  for (const s of list) { s.who = labels.get(s.id) || s.who; for (const m of s.marks) m.who = s.who; }
}
const fileSafe = (s) => s.replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/ /g, '-').slice(0, 40) || 'reader';
// Writes this reader's bookmarks into the book's folder, as the app's file and the one for reading:
// new ones the first time, the same ones after.
async function publishMarks(b) {
  if (!allowed(b)) throw new Error('Sharing needs your agreement');
  const by = settings.shareName || 'A reader';
  // First, what another device signed in to this account has sent: read by a copy that is
  // about to write, so that nothing of it is written over.
  if (cur && cur.book === b && myEmail()) {
    const mine = cur;
    try {
      const list = () => drive.folder(b.drive.folder);
      const f = await list().catch((err) => { if (err.status) throw err; return new Promise((r) => setTimeout(r, 2500)).then(list); }), own = [];   // no answer: once more
      // One's file is no longer in the folder (binned, as leaving on another device does): made again.
      if (b.drive.data && !f.files.some((x) => x.id === b.drive.data)) { b.drive.data = ''; b.drive.mine = ''; b.drive.known = {}; b.drive.dataSeen = ''; }
      for (const file of readerFiles(f.files).filter((x) => DATA.test(x.name))) {
        if (file.id === b.drive.data && file.modified === b.drive.dataSeen) { own.push({ file }); continue; }
        const { person, raw } = theirMarks(file, await (await drive.fetchFile(file)).text());
        if (file.id === b.drive.data || person.email.toLowerCase() === myEmail()) own.push({ file, raw });
      }
      if (cur === mine) takeOwn(mine, own, f.files);
    } catch (err) {
      // Not sent unread: that would write over whatever another device has put there since.
      detail('own bookmarks not read before sending: ' + said(err));
      throw Object.assign(new Error('The shared folder could not be read, so your bookmarks were not sent: ' + said(err)), { status: err.status });
    }
  }
  const sum = marksSum(b), at = Math.round(b.position || 0), marksToo = sum !== b.drive.sum || !b.drive.mine;
  if (!b.drive.stem) b.drive.stem = fileSafe(by) + '-' + crypto.randomUUID().slice(0, 4);
  // A file that has since been deleted from the folder is made again.
  const put = (key, ext, text, type) => {
    const blob = new Blob([text], { type }), fresh = async () => drive.upload({ name: b.drive.stem + ext, blob, parent: await placeFor(b, b.drive.stem + ext) });
    return b.drive[key] ? drive.upload({ id: b.drive[key], blob }).catch((err) => { if (err.status !== 404) throw err; return fresh(); }) : fresh();
  };
  try {
    b.drive.data = await put('data', '.bork.json', bookmarksData(b, by, settings.shareWho, progressOn(b) ? { at, atWhen: Date.now(), ...(b.jumpsWhen ? { jumps: b.jumps || [], jumpsWhen: b.jumpsWhen } : {}) } : null), 'application/json');
    if (marksToo) b.drive.mine = await put('mine', '.bork.md', bookmarksMarkdown(b, by, true), 'text/markdown');   // the one for reading says nothing of the place
  } catch (err) {
    // Google lets this app write only where it made the folder itself, so in a folder someone
    // else shared a reader's bookmarks are refused (403). Remembered, so it isn't tried and
    // offered over and over: the bookmarks stay on the device, as they always are.
    if (err.status !== 403 || b.drive.owner) throw err;
    b.drive.closed = true;
    save(true);
    log('the shared folder refused this reader’s bookmarks: ' + said(err));
    if (cur && cur.book === b) { renderShare(); renderSync(); }
    throw new Error(REFUSED + ' Your bookmarks stay on this device; request access from Sharing.');
  }
  b.drive.sum = sum; b.drive.pushed = Date.now(); b.drive.at = at;
  b.drive.known = Object.fromEntries(b.marks.map((m) => [keyOf(m), sig(m)]));
  // The files this account's other devices wrote before: everything in them is in this one now.
  for (const id of b.drive.spare || []) await drive.trash(id).catch(() => {});
  delete b.drive.spare;
  save(true);
  if (marksToo) log('published ' + b.marks.length + ' bookmarks to the shared folder'); else detail('place in the book sent to the shared folder: ' + fmt(at));
  if (cur && cur.book === b) renderShare();
}

// ---------- keeping one's own in step ----------
// In a shared book every change to one's bookmarks goes up a moment later, for as long as the
// Google sign-in lasts (about an hour, or as long as it is kept; see drive.js). Once it has lapsed, the Bookmarks sheet's
// heading shows a pill, “Not synced”, that signs in again and sends what has changed: only a tap
// can do that.
const SOON = 2500;
let syncTimer = null, syncing = false, refused = '';   // refused: the bookmarks as they were when sending them last failed
const marksStale = (b) => (b.marks.length > 0 || !!b.drive.mine) && (marksSum(b) !== b.drive.sum || !b.drive.data);
const infoStale = (b) => !!b.drive.owner && (infoSum(b) !== b.drive.infoSum || b.drive.layout !== 2);   // the sharer's copy keeps bork.json up to date too, and the folder in order
// One's place in the book goes up with one's bookmarks, and by itself after every few minutes of
// listening while signed in. It never asks for a sign-in: only bookmarks show “Not synced”.
const FAR = 300;
const progressOn = (b) => !!b.drive && b.drive.progress !== false;
const placeStale = (b) => !!b.drive && !b.drive.gone && !b.drive.closed && drive.canWrite && progressOn(b) && !!b.drive.data && Math.abs((b.position || 0) - (b.drive.at == null ? -FAR : b.drive.at)) >= FAR;
const piecesStale = (b) => !!b.drive.owner && !!(b.drive.pending && b.drive.pending.length);   // the sharer's copy: a piece replaced here, not yet in the folder (sendPieces)
const stale = (b) => !!b.drive && !b.drive.gone && !b.drive.closed && drive.canWrite && (marksStale(b) || infoStale(b) || piecesStale(b));
const stamp = (b) => marksSum(b) + '|' + (b.drive.owner ? infoSum(b) + '|' + (b.drive.layout || 1) + '|' + (b.drive.pending || []).join() : '');
// After Drive says something is missing: is it the folder itself?
async function stillThere(b) {
  try { await drive.folder(b.drive.folder); } catch (err) { if (err.status === 404 && cur && cur.book === b) folderGone(b); }
}
// Local to this copy of a book. A link, an old sync or another book never grants consent.
const allowed = (b) => !!b.drive && !!myEmail() && b.drive.consentFor === myEmail();
function consent(b, proceed) {
  if (allowed(b)) return proceed();
  const dlg = $('consentDlg'), check = $('consentCheck'), go = $('consentGo');
  if (dlg.open) return;
  const folder = b.drive;
  $('consentBook').textContent = '“' + b.title + '”' + (signedUp() && myEmail() ? ' · ' + myEmail() : '');
  check.checked = false;
  go.disabled = true;
  go.textContent = signedUp() ? 'Agree and share' : 'Continue with Google';
  check.onchange = () => { go.disabled = !check.checked; };
  $('consentCancel').onclick = () => dlg.close();
  go.onclick = () => {
    if (!check.checked || b.drive !== folder || !cur || cur.book !== b) return dlg.close();
    dlg.close();
    proceed();   // keep the tap that opens Google's popup
  };
  dlg.showModal();
}
async function authorize(b) {
  const folder = b.drive;
  await drive.signIn();
  const u = await drive.me();
  if (!u.email || !cur || cur.book !== b || b.drive !== folder) throw new Error('Could not confirm the account and book');
  const email = u.email.toLowerCase();
  if (folder && folder.consentFor && folder.consentFor !== email) {
    drive.signOut();
    throw new Error('Account changed. Use the original account for this book.');
  }
  settings.shareWho = { name: (u.name || 'A reader').slice(0, 80), email: u.email, photo: u.photo || '' };
  settings.shareName = settings.shareWho.name.split(/\s+/)[0].slice(0, 40);
  if (folder) folder.consentFor = email;
  save(true);
}
$('consentToggle').addEventListener('click', () => {
  const b = cur && cur.book;
  if (!b || !b.drive || working) return;
  if (syncing) return toast('Wait for the current sync to finish, then try again.');
  if (!allowed(b)) return syncNow();
  delete b.drive.consentFor;
  save(true);
  renderShare();
  toast('Sync paused here. Existing shared files remain in Drive.');
});
// Sends whichever of the two has changed.
async function send(b) {
  if (!allowed(b)) throw new Error('Sharing needs your agreement');
  if (b.drive.owner && b.drive.layout !== 2) await tidy(b);
  if (marksStale(b) || !b.drive.data || placeStale(b)) await publishMarks(b);
  if (piecesStale(b)) await sendPieces(b);   // writes bork.json too
  if (b.drive.owner && infoSum(b) !== b.drive.infoSum) await publishInfo(b);
  if (b.drive.owner) await checkAccess(b);
}
// ---------- who may add bookmarks ----------
// A reader's bookmarks go into the book's Notes folder, and Drive only lets them in when that
// folder is shared as “Anyone with the link: Editor”. That is the sharer's to set, in Google
// Drive. So the sharer's copy says how, and keeps saying so until it sees that it is done (it
// looks whenever it is signed in); and a reader whose bookmarks were refused is pointed at the
// folder in Drive to ask for it there, with a button to check whether it has been given.
const notesUrl = (b) => 'https://drive.google.com/drive/folders/' + ((b.drive.dirs && b.drive.dirs.notes) || b.drive.notes || b.drive.folder);
const REFUSED = 'The author has not enabled edit access for your account.';
const DRIVE = 'M9 3h6l6.500 11-3 5.500h-13l-3-5.500zM15 3L8.500 14l-3 5.500M8.500 14h13M9 3l6.500 11';   // Google Drive's mark
const HOW_TO_OPEN = 'In Google Drive, open this book’s Notes folder, then Share → General access → “Anyone with the link” → Editor.';
let looked = 0;   // when the sharer's copy last looked at how Notes is shared
async function checkAccess(b) {
  if (!allowed(b) || !b.drive.owner || !drive.signedIn() || Date.now() - looked < 5000) return;
  looked = Date.now();
  try {
    const open = (await drive.linkRole(await placeFor(b, 'x.bork.md'))) === 'writer';
    if (open !== !!b.drive.open) { b.drive.open = open; save(true); log(open ? 'readers can add their bookmarks to the shared folder' : 'readers can’t add bookmarks to the shared folder yet'); if (cur && cur.book === b) renderShare(); }
  } catch (err) { detail('could not see how the Notes folder is shared: ' + said(err)); }
}
function renderAccess(b, gone) {
  const d = b.drive, mine = !!d && !!d.owner && !gone && !d.open, refused = !!d && !d.owner && !gone && !!d.closed;
  $('shareAccess').hidden = !mine && !refused;
  if (!mine && !refused) return;
  if (mine) $('shareAccessText').textContent = 'Readers can’t add their bookmarks yet. ' + HOW_TO_OPEN;
  else {
    // Asking is done in Google Drive, by whatever means the reader has: the sentence links there.
    const link = el('a', '', 'Open in Drive');
    link.id = 'shareAsk'; link.href = notesUrl(b); link.target = '_blank'; link.rel = 'noopener';
    $('shareAccessText').replaceChildren(REFUSED + ' ', link, ' and request edit access.');
  }
  $('shareNotes').hidden = !mine; $('shareNotes').href = notesUrl(b);
  $('shareRetry').hidden = !refused; $('shareRetry').disabled = !!working;
}
$('shareRetry').addEventListener('click', () => {
  const b = cur && cur.book;
  if (!b || !b.drive) return;
  b.drive.closed = undefined;   // tried afresh: a refusal sets it again
  syncNow();
});

// How one's own bookmarks stand: 'going' (on their way), 'stale' (changed, and a tap is needed to
// sign in again), 'closed' (the folder takes none from this reader), 'synced', or '' (not shared).
function syncState(b) {
  if (!b || !b.drive || b.drive.gone || !drive.canWrite) return '';
  if (b.drive.closed) return 'closed';
  if (!allowed(b)) return 'stale';
  if (!stale(b)) return 'synced';
  return syncing || !!working || (drive.signedIn() && stamp(b) !== refused) ? 'going' : 'stale';
}
const SYNC_SAYS = {
  synced: 'Your bookmarks are synced', going: 'Sending your bookmarks to the shared folder',
  stale: 'Your bookmarks have changed: tap to send them to the shared folder', closed: 'Your bookmarks stay on this device',
};
function renderSync() {
  const b = cur && cur.book, now = syncState(b), show = now === 'going' || now === 'stale';
  $('shareSync').hidden = !now;
  if (now) { setAttr($('shareSync'), 'data-state', now); setAttr($('shareSync'), 'aria-label', SYNC_SAYS[now]); }
  $('marksSync').hidden = !show;
  if (!show) return;
  $('marksSync').classList.toggle('going', now === 'going');
  setText($('marksSyncText'), now === 'going' ? 'Syncing…' : 'Not synced');
  setAttr($('marksSync'), 'aria-label', SYNC_SAYS[now]);
}
async function sync() {
  clearTimeout(syncTimer); syncTimer = null;
  const b = cur && cur.book;
  if (b && allowed(b) && (stale(b) || placeStale(b)) && drive.signedIn() && !syncing && !working && stamp(b) !== refused) {
    const sum = stamp(b);
    syncing = true; renderSync();
    try { await send(b); refused = ''; } catch (err) {
      // Refused by Drive: not tried again until something changes. Not answered: the check-in asks again shortly.
      if (err.status) refused = sum; else if (cur && cur.book === b && !document.hidden) checkIn(RETRY);
      log('not sent to the shared folder: ' + said(err) + (err.status ? ' (' + err.status + ')' : ', no answer'));
      if (err.status === 404) await stillThere(b);
    }
    syncing = false;
    if (cur && cur.book === b && stale(b) && stamp(b) !== sum) later();   // changed again meanwhile
  }
  renderSync();
}
function later() { if (!syncTimer) syncTimer = setTimeout(sync, SOON); }
onSave(() => { if (cur && cur.book.drive) { stampEdits(cur.book); later(); } });
drive.onSignIn(() => { renderSync(); renderAccount(); later(); });   // signed in again by itself (a kept sign-in): what is waiting goes
$('marksBtn').addEventListener('click', renderSync);
const syncNow = () => consent(cur.book, () => work('Syncing', async (mine) => {
  renderSync();
  await authorize(mine.book);
  refused = '';
  await send(mine.book);
  toast('Bookmarks sent to the shared folder');
}));
$('marksSync').addEventListener('click', syncNow);
// The Sharing sheet's cloud: sends when there is something to send, and otherwise says how things stand.
$('shareSync').addEventListener('click', () => {
  const b = cur && cur.book, now = syncState(b);
  if (now === 'stale') return syncNow();
  if (now === 'synced' && b.drive.pushed) toast('Synced · last sent ' + new Date(b.drive.pushed).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }));
  else if (now === 'closed') toast(REFUSED + ' Request it in Google Drive, from Sharing');
  else if (now) toast(SYNC_SAYS[now]);
});

// ---------- bork.json: the book's details, and what has been worked out by listening ----------
// Chapter names come from listening to the start of every chapter (chapter-names.js), and the
// anchors, moments where audio time and a place in the text are known to meet, from listening
// now and then while the book plays (figures.js). Both take a copy of the app a while to gather.
function infoOf(b, files) {
  return { app: 'BorkMark', ...Object.fromEntries(META.map((k) => [k, b[k] || ''])), duration: Math.round(b.duration), textName: b.textName || '',
    chapters: b.chapters.map((c) => ({ start: c.start, title: c.title, src: c.src })), named: b.autoNaming, anchors: b.anchors || [],
    sharer: settings.shareWho && settings.shareWho.name ? { name: settings.shareWho.name, email: settings.shareWho.email || '' } : undefined,
    progress: b.drive && b.drive.progress === false ? false : undefined, files };
}
function infoSum(b) {
  let h = 5381;
  for (const c of JSON.stringify([META.map((k) => b[k]), b.chapters.map((x) => [x.title, x.src]), b.autoNaming, (b.anchors || []).length, (settings.shareWho && settings.shareWho.name) || '', ...(b.drive && b.drive.progress === false ? ['no map'] : [])])) h = ((h << 5) + h + c.charCodeAt(0)) | 0;
  return String(h);
}
// Takes into a book what the sharer's copy worked out. Chapters this reader named by hand stay
// as they are. Resolves to whether any name changed.
function applyInfo(b, info) {
  if (!info) return false;
  // The book's details as the sharer has them (title, author…): what this reader typed stays (b.edited wins in resolveMeta).
  if (b.drive && !b.drive.owner && META.some((k) => info[k] && info[k] !== (b.fromText || {})[k])) {
    b.fromText = { ...(b.fromText || {}), ...Object.fromEntries(META.filter((k) => info[k]).map((k) => [k, String(info[k])])) };
    resolveMeta(b);
    b.drive.detailsNew = true;   // refreshShared shows them
  }
  if (b.drive && info.sharer && info.sharer.name) b.drive.sharer = { name: String(info.sharer.name).slice(0, 80), email: String(info.sharer.email || '').slice(0, 120) };
  if (b.drive && !b.drive.owner) { if (info.progress === false) b.drive.progress = false; else delete b.drive.progress; }   // the sharer's choice
  let changed = false;
  const theirs = Array.isArray(info.chapters) && info.chapters.length === b.chapters.length ? info.chapters : [];
  theirs.forEach((t, i) => {
    const c = b.chapters[i];
    if (c.src === 'you' || !t || !t.title || Math.abs(t.start - c.start) > 2 || t.title === c.title) return;
    keepAudioChapters(b);
    c.title = String(t.title); c.src = t.src === 'text' ? 'text' : 'shared';   // 'shared': named by the sharer's own hand
    changed = true;
  });
  // Naming by listening carries on from where the sharer's copy got to, or not at all if it had finished.
  if (theirs.length && b.autoNaming !== 'done') {
    if (info.named === 'done') b.autoNaming = 'done';
    else if (typeof info.named === 'number') b.autoNaming = Math.max(Number(b.autoNaming) || 0, info.named);
  }
  // Places in the text only mean the same in the sharer's own text.
  if (b.drive && b.drive.text && Array.isArray(info.anchors) && info.anchors.length > (b.anchors || []).length) b.anchors = info.anchors.slice(-400);
  return changed;
}
// The sharer's copy writes bork.json again when any of that changes, keeping the list of files it holds.
async function publishInfo(b) {
  const sum = infoSum(b), listing = await drive.folder(b.drive.folder), file = listing.files.find((x) => x.name === MANIFEST);
  let old = {};
  if (file) try { old = JSON.parse(await (await drive.fetchFile(file)).text()); } catch (e) { /* written afresh */ }
  await drive.upload({ id: file && file.id, name: MANIFEST, parent: file ? '' : await placeFor(b, MANIFEST, listing), blob: new Blob([JSON.stringify({ ...infoOf(b, old.files), changed: old.changed }, null, 1)], { type: 'application/json' }) });
  b.drive.infoSum = sum;
  save(true);
  detail('chapter names sent to the shared folder');
}

// ---------- a piece of the book replaced after it was shared ----------
// The sharer replaces (or adds, or removes) the text, the page scan, the extras or the cover in
// About this book (book-files.js and extras.js say so with 'piecechanged'): the sharer's copy notes
// it (drive.pending) and sends it with whatever else is waiting, once signed in: the new file into
// the folder in place of the old, and bork.json naming it, with when each piece last changed
// (`changed`). A reader's copy, whenever bork.json has changed, takes in each piece that has
// changed since it last took that piece (drive.pieces), as if it had been chosen in About this book.
const KINDS = { text: 'book text', pages: 'page scan', extras: 'extras', cover: 'cover' };
document.addEventListener('piecechanged', (e) => {
  const { book: b, kind } = e.detail;
  if (!b.drive || !b.drive.owner || !KINDS[kind]) return;
  b.drive.pending = [...new Set([...(b.drive.pending || []), kind])];
  save(true);
  later();
});
async function sendPieces(b) {
  const listing = await drive.folder(b.drive.folder), manifest = listing.files.find((x) => x.name === MANIFEST);
  let old = {};
  if (manifest) try { old = JSON.parse(await (await drive.fetchFile(manifest)).text()); } catch (e) { /* written afresh */ }
  const files = { ...(old.files || {}) }, changed = { ...(old.changed || {}) };
  const byName = (name) => (name ? listing.files.find((x) => x.name === name) : null);
  const drop = async (name) => { const f = byName(name); if (f) await drive.trash(f.id); };
  // the file kept here under `key` into the folder as `name`, over the one of that name if there is one
  const put = async (key, name, type, done) => {   // done: the busy notice, which shows how far a big one has gone
    const blob = await stored(b.id, key);
    if (!blob) return '';
    const there = byName(name);
    await drive.upload({ id: there && there.id, name, blob, parent: there ? '' : await placeFor(b, name, listing), type }, (p) => { if (blob.size > 4 << 20) done.say(done.label + ' ' + Math.round(p * 100) + '%'); });
    return name;
  };
  for (const kind of [...b.drive.pending]) {
    const label = 'Sending the ' + KINDS[kind], done = busy(label);
    done.label = label;
    try {
      if (kind === 'pages' || kind === 'extras') {
        const has = kind === 'pages' ? b.hasPagePdf : b.hasExtras, own = kind === 'pages' ? b.pageSrcName : b.extrasName;
        const name = !has ? '' : kind === 'pages' ? (own && PDF.test(own) ? own : 'pages.pdf') : 'extras-' + (own && PDF.test(own) ? own : 'extras.pdf');
        if (files[kind] && files[kind] !== name) await drop(files[kind]);   // the old one, under another name
        files[kind] = name ? await put(kind === 'pages' ? 'pagepdf' : 'extraspdf', name, 'application/pdf', done) : '';
      } else if (kind === 'cover') {
        if (b.hasCover) files.cover = await put('cover', 'cover.jpg', 'image/jpeg', done);
        else { await drop(files.cover || 'cover.jpg'); files.cover = ''; }
      } else if (kind === 'text') {
        const images = [];
        if (b.hasText) {
          files.text = await put('text', 'book-text.txt', 'text/plain', done);
          files.textMeta = await put('meta', 'book-text.json', 'application/json', done);
          for (let i = 0, pic; (pic = await stored(b.id, 'img-' + i)); i++) {
            const ext = await pictureExt(pic);
            images.push(await put('img-' + i, 'figure-' + i + ext, PICTURES[ext], done));
          }
        } else { await drop(files.text); await drop(files.textMeta); files.text = ''; files.textMeta = ''; }
        for (const name of files.images || []) if (name && !images.includes(name)) await drop(name);   // pictures of the old text
        files.images = images;
      }
      changed[kind] = Date.now();
      b.drive.pending = b.drive.pending.filter((k) => k !== kind);
      save(true);
      log('sent to the shared folder: the ' + KINDS[kind] + (files[kind] === '' ? ' (removed)' : ''));
    } finally { done(); }
  }
  await drive.upload({ id: manifest && manifest.id, name: MANIFEST, parent: manifest ? '' : await placeFor(b, MANIFEST, listing), blob: new Blob([JSON.stringify({ ...infoOf(b, files), changed }, null, 1)], { type: 'application/json' }) });
  b.drive.infoSum = infoSum(b);
  save(true);
}
// A reader's copy: each piece the sharer has changed since this copy last took it. `f` is the folder as just listed.
async function takePieces(mine, info, f) {
  const b = mine.book, seen = b.drive.pieces || (b.drive.pieces = {}), changed = info.changed || {};
  const due = Object.keys(KINDS).filter((k) => Number(changed[k]) > (Number(seen[k]) || 0));
  if (!due.length) return;
  const parts = sortFolder(f.files, info.files), who = (b.drive.sharer && b.drive.sharer.name) || 'The sharer';
  for (const kind of due) {
    const done = busy('Updating the ' + KINDS[kind]);
    try {
      const fetch = async (part) => new File([await drive.fetchFile(part)], part.name);
      if (kind === 'pages') { if (parts.pages) await usePageScan(mine, await fetch(parts.pages)); else if (b.hasPagePdf) await removePageScan(mine); }
      else if (kind === 'extras') { if (parts.extras) await useExtras(mine, await fetch(parts.extras)); else if (b.hasExtras) await removeExtras(mine); }
      else if (kind === 'cover') { if (parts.cover) await showCover(mine, await drive.fetchFile(parts.cover)); else if (b.hasCover) await removeCover(mine); }
      else if (kind === 'text') {
        if (parts.text && parts.textMeta) {
          const kept = JSON.parse(await (await drive.fetchFile(parts.textMeta)).text()), images = [];
          for (const p of parts.images) images.push(p ? await drive.fetchFile(p) : new Blob([]));
          const doc = { text: await (await drive.fetchFile(parts.text)).text(), toc: kept.toc || [], pages: kept.pages || [], figures: kept.figures || [], images, ...Object.fromEntries(META.map((k) => [k, info[k] || ''])) };
          await useText(mine, doc, info.textName || 'book-text.txt');
          b.drive.text = true;   // the sharer's very text again
        } else if (b.hasText) await removeText(mine);
      }
      seen[kind] = Number(changed[kind]);
      save(true);
      log('taken from the shared folder: the ' + KINDS[kind]);
      if (cur === mine) toast(who + ' updated the ' + KINDS[kind]);
    } catch (err) {
      log('the ' + KINDS[kind] + ' not taken from the shared folder: ' + said(err));   // tried again when bork.json next changes, or the book is next opened
      b.drive.infoSeen = '';
      save(true);
    } finally { done(); }
    if (cur !== mine) return;
  }
}

// ---------- sharing a book of one's own ----------
// Shared books are kept together in one "BorkMark" folder at the top of the reader's Drive. It
// stays private: each book's own folder inside it is what a link opens. The one made before is
// used again, on this device (its ID is remembered) or another (found by its name); if it has
// been deleted, or renamed and this is another device, a new one is made.
const HOME = 'BorkMark', HOME_WAS = 'Bork Mark';   // a folder made under the earlier name is still used
async function homeFolder() {
  if (settings.driveHome && await drive.exists(settings.driveHome)) return settings.driveHome;
  settings.driveHome = await drive.findFolder(HOME) || await drive.findFolder(HOME_WAS) || await drive.makeFolder(HOME);
  save(true);
  return settings.driveHome;
}
// Puts the open book's files and bookmarks into a new folder in the signed-in reader's Drive,
// readable by anyone with the link. `say(text)` reports how far along it is.
async function shareBook(mine, say) {
  const b = mine.book, id = b.id, files = {};
  const folder = await drive.makeFolder(b.title, await homeFolder(), true);
  const made = { drive: { folder, owner: true, dirs: {} } }, empty = { dirs: {} };   // the folder so far: new, with nothing in it
  const put = async (key, name, label, type) => {
    const blob = await stored(id, key);
    if (!blob) return '';
    // Noted as a heavy step, and how far it got: a 300 MB upload is where an iPhone has ended the app.
    crumb('uploading to Google Drive: ' + name + ' (' + mb(blob.size) + ')');
    let told = 0;
    try {
      await drive.upload({ name, blob, parent: await placeFor(made, name, empty), type }, (p) => {
        say(label + (blob.size > 4 << 20 ? ' ' + Math.round(p * 100) + '%' : ''));
        if (p < 1 && p >= told + 0.1) { told = p; detail('uploaded ' + Math.round(p * 100) + '% of ' + name); }
      });
    } finally { crumb(null); }
    return name;
  };
  const audioName = b.audioName || 'audiobook.m4b';
  files.audio = await put('audio', audioName, 'Uploading the audiobook…', /\.mp3$/i.test(audioName) ? 'audio/mpeg' : 'audio/mp4');
  if (b.hasText) {
    files.text = await put('text', 'book-text.txt', 'Uploading the text…', 'text/plain');
    files.textMeta = await put('meta', 'book-text.json', 'Uploading the text…', 'application/json');
    files.images = [];
    for (let i = 0, pic; (pic = await stored(id, 'img-' + i)); i++) {
      const ext = await pictureExt(pic);
      files.images.push(await put('img-' + i, 'figure-' + i + ext, 'Uploading the pictures…', PICTURES[ext]));
    }
  }
  if (b.hasPagePdf) files.pages = await put('pagepdf', b.pageSrcName && PDF.test(b.pageSrcName) ? b.pageSrcName : 'pages.pdf', 'Uploading the page scan…', 'application/pdf');
  if (b.hasExtras) files.extras = await put('extraspdf', 'extras-' + (b.extrasName && PDF.test(b.extrasName) ? b.extrasName : 'extras.pdf'), 'Uploading the extras…', 'application/pdf');
  if (b.hasCover) files.cover = await put('cover', 'cover.jpg', 'Uploading the cover…', 'image/jpeg');
  const infoSent = infoSum(b);
  await drive.upload({ name: MANIFEST, blob: new Blob([JSON.stringify(infoOf(b, files), null, 1)], { type: 'application/json' }), parent: await placeFor(made, MANIFEST, empty) });
  b.drive = { ...made.drive, consentFor: myEmail(), name: b.title, text: !!b.hasText, infoSum: infoSent, layout: 2 };
  save(true);
  say('Publishing your bookmarks…');
  await publishMarks(b);
  log('shared ' + b.title + ' as a Drive folder');
}

// ---------- where everyone is in the book ----------
// A small map in the Sharing sheet: the book as a line, its chapters as numbered marks (as many
// numbers as fit; a finger slid along it names the chapter under it), and each reader as a dot where they
// last were. A reader's place rides in their bookmarks file (`at`, `atWhen`), so it is known only
// for readers who send bookmarks. The sharer can turn the map off for everyone (`drive.progress`,
// carried in bork.json): then no place is sent and none is shown.
const ago = (when) => {
  const m = Math.round((Date.now() - when) / 60000);
  return !when || m < 0 ? '' : m < 2 ? 'just now' : m < 90 ? m + ' min ago' : m < 36 * 60 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' days ago';
};
// (the chapter's own number when its title has one, as the contents show it: “4 · Calculation”, not “4 · 4. Calculation”; else its place in the list)
const chapterSays = (b, i) => {
  const { num, name } = chapterName((b.chapters[i] && b.chapters[i].title) || b.title, b);
  return (num ? num + ' · ' : b.chapters.length > 1 ? (i + 1) + ' · ' : '') + name;
};
function renderProgress(b, gone) {
  const on = !!b.drive && !gone && progressOn(b) && b.duration > 0;
  // Its heading, for everyone who sees the map; the box beside it is the sharer's alone.
  $('shareMapOn').hidden = !b.drive || gone || !(on || b.drive.owner);
  $('shareMapCheck').hidden = !b.drive || !b.drive.owner;
  $('shareMapCheck').checked = progressOn(b);
  $('shareMap').hidden = !on;
  if (!on) return;
  const left = (t) => Math.max(0, Math.min(100, (t / b.duration) * 100)).toFixed(2) + '%', kids = [];
  // The chapters: a mark for each, numbered where the number before it leaves room.
  let numbered = -100;
  b.chapters.forEach((c, i) => {
    const x = (c.start / b.duration) * 100, show = b.chapters.length > 1 && x - numbered >= 6.5;
    if (show) numbered = x;
    const n = el('button', 'ch' + (show ? '' : ' bare'), show ? String(i + 1) : '');
    n.type = 'button'; n.style.left = left(c.start); n.dataset.ch = i; n.title = chapterSays(b, i);
    n.setAttribute('aria-label', 'Chapter ' + (i + 1) + ': ' + c.title);
    if (!show) n.tabIndex = -1;
    kids.push(n);
  });
  // The readers: the others where they last sent from, oneself where one is now.
  const people = [...(cur.shared || []).filter((s) => typeof s.at === 'number').map((s) => ({ who: s.who, at: s.at, when: s.atWhen })), { who: 'You', at: b.position || 0, me: true }];
  for (const p of people) {
    const n = el('button', 'who' + (p.me ? ' me' : ''), p.who.slice(0, 1).toUpperCase()), i = chapterAt(b, p.at).i;
    const where = fmt(p.at) + ' · ' + chapterSays(b, i) + (p.when && ago(p.when) ? ' · ' + ago(p.when) : '');
    n.type = 'button'; n.style.left = left(p.at); n.dataset.who = p.who; n.dataset.where = where; n.setAttribute('aria-label', p.who + ': ' + where);
    n.style.setProperty('--hue', [...p.who].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 360, 7));
    kids.push(n);
  }
  $('shareMapTrack').replaceChildren(...kids);
  $('shareMapTip').hidden = true;
}
// A finger slid along the map (or a pointer over it) names what is under it in a bubble above:
// a reader, when it is on or beside their dot, and otherwise the chapter there. The marks and
// dots take no taps of their own, so the whole line answers as one.
let tipTimer = null;
function mapTip(x) {
  const b = cur && cur.book, track = $('shareMapTrack'), tip = $('shareMapTip'), box = track.getBoundingClientRect();
  if (!b || !box.width) return;
  let dot = null, near = 11;
  for (const n of track.querySelectorAll('.who')) {
    const r = n.getBoundingClientRect(), dx = Math.abs(x - (r.left + r.width / 2));
    if (dx < near || (dx === near && n.classList.contains('me'))) { near = dx; dot = n; }
  }
  const i = dot ? -1 : chapterAt(b, Math.max(0, Math.min(1, (x - box.left) / box.width)) * b.duration).i;
  for (const n of track.querySelectorAll('.ch')) n.classList.toggle('on', Number(n.dataset.ch) === i);
  for (const n of track.querySelectorAll('.who')) n.classList.toggle('on', n === dot);
  tip.replaceChildren(el('b', '', dot ? dot.dataset.who : chapterSays(b, i)), ...(dot ? [el('span', '', dot.dataset.where)] : []));
  tip.hidden = false;
  clearTimeout(tipTimer);
  // Over the finger, kept inside the sheet.
  const wrap = $('shareMap').getBoundingClientRect(), half = tip.offsetWidth / 2;
  tip.style.left = Math.max(half, Math.min(wrap.width - half, x - wrap.left)) + 'px';
}
function mapTipOff(after) {
  clearTimeout(tipTimer);
  tipTimer = setTimeout(() => {
    $('shareMapTip').hidden = true;
    for (const n of $('shareMapTrack').querySelectorAll('.on')) n.classList.remove('on');
  }, after);
}
{
  const track = $('shareMapTrack');
  let down = false;
  track.addEventListener('pointerdown', (e) => { down = true; try { track.setPointerCapture(e.pointerId); } catch (err) { /* gone already */ } mapTip(e.clientX); });
  track.addEventListener('pointermove', (e) => { if (down || e.pointerType === 'mouse') mapTip(e.clientX); });
  track.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') mapTip(e.clientX); });   // Safari says a pointer has arrived before it says it moved
  const up = (e) => { down = false; mapTipOff(e.pointerType === 'mouse' ? 0 : 1800); };
  track.addEventListener('pointerup', up);
  track.addEventListener('pointercancel', up);
  track.addEventListener('pointerleave', (e) => { if (!down) mapTipOff(e.pointerType === 'mouse' ? 0 : 1800); });
}
$('shareMapCheck').addEventListener('change', () => {
  const b = cur && cur.book;
  if (!b || !b.drive || !b.drive.owner) return;
  if ($('shareMapCheck').checked) delete b.drive.progress; else b.drive.progress = false;
  save(true); renderShare();
});

// ---------- the Google account ----------
// The Sharing sheet says who is signed in, with a way out; signed out, it offers to sign in.
// "Signed in" is a sign-in now, or one kept on this device that renews itself (drive.js).
const signedUp = () => drive.signedIn() || drive.staysIn();
function renderAccount() {
  const box = $('shareAccount'), who = settings.shareWho || {}, on = signedUp();
  box.hidden = !drive.canWrite;
  if (box.hidden) return;
  $('accountFace').replaceChildren(on ? avatar(who, who.name || 'G') : avatar(null, 'G'));
  $('accountName').textContent = on ? who.name || 'Signed in to Google' : 'Not signed in to Google';
  $('accountMail').textContent = on ? who.email || '' : 'Review sharing before sending your bookmarks.';
  $('accountMail').classList.toggle('mail', on);
  box.classList.toggle('out', !on);
  $('accountMail').title = on ? who.email || '' : '';
  $('accountBtn').replaceChildren(...(on ? ['Sign out'] : [icon(DRIVE), 'Sign in with Google']));
  $('accountBtn').classList.toggle('primary', !on);
  $('accountBtn').disabled = !!working;
}
$('accountBtn').addEventListener('click', () => {
  if (working) return;
  if (signedUp()) {
    drive.signOut();
    // Whoever signs in next is asked their own name.
    settings.shareWho = undefined; settings.shareName = undefined; save(true);
    log('signed out of Google');
    renderShare(); renderSync();
    return;
  }
  consent(cur.book, () => work('Signing in', async (mine) => {
    await authorize(mine.book);
    if (mine && mine.book.drive && !mine.book.drive.gone) { refused = ''; await send(mine.book); }
  }));
});

// After a shared book has been downloaded, in the sheet it was added from: the offer to sign in,
// so that one's own bookmarks go to the folder too. One card, which says what comes next: sign
// in; then, if the folder refuses this reader, where to ask for access. `done` is called when
// the reader is finished with it (signed in and taken, or not now).
export function joinCard(b, done) {
  const card = el('div', 'joincard'), head = el('b'), text = el('p'), row = el('div', 'row');
  const go = el('button', 'primary', 'Sign in with Google'), skip = el('button', 'plain', 'Not now');
  go.type = skip.type = 'button'; go.prepend(icon(DRIVE));
  card.append(head, text, row);
  const ask = (problem) => {
    head.textContent = 'Share your bookmarks too';
    text.textContent = problem || 'Sign in to sync automatically. Anyone with the link can see your bookmarks, notes, Google name, email, picture and any shared listening progress.';
    text.className = problem ? 'warn' : '';
    go.disabled = skip.disabled = false;
    row.replaceChildren(go, skip);
  };
  skip.addEventListener('click', () => done());
  go.addEventListener('click', () => consent(b, async () => {
    go.disabled = skip.disabled = true; text.className = ''; text.textContent = 'Signing in…';
    try {
      await authorize(b);
      text.textContent = 'Checking the shared folder…';
      await send(b);
    } catch (err) {
      // A folder that refuses this reader says so by failing: that is the card's next state, below.
      if (!b.drive || !b.drive.closed) { log('signing in after a download failed: ' + said(err)); ask(said(err)); return; }
    }
    if (!b.drive || !b.drive.closed) { toast('Signed in: your bookmarks are shared as you make them'); done(); return; }
    // The folder takes nothing from this reader yet: that is the sharer's to change, in Google Drive.
    head.textContent = 'Signed in'; text.textContent = REFUSED;
    const link = el('a', 'filebtn', 'Request edit access'), open = el('button', 'primary', 'Open the book');
    link.prepend(icon(DRIVE));
    link.href = notesUrl(b); link.target = '_blank'; link.rel = 'noopener'; open.type = 'button';
    open.addEventListener('click', () => done());
    row.replaceChildren(link, open);
  }));
  ask();
  if (navigator.onLine) drive.readyGoogle().catch(() => {});   // so that the tap can open Google's window at once
  return card;
}
// Whether to make that offer: sharing is set up, and nobody is signed in on this device.
export const offersSignIn = () => drive.canWrite && !signedUp();

// ---------- the Sharing sheet ----------
// Opened from the button beside About this book in the player: how sharing works, how this book
// stands, and the buttons. The button is there for a shared book, and wherever a book can be shared.
let working = '';   // what is going on, while a share or a publish is
let asking = '', askSize = 0;   // 'go' or 'stop' while the sheet is asking before sharing or stopping (see shareGo's tap)
export function renderShare() {
  const b = cur && cur.book;
  $('shareBtn').hidden = !b || (!b.drive && !drive.canWrite);
  if ($('shareBtn').hidden) return;
  $('shareBtn').classList.toggle('on', !!b.drive);
  setAttr($('shareBtn'), 'aria-label', b.drive ? 'Sharing: this book is shared' : 'Share this book');
  const gone = !!b.drive && !!b.drive.gone;
  $('shareTitle').textContent = b.drive ? 'Shared book' : 'Share this book';
  $('shareGo').hidden = !!b.drive; $('shareLinks').hidden = !b.drive || gone; $('shareLink').hidden = !navigator.share;
  $('shareBeta').hidden = !drive.canWrite;
  $('shareFolder').hidden = !b.drive || gone;
  $('shareStop').hidden = !b.drive; $('shareStop').disabled = !!working;
  $('shareStop').textContent = b.drive && b.drive.owner ? 'Stop sharing' : 'Leave this shared book';
  if (b.drive) $('shareFolder').href = 'https://drive.google.com/drive/folders/' + b.drive.folder;
  $('consentToggle').hidden = !b.drive || gone;
  $('consentToggle').textContent = allowed(b) ? 'Pause sync on this device' : 'Review and enable sync';
  $('consentToggle').disabled = !!working;
  $('shareGo').disabled = !!working;
  if (b.drive ? asking === 'go' : asking === 'stop') asking = '';
  $('shareGo').textContent = asking === 'go' ? 'Upload to Google Drive' : 'Share this book…';
  $('shareStopAsk').hidden = asking !== 'stop';
  if (asking === 'stop') $('shareStop').textContent = b.drive.owner ? 'Yes, stop sharing' : 'Yes, leave';
  $('howFolder').textContent = (b.drive && b.drive.name) || b.title;
  $('howOwnerOnly').hidden = !b.drive || !!b.drive.owner;
  renderReaders(b, gone);
  renderProgress(b, gone);
  renderAccess(b, gone);
  renderAccount();
  renderSync();
  if (b.drive && b.drive.owner && !gone) checkAccess(b);
  if (drive.canWrite && navigator.onLine) drive.readyGoogle().catch(() => {});   // so that a tap can open Google's sign-in at once
  if (working) { $('shareText').textContent = working; return; }
  if (asking === 'go') { $('shareText').textContent = 'Upload “' + b.title + '”' + (askSize ? ' (' + mb(askSize) + ')' : '') + ' to your Google Drive? Anyone with the link will be able to download it, so share only what you may share. Keep the app open and on screen until it is done.'; return; }
  if (!b.drive) { $('shareText').textContent = 'Not shared yet. Sharing uploads it to your Google Drive.'; return; }
  if (gone) { $('shareText').textContent = 'The shared folder can’t be found: it was deleted, is in the bin, or is no longer shared by link. The book and your own bookmarks are safe on this device.'; return; }
  $('shareText').textContent = '';
}
// Who is reading, each with how many bookmarks: oneself first, then the others; a dashed place
// for the others until there are some.
function renderReaders(b, gone) {
  const list = $('shareWho');
  list.hidden = !b.drive || gone;
  if (list.hidden) return;
  const face = (who, n, cls) => {
    const li = document.createElement('li'), f = document.createElement('span'), c = document.createElement('span');
    if (cls) li.className = cls;
    f.className = 'face'; f.textContent = cls === 'nobody' ? '+' : who.slice(0, 1).toUpperCase();
    f.style.setProperty('--hue', [...who].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 360, 7));
    c.className = 'n'; c.textContent = n;
    li.append(f, who, c);
    return li;
  };
  const others = (cur.shared || []).filter((s) => s.marks.length), mine = b.marks.length;
  list.replaceChildren(face('You', mine), ...(others.length ? others.map((s) => face(s.who, s.marks.length)) : [face('Others show here', '', 'nobody')]));
  setAttr(list, 'aria-label', 'Readers: you, ' + mine + (mine === 1 ? ' bookmark' : ' bookmarks') + (others.length ? '; ' + others.map((s) => s.who + ', ' + s.marks.length).join('; ') : '; no one else yet'));
}
$('howBorky').append(newBorky());   // the link preview's Borky, as the app draws him
$('shareBtn').addEventListener('click', () => { asking = ''; renderShare(); openSheet($('shareDlg')); $('shareDlg').scrollTop = 0; });
$('shareClose').addEventListener('click', () => closeSheet($('shareDlg')));
// One step at a time, with the notice and the sheet both saying which.
async function work(label, run) {
  if (working) return;
  const mine = cur, done = busy(label), say = (text) => { working = text; done.say(text.replace(/…/, '')); if (cur === mine) renderShare(); };
  working = label + '…';
  try { await run(mine, say); } catch (err) { log(label.toLowerCase() + ' failed: ' + said(err)); toast(said(err), 'warn'); } finally { working = ''; done(); if (cur === mine) renderShare(); renderSync(); }
}
// Both buttons ask first, in the sheet: one tap puts the question, the next goes ahead (opening
// the sheet again takes the question away). Not with confirm() after the sign-in: on an iPhone the
// page is still hidden behind Google's window then, and the Home Screen app, asked there with the
// audio playing, never ran again (2026-11-30). Nor before it, which would use up the tap.
$('shareGo').addEventListener('click', async () => {
  if (working || !cur) return;
  if (asking !== 'go') {
    const mine = cur, audio = await stored(mine.book.id, 'audio');
    if (cur !== mine) return;
    asking = 'go'; askSize = audio ? audio.size : 0;
    renderShare();
    return;
  }
  asking = '';
  consent(cur.book, () => work('Sharing', async (mine, say) => {
    renderShare();
    await authorize(mine.book);
    await shareBook(mine, say);
    toast('Shared. To let readers add bookmarks too, see the note in Sharing');
  }));
});
// Stop sharing (the sharer) or leave (anyone else). The book and one's own bookmarks stay on the
// device, as an ordinary book; the others' bookmarks go from it. In Drive, the sharer's copy moves
// the book's folder to the bin, and a reader's copy moves that reader's two bookmark files there,
// so the others stop seeing them. A folder that is already gone needs nothing done in Drive.
const ownFiles = (d) => [d.data, d.mine].filter(Boolean);
$('shareStop').addEventListener('click', () => {
  if (working || !cur || !cur.book.drive) return;
  if (asking === 'stop') { asking = ''; leave(); return; }
  const b = cur.book, d = b.drive;
  $('shareStopAsk').textContent = d.gone ? 'Stop sharing “' + b.title + '” on this device? The book and your own bookmarks stay. Other readers’ bookmarks are removed from it.'
    : d.owner ? 'Stop sharing “' + b.title + '”? Its folder moves to the bin in your Google Drive, so the link stops working for everyone. The book and your own bookmarks stay on this device, and on theirs.'
    : 'Leave “' + b.title + '”? The book and your own bookmarks stay on this device. Other readers’ bookmarks are removed from it' + (ownFiles(d).length ? ', and yours are taken out of the shared folder.' : '.');
  asking = 'stop';
  renderShare();
  $('shareStop').scrollIntoView({ block: 'nearest' });
});
const leave = () => work('Leaving', async (mine) => {
  const b = mine.book, d = b.drive, own = ownFiles(d), inDrive = !d.gone && (d.owner || own.length > 0);
  renderShare();
  let left = '';   // what could not be taken out of Drive
  if (inDrive) {
    // First, while the tap still allows Google's window to open. The sharer can't stop without it;
    // a reader leaves anyway, and is told their files are still there.
    try { await drive.signIn(); } catch (err) { if (d.owner) throw err; left = said(err); }
  }
  if (inDrive && !left) {
    try { if (d.owner) await drive.trash(d.folder); else for (const id of own) await drive.trash(id); } catch (err) { if (d.owner) throw err; left = said(err); }
  }
  delete b.drive;
  save(true);
  await store('remove', b.id, 'shared').catch(() => {});
  if (cur === mine) { mine.shared = undefined; mine.sharedAt = 0; renderMarks(); }
  log((d.owner ? 'stopped sharing ' : 'left the shared book ') + b.title + (left ? ' (bookmark files left in the folder: ' + left + ')' : ''));
  toast(left ? 'Left. Your bookmark files are still in the folder (' + d.stem + '.bork…): delete them in Google Drive' : d.owner ? 'No longer shared' : 'You’ve left the shared book', left ? 'warn' : undefined);
});
// A link to a book that is already here, unshared (left earlier, or added from the same files):
// that book is connected to the folder again instead of being downloaded a second time. Resolves
// to the book, or null when none of the books here is this one.
export async function reconnect(look) {
  for (const b of state.books) {
    if (b.drive) continue;
    const audio = look.parts.audio, file = await stored(b.id, 'audio');
    const same = look.info && Number(look.info.duration) ? sameBook(look.info, b) : !!file && b.audioName === audio.name && file.size === audio.size;
    if (!same) continue;
    b.drive = { folder: look.id, name: look.name };
    applyInfo(b, look.info); b.drive.infoSeen = look.seen; b.drive.pieces = { ...((look.info && look.info.changed) || {}) };
    save(true);
    log('connected ' + b.title + ' to its shared folder again');
    if (cur && cur.book === b) { cur.sharedAt = 0; loadShared(cur); renderShare(); }   // open already: opening it won't do this
    return b;
  }
  return null;
}
// Send link opens the system's share sheet (where there is one); Copy link puts it on the clipboard.
// The link's preview is the same for every book (it is read from shared.html by the app it is sent
// in, which is told nothing of the folder), so the book is named in words sent with the link.
const sendText = (b) => '“' + b.title + '”' + (b.author ? ' by ' + b.author : '') + ': listen and take notes with me on BorkMark';
$('shareLink').addEventListener('click', async () => {
  if (!cur || !cur.book.drive) return;
  try { await navigator.share({ title: cur.book.title, text: sendText(cur.book), url: drive.linkTo(cur.book.drive.folder) }); } catch (e) { if (e.name !== 'AbortError') toast('Could not send the link', 'warn'); }
});
$('shareCopy').addEventListener('click', async () => {
  if (!cur || !cur.book.drive) return;
  try { await navigator.clipboard.writeText(drive.linkTo(cur.book.drive.folder)); toast('Link copied'); } catch (e) { toast('Could not copy the link', 'warn'); }
});
