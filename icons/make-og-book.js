// Draws the link previews in use (Open Graph images, 1200 × 630): og-book.png for the app and
// og-book-shared.png for a link to a shared book (shared.html); and the repository's banner
// (docs/img/banner.png, 1280 × 360, the README's top) and its social preview (docs/img/social.png,
// 1280 × 640, uploaded by hand in the repository's settings, as GitHub has no way to set it otherwise). The older pictures, og.png and og-shared.png,
// are drawn by make-og.js and kept. Run after changing the wording or Borky:
//   node icons/make-og-book.js
// Borky (js/borky.js, borky.css, stopped BARK_AT ms into his bark) on the left, barking at the open
// book from his sketch-in, seen close: the left page's bottom corner, the spine, and the bookmark.
// The page leans down to the spine at half the angle of the drawing's, and the words lie on it,
// slanted with it; the subtext is a footnote to the heading. Borky is sized and placed so that the
// cover is as far from him as from the picture's bottom edge, and he as far from the left edge (E).
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const BARK_AT = 650;
const INK = '#1c1b19', PINK = '#ff96dd', HIGHLIGHT = '#ffc8ec';
const COVER = '#e6dfcc';   // the cover: a light cream, a little darker than the background
// A <mark> in a line is highlighted
// file: relative to icons/; w × h: the picture's size (1200 × 630 when not given); balance: even out the
// subtext's lines; h1, p: font sizes in px, lift: the words' height above the page's foot, and folio: the page number's, for a
// picture too short for the usual ones
const CARDS = [
  { file: 'og-book.png', title: 'Bork Mark', line: 'A browser-based audiobook player that transcribes <mark>bookmarks into quotes</mark>, on the go.' },
  { file: 'og-book-shared.png', title: 'Listen and take notes together on BorkMark', line: 'Someone shared an audiobook with you. Read each other’s <mark>bookmarks and notes</mark>, saved in Google Drive.' },
  { file: '../docs/img/social.png', w: 1280, h: 640, balance: true, title: 'Bork Mark', line: 'A browser-based audiobook player that transcribes <mark>bookmarks into quotes</mark>, on the go.' },
  { file: '../docs/img/banner.png', w: 1280, h: 360, balance: true, h1: 66, p: 25, lift: 60, folio: 36, title: 'Bork Mark', line: 'A browser-based audiobook player that transcribes <mark>bookmarks into quotes</mark>, on the go.' },
];

const SLOPE = 0.5 * (283.932 - 281.53247) / (243.048 - 226.49595);   // half the lean of the page's bottom edge in js/borky.js
const DEG = Math.atan(SLOPE) * 180 / Math.PI;
const LW = 16;                  // the lines' width
const GAP = 22;                 // between the page's left edge and the cover's
const SH = 14;                  // drop shadows, as in Borky's drawing: the shape in grey, this far down and right
const E = 48;                   // the cover from the bottom edge and from Borky; Borky from the left edge
const shadow = (d, k = 1, o = 0.3) => `<path transform="translate(${SH * k} ${SH * k})" d="${d}" style="fill:#2d2d2d;opacity:${o}"/>`;

