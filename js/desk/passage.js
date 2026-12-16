// Draw one block of book text with its headings, bookmark pins, page numbers and figures.

import { cur } from '../player.js';
import { pageLabel } from '../quotes.js';
import { pageOf } from '../sources/pdf.js';
import { locate } from '../text/book.js';
import { el } from '../ui/dom.js';
import { stored } from '../storage.js';
import { figureName, figureTable, openFigure } from '../viewer.js';

const SENTENCE = /[^.!?…]*(?:[.!?…]+["”’)\]]*(?:\d{1,3}(?=\s))?|$)\s*/g;
// A figure on a boundary belongs to the following block. Include nearby figures on
// both sides when checking for captions repeated in the text.
function figuresIn(a, z) {
  const near = (cur.meta.figures || []).map((f, i) => ({ f, i })).filter(({ f }) => f.at >= a - 600 && f.at < z + 600);
  const figs = near.filter(({ f }) => f.at >= a && (f.at < z || z === cur.text.text.length));
  return { near, figs };
}
export function drawPassage({ a, z, node, urls }, keys, playFrom, pictureReady) {
  const text = cur.text.text;
  const sents = [], frag = document.createDocumentFragment();
  const pages = pageBreaks(a, z);
  // Headings: the text is plain, but the contents say where each entry begins; the lines there that
  // are its name, or a number ("1", "Not Fade Away" for "1. Not Fade Away"), are its heading.
  const fold = (x) => x.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const heads = (cur.meta && cur.meta.toc || []).filter((x) => x.at >= a - 200 && x.at < z).map((x) => ({ at: x.at, name: fold(x.label || ''), label: x.label || '' }));
  const { near, figs } = figuresIn(a, z);
  let nextFig = 0;
  const figsUpTo = (at) => { while (nextFig < figs.length && figs[nextFig].f.at <= at) { frag.append(figureNode(figs[nextFig].f, figs[nextFig].i, urls, pictureReady)); nextFig++; } };
  let heading = null;
  let p = a;
  while (p < z) {
    figsUpTo(p);
    let e = text.indexOf('\n', p);
    if (e < 0 || e > z) e = z;
    const starts = heads.find((h) => Math.abs(h.at - p) < 3);
    heading = starts || heading;
    const line = fold(text.slice(p, e));
    const isHead = !!heading && e - p <= 90 && !!line && (/^(\d{1,3}|[ivxlc]+)$/.test(line) || heading.name.includes(line) || line.includes(heading.name));
    if (!isHead) heading = null;   // the heading is over at the first line that isn't part of it
    const para = el('p', isHead ? 'head' : '');
    // a line that only repeats a picture's caption or a table's cells (the book's text has them as
    // text too): the figure itself is shown, so the line is not (still there, for places in the text)
    if (!isHead && echoes(text.slice(p, e), near, p)) para.classList.add('figecho');
    if (isHead && starts) para.dataset.toc = starts.label;   // where a chapter starts: its extras go beside it (desk/layout.js)
    SENTENCE.lastIndex = 0;
    const chunk = text.slice(p, e);
    for (let m; (m = SENTENCE.exec(chunk)) && m[0];) {
      const s = { a: p + m.index, b: p + m.index + m[0].length, node: el('span', 'sent') };
      let from = 0;
      const here = [...keys].filter(([k]) => k >= s.a && k < s.b).map(([k, colour]) => ({ k, colour }))
        .concat(pages.filter((g) => g.at >= s.a && g.at < s.b).map((g) => ({ k: g.at, page: g.label })))
        .sort((x, y) => x.k - y.k);
      for (const { k, colour, page } of here) {
        let mark;
        if (page) {   // a print page starts here: its number in the gutter, a hairline at the word (no text of its own, so places in the sentence don't move)
          mark = el('span', 'pgbreak');
          mark.dataset.page = page; mark.setAttribute('role', 'img'); mark.setAttribute('aria-label', 'page ' + page);
          if (k === p) mark.classList.add('atstart');   // its rule goes in the gap above the paragraph
        } else {   // spaces (text, so a quote's highlight covers it as it does the words) with the bookmark drawn on them
          mark = el('span', 'textpin', '\u2002\u2009');
          mark.dataset.at = k;
          mark.style.color = colour; mark.setAttribute('role', 'img'); mark.setAttribute('aria-label', 'bookmarked here');
        }
        s.node.append(document.createTextNode(m[0].slice(from, k - s.a)), mark);
        from = k - s.a;
      }
      s.node.append(document.createTextNode(m[0].slice(from)));
      s.node.addEventListener('click', () => playFrom(s.a));
      sents.push(s); para.append(s.node);
    }
    if (para.childNodes.length) frag.append(para);
    p = e + 1;
  }
  figsUpTo(z);
  node.append(frag);
  return sents;
}
// The editor has its own word spans and may reach beyond the mounted blocks.
// Move loaded pictures across, including on pin drops, and fetch only missing ones.
export function insertEditorFigures(passage, box, urls, pictureReady) {
  const words = passage.words;
  if (!words.length || !cur.meta.figures.length) return;
  const text = cur.text.text;
  let a = words[0].a, z = words.at(-1).b;
  while (a && /\s/.test(text[a - 1])) a--;
  while (z < text.length && /\s/.test(text[z])) z++;
  const { figs } = figuresIn(a, z);
  const loaded = new Map([...box.querySelectorAll('.textfig')].map((fig) => [Number(fig.dataset.figure), fig]));
  const paras = [...passage.querySelectorAll(':scope > p')];
  let j = 0;
  for (const { f, i } of figs) {
    while (j < paras.length && Number(paras[j].querySelector('.w').dataset.a) < f.at) j++;
    const fig = loaded.get(i) || figureNode(f, i, urls, pictureReady);
    const p = paras[j];
    if (p) p.before(fig); else passage.append(fig);
    // The printed caption is itself quotable. Keep its selectable words, once.
    const caption = fig.querySelector('figcaption');
    if (caption) {
      const name = figureName(f, i);
      if (p && squash(p.textContent) === squash(name)) { caption.replaceChildren(p); j++; }
      else caption.textContent = name;
    }
  }
}
// Where the print edition's pages start in the passage: from the EPUB's own list of pages, or
// else found from the page scan (each page's first words looked for in the book's text, once a
// book; the scan's words are machine-read, so a page that can't be placed has no mark).
const scans = new WeakMap();
function pageBreaks(a, z) {
  const listed = (cur.meta && cur.meta.pages) || [];
  // (a page list's labels can be words: "page 60." is shown as 60)
  const bare = (l) => String(l).replace(/^\s*(?:page|p\.)\s*/i, '').replace(/[.\s]+$/, '');
  if (listed.length) return listed.filter((g) => g.at >= a && g.at < z && g.label).map((g) => ({ at: g.at, label: bare(g.label) }));
  const src = cur.pageSrc;
  if (!src || !src.index) return [];
  if (!scans.has(cur.text)) scans.set(cur.text, new WeakMap());
  const pages = scans.get(cur.text);
  if (!pages.has(src.index)) pages.set(src.index, new Map());
  const pageAt = pages.get(src.index);
  const t = cur.text.text, first = pageOf(src.index, t.slice(Math.max(0, a - 500), a), t.slice(a, a + 400));
  const last = pageOf(src.index, t.slice(Math.max(0, z - 500), z), t.slice(z, z + 400));
  if (first == null || last == null) return [];
  const out = [], scan = src.index.book, wordAt = (c) => { let lo = 0, hi = scan.starts.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (scan.starts[mid] < c) lo = mid + 1; else hi = mid; } return lo; };
  for (let p = first; p <= Math.min(last + 1, src.count - 1); p++) {
    if (!pageAt.has(p)) {
      const w = wordAt(src.index.starts[p]), words = scan.words.slice(Math.max(0, w - 30), w + 30);
      const loc = words.length >= 12 ? locate(cur.text, words, Math.min(30, w)) : null;
      pageAt.set(p, loc && loc.found ? cur.text.starts[Math.min(loc.split, cur.text.starts.length - 1)] : null);
    }
    const at = pageAt.get(p), label = pageLabel(cur.book, src, p);
    if (at != null && at >= a && at < z && label) out.push({ at, label });
  }
  return out;
}
const squash = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
function echoes(line, figs, p) {
  const s = squash(line);
  if (s.length < 4) return false;
  const near = figs.filter(({ f }) => Math.abs(f.at - p) < 600).map(({ f, i }) => (f.cap || '') + figureName(f, i) + (f.rows ? f.rows.flat().join('') : '')).join('');   // the name shown under it too, when it came from the text
  return !!near && squash(near).includes(s);
}
// A picture (read from the device as the passage is drawn) or a table, its name under it; a click
// opens it large (the viewer, a lightbox on a wide screen). A picture arriving moves the text under
// it, so the quotes beside the text are placed again.
function figureNode(f, i, urls, pictureReady) {
  const fig = el('figure', 'textfig' + (f.kind === 'table' ? ' table' : ''));
  fig.dataset.figure = i;
  fig.contentEditable = 'false';
  const open = el('button', 'figopen');
  open.type = 'button'; open.setAttribute('aria-label', 'Open ' + figureName(f, i));
  open.addEventListener('click', () => openFigure(i));
  if (f.kind === 'table') open.append(figureTable(f));
  else {
    const book = cur.book.id;
    stored(book, 'img-' + f.img).then((file) => {
      if (!file || !cur || cur.book.id !== book || !fig.isConnected) return;
      const img = el('img'), url = URL.createObjectURL(file);
      urls.push(url);
      img.alt = f.cap || ''; img.decoding = 'async';
      // Wait for dimensions before inserting, so the reader can hold the line below it.
      img.addEventListener('load', () => {
        if (fig.isConnected) pictureReady(open, img);
      }, { once: true });
      img.src = url;
    });
  }
  fig.append(open);
  if (f.cap || f.kind !== 'table') fig.append(el('figcaption', '', figureName(f, i)));
  return fig;
}
