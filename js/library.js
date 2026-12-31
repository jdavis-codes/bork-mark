// The library screen: one row per book.

import { closeBook, cur, prepareBook } from './player.js';
import { save, settings, state } from './state.js';
import { store, stored } from './storage.js';
import { trashBook } from './trash.js';
import { $, el, fmt, setAttr, setFill, setText, toast } from './ui/dom.js';
import { closeMenu, menuOpen, showMenu } from './ui/menu.js';
import { detail } from './log.js';
import { CHANNEL, VERSION } from './version.js';
import { openPlayer } from './screens.js';
import { renderWall } from './wall.js';

// Each book's row is built once and then only updated, so its cover is not
// read and decoded again every time the library shows, which happens at the
// start of every swipe down from the player.
// One address (object URL) per book's cover, shared by the library, the
// player and the mini player. An image already on screen is then never loaded
// again under a new address, which on Safari made the cover blink as a book
// opened. The library owns them: they are let go when the book is removed.
//
// The address is of a display-size copy (COVER_MAX across, made once and kept
// with the book). Covers in audiobook files run to 3000 px, and Safari, which
// decodes a big image the first time it is drawn at a size, showed the player's
// cover blank for a moment after the screen slid in while it did.
const COVER_MAX = 1024;
const covers = new Map();   // book id -> { key, url }: url a promise of the address, or of null
export function coverUrl(b) {
  // A book with no cover of its own gets a card with its title and author (titleCard), drawn
  // again when either changes.
  const key = b.hasCover ? 'file' : 'card|' + b.title + '|' + b.author + '|' + hueOf(b);
  let c = covers.get(b.id);
  if (!c || c.key !== key) {
    if (c) forgetCover(b.id);
    c = { key, url: (b.hasCover ? displayCover(b) : titleCard(b)).then((f) => (f ? URL.createObjectURL(f) : null)) };
    covers.set(b.id, c);
  }
  return c.url;
}
async function displayCover(b) {
  const kept = await stored(b.id, 'cover-display');
  if (kept) return kept;
  const f = await stored(b.id, 'cover');
  if (!f) return null;
  try {
    const bmp = await createImageBitmap(f);
    const k = Math.min(1, COVER_MAX / Math.max(bmp.width, bmp.height));
    if (k === 1) { bmp.close(); return f; }   // small enough already
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close();
    const small = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
    if (!small) return f;
    store('write', b.id, 'cover-display', small).catch(() => {});
    detail('cover made display size: ' + Math.round(f.size / 1024) + ' KB → ' + Math.round(small.size / 1024) + ' KB, ' + c.width + '×' + c.height);
    return small;
  } catch (e) {
    return f;   // can't be read as an image here: show it as it is
  }
}
function forgetCover(id) {
  const c = covers.get(id);
  covers.delete(id);
  // Let go of the picture once whatever shows it (the shelf, the Quotes cards, the player) has been
  // redrawn with the new one: let go at once, WebKit complains when an image still showing it reloads.
  if (c) c.url.then((u) => { if (u) setTimeout(() => URL.revokeObjectURL(u), 10000); });
}