const page = (c) => {
const W = c.w || 1200, H = c.h || 630;
const CX = Math.round(520 * W / 1200);   // the left page's left edge
const G = W - 90;                        // the spine
const FLOOR = H - E - LW / 2;   // the cover's bottom (its line's centre); the pages rest on it at the spine
const CY = FLOOR - (G - CX) * SLOPE;                     // the left page's bottom-left corner
const yAt = (x) => CY + (x - CX) * SLOPE;                // the left page's bottom edge
const COVER_LEFT = CX - GAP - LW - LW / 2;               // the cover's outer left edge
const RIB = { x: G - 96, w: 58, end: H - 22 - SH };      // the bookmark, ending where its shadow still shows
const TX = CX + 56, NUM = CX + 52;                       // the words' left edge, the page number's

const coverD = `M ${CX - GAP - LW} -20 V ${FLOOR} H ${W + 20} V -20 Z`;
const pageD = `M ${CX} -20 V ${CY.toFixed(1)} L ${G} ${FLOOR} L ${W + 20} ${(FLOOR - (W + 20 - G) * SLOPE).toFixed(1)} V -20 Z`;
const ribbonD = `M ${RIB.x} -20 V ${RIB.end} l ${RIB.w / 2} -24 l ${RIB.w / 2} 24 V -20 Z`;
const book = `<svg class="book" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" aria-hidden="true">
  ${shadow(coverD)}
  <path d="${coverD}" style="fill:${COVER};stroke:${INK};stroke-width:${LW};stroke-linejoin:round"/>
  ${shadow(pageD, 1.3, 0.4)}
  <path d="${pageD}" style="fill:#fffdf8;stroke:${INK};stroke-width:${LW};stroke-linejoin:round"/>
  <path d="M ${G} -20 V ${(FLOOR - LW * 1.6).toFixed(1)}" style="fill:none;stroke:${INK};stroke-width:${LW * 0.6};stroke-linecap:round"/>
  ${shadow(ribbonD)}
  <path d="${ribbonD}" style="fill:${PINK}"/>
</svg>`;

return `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/borky.css"><style>
  html, body { margin: 0; width: ${W}px; height: ${H}px; overflow: hidden; position: relative; background: #f1efe8;
    color: ${INK}; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Helvetica Neue", Arial, sans-serif; }
  .book { position: absolute; inset: 0; }
  #dog { position: absolute; left: 0; top: 0; }
  .borky { display: block; width: 430px; height: auto; color: ${INK}; }
  .words, .num { position: absolute; transform-origin: 0 100%; transform: skewY(${DEG.toFixed(3)}deg); }
  .words { left: ${TX}px; width: ${RIB.x - TX - 44}px; bottom: ${(H - CY + (c.lift || 70)).toFixed(1)}px; }
  .num { left: ${NUM}px; top: ${(yAt(NUM) - (c.folio || 52)).toFixed(1)}px; font-size: ${c.folio ? 18 : 22}px; color: #9a968c; }
  h1 { margin: 0 0 16px; font-size: ${c.h1 || (c.title.length > 20 ? 55 : 100)}px; line-height: 1.04; letter-spacing: -0.025em; text-wrap: balance; }
  p { margin: 0; font-size: ${c.p || 33}px; line-height: 1.36; color: #4f4c45; text-wrap: ${c.balance ? 'balance' : 'pretty'}; }
  sup { font-size: 0.55em; line-height: 0; vertical-align: 0.75em; margin-left: 0.06em; color: #8a867c; font-weight: 600; }
  p sup { margin: 0 0.18em 0 0; }
  /* a highlighter's stroke: the lower part of the line, a little uneven */
  mark { color: inherit; padding: 0 0.12em; margin: 0 -0.06em; border-radius: 0.2em 0.35em 0.25em 0.4em; box-decoration-break: clone; -webkit-box-decoration-break: clone;
    background: linear-gradient(176deg, transparent 0 34%, ${HIGHLIGHT} 34% 92%, transparent 92%); }
</style>${book}<div id="dog"></div><div class="num">1</div><div class="words"><h1>${c.title}<sup>*</sup></h1><p><sup>*</sup>${c.line}</p></div>
<script type="module">
  import { newBorky } from '/js/borky.js';
  const dog = newBorky('bark', 'go');
  document.getElementById('dog').append(dog);
  requestAnimationFrame(() => {
    dog.getAnimations({ subtree: true }).forEach((a) => { a.pause(); a.currentTime = ${BARK_AT}; });
    // What is drawn of Borky, shadows included (not his hidden parts or the mouth's clip), in the page's pixels
    const seen = (el) => {
      if (el.closest('clipPath, mask, defs')) return false;
      for (let e = el; e && e !== dog; e = e.parentElement) { const c = getComputedStyle(e); if (c.display === 'none' || +c.opacity === 0 || c.visibility === 'hidden') return false; }
      return true;
    };
    const extent = () => {
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const el of dog.querySelectorAll('path, text')) {
        const r = el.getBoundingClientRect();
        if ((!r.width && !r.height) || !seen(el)) continue;
        x0 = Math.min(x0, r.left); x1 = Math.max(x1, r.right); y0 = Math.min(y0, r.top); y1 = Math.max(y1, r.bottom);
      }
      return { x0, x1, y0, y1 };
    };
    // As wide as the space left of the cover, less E on each side, and no taller than the picture
    // less E above and below; centred top to bottom
    let b = extent();
    dog.style.width = (dog.getBoundingClientRect().width * Math.min(${COVER_LEFT - 2 * E} / (b.x1 - b.x0), ${H - 2 * E} / (b.y1 - b.y0))) + 'px';
    b = extent();
    const box = document.getElementById('dog');
    box.style.left = (${(E + COVER_LEFT - E) / 2} - (b.x0 + b.x1) / 2) + 'px';   // centred in his space too (it only shows when his height limits him)
    box.style.top = (${H / 2} - (b.y0 + b.y1) / 2) + 'px';
    requestAnimationFrame(() => { window.posed = true; });
  });
</script>`;
};

const TYPES = { '.js': 'text/javascript', '.css': 'text/css' };
(async () => {
  const browser = await chromium.launch(), tab = await browser.newPage({ deviceScaleFactor: 1 });
  let html = '';
  // The page and the app's files are handed to the browser from here: no server needed.
  await tab.route('http://og.local/**', (r) => {
    const p = new URL(r.request().url()).pathname;
    if (p === '/') return r.fulfill({ body: html, contentType: 'text/html' });
    const f = path.join(ROOT, p);
    return f.startsWith(ROOT) && fs.existsSync(f) ? r.fulfill({ body: fs.readFileSync(f), contentType: TYPES[path.extname(f)] || 'application/octet-stream' }) : r.fulfill({ status: 404 });
  });
  for (const card of CARDS) {
    await tab.setViewportSize({ width: card.w || 1200, height: card.h || 630 });
    html = page(card);
    await tab.goto('http://og.local/');
    await tab.waitForFunction(() => window.posed);
    await tab.screenshot({ path: path.join(__dirname, card.file) });   // drawn at the picture's own size: nothing is resized
    console.log('wrote ' + path.relative(ROOT, path.join(__dirname, card.file)));
  }
  await browser.close();
})();
