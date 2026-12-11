// Showing a picture, table or scanned page.

import { figureWhere, jumpToFigure } from './figures.js';
import { cur } from './player.js';
import { pageLabel } from './quotes.js';
import { pageOf, renderPdfPage } from './sources/pdf.js';
import { stored } from './storage.js';
import { pageNumber } from './text/book.js';
import { $, el, toast } from './ui/dom.js';
import { closeSheet } from './ui/sheets.js';

let viewUrl = null;
// `tools` are extra buttons for the row under the title.
export function showViewer(title, node, figure, tools = []) {
  if (viewUrl) { URL.revokeObjectURL(viewUrl); viewUrl = null; }
  $('viewTitle').textContent = title;
  $('viewBody').replaceChildren(node);
  // For a figure from the book text: jump the audio to it, or see it on the scanned page.
  const bar = $('viewTools');
  bar.textContent = '';
  bar.classList.remove('pager');
  bar.append(...tools);
  if (figure != null) {
    const w = figureWhere(figure), go = el('button', 'small', '▶ ' + w.at + ' (' + w.from + ')');   // where it is, and how far from here
    go.setAttribute('aria-label', 'Go to this in the audio, at ' + w.at + ' (' + w.from + ')'); go.title = 'Go to this in the audio';
    go.addEventListener('click', () => jumpToFigure(figure));
    bar.append(go);
    if (cur.pageSrc && cur.book.hasPagePdf) {
      const scan = el('button', 'small', 'Scanned page');
      scan.addEventListener('click', () => {
        const f = cur.meta.figures[figure], t = cur.text.text;
        const i = pageOf(cur.pageSrc.index, t.slice(Math.max(0, f.at - 500), f.at), t.slice(f.at, f.at + 400));
        if (i == null) toast('Not found in the page scan', 'warn'); else showPdfPage(i);
      });
      bar.append(scan);
    }
  }
  $('viewStatus').textContent = '';
  if (!$('viewDlg').open) $('viewDlg').showModal();
  $('viewDlg').scrollTop = 0;
}
// A table from the book, as a table (here, and in the text beside the player, follow.js).
export function figureTable(f) {
  const table = el('table', 'figtable');
  f.rows.forEach((cells, r) => {
    const tr = el('tr');
    for (const c of cells) {
      const cell = el(r === 0 ? 'th' : 'td', '', c);
      if (cells.length === 1) cell.colSpan = 12;   // a note that runs across the table
      tr.append(cell);
    }
    table.append(tr);
  });
  const wrap = el('div', 'figscroll'); wrap.append(table);
  return wrap;
}
// A figure's name: its caption, or, where the book's caption only says what it is ("Images"), the
// caption line printed under it in the text (photo credits passed over), or else Picture 3.
const GENERIC = /^(images?|pictures?|photos?|photographs?|figures?|illustrations?|graphics?|plates?)\.?$/i;
const CREDIT = /^(photo(graph)?s?|image|picture|credit|source|courtesy|copyright|©)\b/i;
function captionNear(f) {
  if (!cur || !cur.text) return '';
  if (f.near === undefined) {
    const lines = cur.text.text.slice(f.at, f.at + 320).split('\n').map((l) => l.trim()).filter(Boolean);
    f.near = lines.find((l) => l.length >= 3 && l.length <= 140 && !CREDIT.test(l)) || '';   // kept on the figure for the sitting
  }
  return f.near;
}
export const figureName = (f, i) => (f.cap && !GENERIC.test(f.cap.trim()) ? f.cap : captionNear(f)) || (f.kind === 'table' ? 'Table' : 'Picture') + ' ' + (i + 1);
// The printed page a figure is on: from the EPUB's own list of pages, or found in the page scan (not
// when the scan was found not to match the text). Empty when it can't be said.
const pagesOf = new Map();
let pagesMeta = null, pagesScan = null;   // what they were worked out from: a new text or scan, worked out again
export function figurePage(i) {
  if (!cur || !cur.text) return '';
  if (pagesMeta !== cur.meta || pagesScan !== cur.pageSrc) { pagesOf.clear(); pagesMeta = cur.meta; pagesScan = cur.pageSrc; }
  if (pagesOf.has(i)) return pagesOf.get(i);
  const f = cur.meta.figures[i], listed = cur.meta.pages || [];
  let out = '';
  if (listed.length) {
    let last = null;
    for (const g of listed) { if (g.at <= f.at) last = g; else break; }
    out = last ? pageNumber(last.label) : '';
  } else if (cur.pageSrc && !(cur.book.scanMatch && cur.book.scanMatch.found < 4)) {
    const t = cur.text.text, p = pageOf(cur.pageSrc.index, t.slice(Math.max(0, f.at - 500), f.at), t.slice(f.at, f.at + 400));
    out = p == null ? '' : pageLabel(cur.book, cur.pageSrc, p);
  }
  pagesOf.set(i, out);
  return out;
}
export async function openFigure(i) {
  if (!cur) return;
  const f = cur.meta.figures[i];
  if (!f) return;
  if (f.kind === 'table') {
    showViewer(f.plain ? 'Table' : figureName(f, i), figureTable(f), i);
    return;
  }
  const file = await stored(cur.book.id, 'img-' + f.img);
  if (!file) { toast('Picture not on this device', 'warn'); return; }
  const img = el('img', 'figimg');
  img.alt = f.cap || '';
  showViewer(figureName(f, i), img, i);
  viewUrl = URL.createObjectURL(file);
  img.src = viewUrl;
}
// Shows one page of the scan (counting from 0), with the pages either side a button away: a figure in
// parts (a, b, c) can stand on the page before its caption, which is the one found for it.
let pdfShowing = null;
export async function showPdfPage(index) {
  const mine = cur, file = await stored(mine.book.id, 'pagepdf');
  if (!file) { toast('Page scan not on this device', 'warn'); return; }
  const total = (mine.pageSrc && mine.pageSrc.index.starts.length) || index + 1;
  index = Math.max(0, Math.min(total - 1, index));
  pdfShowing = index;
  const label = pageLabel(mine.book, mine.pageSrc, index);
  const prev = el('button', 'small', '‹ Previous'), next = el('button', 'small', 'Next ›'), where = el('span', 'muted', label ? 'Page ' + label : 'Page ' + (index + 1) + ' of ' + total);
  prev.disabled = index === 0; next.disabled = index === total - 1;
  prev.addEventListener('click', () => showPdfPage(index - 1));
  next.addEventListener('click', () => showPdfPage(index + 1));
  showViewer((label ? 'Page ' + label : 'Scanned page') + ' · ' + mine.book.pageSrcName, el('p', 'muted', 'Drawing the page…'), null, [prev, where, next]);
  $('viewTools').classList.add('pager');
  try {
    const canvas = await renderPdfPage(file, index + 1);
    canvas.className = 'figimg';
    if (cur === mine && pdfShowing === index && $('viewDlg').open) $('viewBody').replaceChildren(canvas);
  } catch (err) {
    if (pdfShowing === index && $('viewDlg').open) $('viewBody').replaceChildren(el('p', 'warn', 'Could not draw that page: ' + ((err && err.message) || err)));
  }
}
$('viewClose').addEventListener('click', () => closeSheet($('viewDlg')));