// The card for a book with no cover, as Kindle does for a document: the book's own colour (see
// hueOf), the title large in a book face, the author under a short rule, and Borky small in a
// corner. Square, like an audiobook's cover. The words are fitted: the title shrinks until it
// takes at most five lines.
let borkyArt = null;
function borkyImage() {
  if (!borkyArt) {
    borkyArt = fetch('icons/borky.svg').then((r) => r.text()).then((svg) => new Promise((done) => {
      const img = new Image();
      img.onload = () => done(img); img.onerror = () => done(null);
      // His ink is set for the page's light or dark look; on the card it is always dark.
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg.replace(/<style>[\s\S]*?<\/style>/, '<style>svg { color: #1c1b19; }</style>'));
    })).catch(() => null);
  }
  return borkyArt;
}
function lines(g, text, width) {
  const out = [];
  let line = '';
  for (const word of String(text).split(/\s+/).filter(Boolean)) {
    const next = line ? line + ' ' + word : word;
    if (line && g.measureText(next).width > width) { out.push(line); line = word; } else line = next;
  }
  if (line) out.push(line);
  return out;
}
async function titleCard(b) {
  const S = 640, PAD = 60, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d'), h = hueOf(b);
  g.fillStyle = 'hsl(' + h + ', 38%, 84%)'; g.fillRect(0, 0, S, S);
  g.fillStyle = 'hsl(' + h + ', 32%, 74%)'; g.fillRect(0, S - 132, S, 132);   // a band along the foot, for Borky
  const ink = 'hsl(' + h + ', 45%, 14%)', serif = 'Georgia, "Iowan Old Style", "Times New Roman", serif';
  let size = 76, title;
  for (;;) {
    g.font = 'bold ' + size + 'px ' + serif;
    title = lines(g, b.title || 'Untitled', S - 2 * PAD);
    if (title.length <= 5 || size <= 34) break;
    size -= 6;
  }
  title = title.slice(0, 6);
  g.fillStyle = ink; g.textBaseline = 'alphabetic';
  let y = PAD + size;
  for (const l of title) { g.fillText(l, PAD, y); y += size * 1.08; }
  if (b.author) {
    y += 14;
    g.fillRect(PAD, y - size * 0.5, 64, 5);
    g.font = '600 40px -apple-system, "Segoe UI", Helvetica, Arial, sans-serif';
    g.globalAlpha = 0.78;
    lines(g, b.author, S - 2 * PAD).slice(0, 2).forEach((l, i) => g.fillText(l, PAD, y + 34 + i * 48));
    g.globalAlpha = 1;
  }
  const dog = await borkyImage();
  if (dog) { g.globalAlpha = 0.55; g.drawImage(dog, S - PAD - 104, S - 118, 104, 104); g.globalAlpha = 1; }
  return new Promise((done) => c.toBlob(done, 'image/png'));
}

// A book without a cover shows a title card on its own colour (titleCard), so several such
// books can be told apart. hueOf gives that colour's hue; freeHue picks a new book's,
// as far as it can from the hues the other books already have.
export function hueOf(b) {
  if (b.hue != null) return b.hue;
  let h = 0;
  for (const c of b.id) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}
export function freeHue(books) {
  const taken = books.map(hueOf);
  let best = Math.floor(Math.random() * 360), far = -1;
  for (let h = 0; h < 360; h += 5) {
    const near = taken.reduce((m, t) => Math.min(m, Math.abs(((h - t + 540) % 360) - 180)), 180);
    if (near > far) { far = near; best = h; }
  }
  return taken.length ? best : Math.floor(Math.random() * 72) * 5;
}

// Stores a book's cover, new or in place of the old one, and shows it in its library row. Resolves to its address.
export async function setCover(b, blob) {
  await store('write', b.id, 'cover', blob);
  await store('remove', b.id, 'cover-display');   // the old cover's smaller copy
  b.hasCover = true;
  save(true);
  forgetCover(b.id);
  const u = await coverUrl(b);
  const r = libRows.get(b.id);
  if (u && r) r.img.src = u;
  return u;
}

// Takes a book's cover away: its title card stands in again. Resolves to the card's address.
export async function clearCover(b) {
  await store('remove', b.id, 'cover');
  await store('remove', b.id, 'cover-display');
  b.hasCover = false;
  save(true);
  forgetCover(b.id);
  const u = await coverUrl(b);   // the title card from now on
  const r = libRows.get(b.id);
  if (r) { if (u) r.img.src = u; else r.img.removeAttribute('src'); }
  return u;
}

const libRows = new Map();   // book id -> { li, img, name, meta, fill }
function libRow(b) {
  const r = { li: el('li'), img: el('img', 'thumb'), name: el('div', 'name'), meta: el('div', 'muted'), by: el('span'), more: el('span', 'more'), fill: el('div') };
  r.meta.append(r.by, r.more);
  const btn = el('button', 'book'), info = el('div'), bar = el('div', 'bar');
  r.img.alt = '';
  r.img.style.setProperty('--hue', hueOf(b));
  bar.append(r.fill); info.append(r.name, r.meta, bar);
  btn.append(r.img, info); r.li.append(btn);
  // The tapped cover grows into the player's cover. If this book is the
  // one in the mini player, that cover is the one that grows instead.
  btn.addEventListener('click', async () => {
    if (held) { held = false; return; }   // a hold, not a tap
    const show = await prepareBook(b.id);   // ready first, then the screen changes at once
    if (show) openPlayer(show, cur && cur.book === b && !$('mini').hidden ? $('miniCover') : r.img);
  });
  coverUrl(b).then((u) => { if (u && libRows.get(b.id) === r) r.img.src = u; });
  armHold(r, b, btn);
  return r;
}
export async function renderLibrary() {
  const ul = $('books');
  $('emptyLib').hidden = state.books.length > 0;
  for (const [id, r] of libRows) {
    if (state.books.some((b) => b.id === id)) continue;
    r.li.remove(); forgetCover(id); libRows.delete(id);
  }
  state.books.forEach((b, k) => {
    let r = libRows.get(b.id);
    if (!r) libRows.set(b.id, (r = libRow(b)));
    const n = b.marks.length;
    setText(r.name, b.title);
    setAttr(r.li.firstChild, 'title', b.title + (b.author ? ', ' + b.author : ''));   // on hover, where the shelf shows only covers
    // The author, then the rest (which the shelf on a wide screen leaves out).
    setText(r.by, b.author || '');
    setText(r.more, [b.author ? '' : null, fmt(b.duration), n ? n + (n === 1 ? ' bookmark' : ' bookmarks') : ''].filter((x) => x != null).join(' · '));
    setFill(r.fill, (b.position || 0) / (b.duration || 1));
    if (!b.hasCover) coverUrl(b).then((u) => { if (u && libRows.get(b.id) === r && r.img.getAttribute('src') !== u) r.img.src = u; });   // the card again after a new title
    if (ul.children[k] !== r.li) ul.insertBefore(r.li, ul.children[k] || null);
  });
  renderWall();
  if (navigator.storage && navigator.storage.estimate) {
    const { usage, quota } = await navigator.storage.estimate();
    if (usage != null && quota) {
      // "312 MB / 38 GB", and a pie that always shows at least a sliver once anything is stored.
      const size = (bytes) => (bytes < 1e9 ? Math.round(bytes / 1048576) + ' MB' : (bytes / 1073741824).toFixed(bytes < 1e10 ? 1 : 0) + ' GB');
      $('storageText').textContent = size(usage) + ' / ' + size(quota);
      $('storagePie').style.setProperty('--used', (usage ? Math.max(4, 100 * usage / quota) : 0).toFixed(1) + '%');
      // Beside it, that this is a beta, and which version.
      $('storageVer').textContent = 'beta · ' + (CHANNEL === 'local' ? 'local' : 'v' + VERSION);
      $('storageVer').hidden = !!settings.hideVersion;
      $('storage').setAttribute('aria-label', size(usage) + ' of ' + size(quota) + ' of storage used. Beta, version ' + VERSION);
      $('storage').hidden = false;
    }
  }
}

// Deletes a book: it goes to Recently deleted, with its files, for ten days (trash.js).
export async function removeBook(b) {
  if (cur && cur.book === b) closeBook();
  const i = state.books.indexOf(b);
  if (i >= 0) state.books.splice(i, 1);
  trashBook(b);
  renderLibrary();
  toast('Moved to Recently deleted');
  return true;
}

// ---------- Holding a book, as on the iOS Home Screen ----------
// Hold a book: it lifts and a menu opens. Let go and the menu stays; drag
// instead and the menu goes, and the book moves through the list, the others
// sliding out of its way, until it is dropped in its new place.
const HOLD = 450, SLOP = 8, EDGE = 70;
let held = false;   // the click that ends a hold must not open the book
let drag = null;
// Once a book is lifted the page must not scroll under the finger.
document.addEventListener('touchmove', (e) => { if (drag) e.preventDefault(); }, { passive: false });

function armHold(r, b, btn) {
  let timer = 0, sx = 0, sy = 0;
  const stop = () => { clearTimeout(timer); timer = 0; };
  btn.addEventListener('pointerdown', (e) => {
    if (e.button || drag) return;
    sx = e.clientX; sy = e.clientY;
    const id = e.pointerId;
    timer = setTimeout(() => { timer = 0; lift(r, b, sy, id); }, HOLD);
  });
  btn.addEventListener('pointermove', (e) => { if (timer && Math.hypot(e.clientX - sx, e.clientY - sy) > SLOP) stop(); });
  btn.addEventListener('pointerup', stop);
  btn.addEventListener('pointercancel', stop);
  // A right click (or a long press where the system offers one) opens the menu too.
  btn.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (!drag && !menuOpen()) { stop(); lift(r, b, e.clientY, null); drop(); }
  });
}

function lift(r, b, y, pointerId) {
  const rows = [...$('books').children];
  const from = rows.indexOf(r.li);
  if (from < 0) return;
  held = true;
  const top = (li) => li.getBoundingClientRect().top + scrollY;
  drag = {
    r, b, from, to: from, pointerId, rows, moved: false,
    tops: rows.map(top), height: r.li.getBoundingClientRect().height,
    gap: rows.length > 1 ? top(rows[1]) - top(rows[0]) - rows[0].getBoundingClientRect().height : 0,
    y0: y + scrollY, y: y + scrollY, clientY: y, raf: 0,
  };
  r.li.classList.add('lifted');
  document.documentElement.classList.add('arranging');
  openMenu(r, b);
  if (pointerId != null) {
    addEventListener('pointermove', onDrag);
    addEventListener('pointerup', drop);
    addEventListener('pointercancel', drop);
  }
}

function onDrag(e) {
  if (!drag || e.pointerId !== drag.pointerId) return;
  drag.clientY = e.clientY;
  drag.y = e.clientY + scrollY;
  if (!drag.moved && Math.abs(drag.y - drag.y0) > SLOP) {
    drag.moved = true;
    closeMenu(true);
    drag.raf = requestAnimationFrame(edgeScroll);
  }
  if (drag.moved) place();
}
// Near the top or bottom of the screen the list scrolls on by itself.
function edgeScroll() {
  if (!drag || !drag.moved) return;
  const c = drag.clientY, speed = c < EDGE ? -(EDGE - c) / 5 : c > innerHeight - EDGE ? (c - innerHeight + EDGE) / 5 : 0;
  if (speed) { scrollBy(0, speed); drag.y = drag.clientY + scrollY; place(); }
  drag.raf = requestAnimationFrame(edgeScroll);
}
// The lifted book follows the finger; the books it passes step aside.
function place() {
  const { rows, from, tops, height, gap } = drag, dy = drag.y - drag.y0;
  rows[from].style.transform = 'translateY(' + dy + 'px)';
  const middle = tops[from] + dy + height / 2;
  let to = 0;
  rows.forEach((li, i) => { if (i !== from && tops[i] + li.offsetHeight / 2 < middle) to++; });
  drag.to = to;
  const step = height + gap;
  rows.forEach((li, i) => {
    if (i === from) return;
    const shift = from < to && i > from && i <= to ? -step : to < from && i >= to && i < from ? step : 0;
    li.style.transform = shift ? 'translateY(' + shift + 'px)' : '';
  });
}

function drop() {
  removeEventListener('pointermove', onDrag);
  removeEventListener('pointerup', drop);
  removeEventListener('pointercancel', drop);
  if (!drag) return;
  const { r, b, rows, from, to, moved } = drag;
  cancelAnimationFrame(drag.raf);
  if (!moved) {
    // Let go without moving: the menu stays open, the book stays lifted.
    setTimeout(() => { if (menuCtl) menuCtl.live(); }, 0);
    drag = null;
    return;
  }
  drag = null;
  document.documentElement.classList.remove('arranging');
  const before = r.li.getBoundingClientRect().top;
  for (const li of rows) { li.style.transition = 'none'; li.style.transform = ''; }
  if (to !== from) {
    state.books.splice(state.books.indexOf(b), 1);
    state.books.splice(to, 0, b);
    save(true);
    renderLibrary();
  }
  // From where it was let go to its place in the list.
  const after = r.li.getBoundingClientRect().top;
  r.li.style.transform = 'translateY(' + (before - after) + 'px)';
  r.li.getBoundingClientRect();
  r.li.style.transition = ''; r.li.style.transform = '';
  for (const li of rows) if (li !== r.li) li.style.transition = '';
  setTimeout(() => { r.li.classList.remove('lifted'); held = false; }, 220);
}

// The menu under (or, near the bottom, over) the held book.
let menuCtl = null;
function openMenu(r, b) {
  menuCtl = showMenu(r.li.getBoundingClientRect(), [
    { label: 'Remove', icon: TRASH, danger: true, run: () => removeBook(b) },
  ], { live: false, onClose: endHold });
}
export const TRASH = 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3';
function endHold() {
  document.documentElement.classList.remove('arranging');
  for (const r of libRows.values()) r.li.classList.remove('lifted');
  held = false;
}

// A tap on the BorkMark name puts the version away (or brings it back), and that is remembered.
{
  const name = document.querySelector('.libhead h1 > span');
  name.addEventListener('click', () => {
    settings.hideVersion = !settings.hideVersion;
    $('storageVer').hidden = settings.hideVersion;
    save();
  });
}
