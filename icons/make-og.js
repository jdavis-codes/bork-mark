// Draws the pictures that show when a link to Bork Mark is sent in Messages, Slack and the like
// (Open Graph images, 1200 × 630): og.png for the app itself and og-shared.png for a link to a
// shared book (shared.html). Run after changing the wording or Borky:
//   node icons/make-og.js
// Borky is the app's own animated drawing (js/borky.js, borky.css) in the light theme's ink, stopped
// mid-bark (BARK_AT ms into the 'bark' animation): mouth open, ear up, the sound lines out.
// A preview can't name the book or the person: the service that draws it never sees the part of
// the link after the #, which is where the folder is, and the site is only files, with no server
// to answer each link differently. So there is one picture for every shared book.
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const BARK_AT = 650;
// A line's \n is where it breaks.
const CARDS = [
  { file: 'og.png', title: 'Bork Mark', line: 'A browser-based audiobook player\nthat transcribes bookmarks into\nquotes, on the go.' },
  { file: 'og-shared.png', title: 'Someone wants to share an audiobook with you', line: 'Listen along and read each other’s bookmarks and notes, in Bork Mark.' },
];
const page = (card) => `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/borky.css"><style>
  html, body { margin: 0; width: 1200px; height: 630px; }
  body { display: grid; grid-template-columns: 400px 1fr; gap: 56px; align-items: center; padding: 0 84px 0 74px; box-sizing: border-box;
    background: #f6f5f1; color: #1c1b19; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Helvetica Neue", Arial, sans-serif; }
  .borky { display: block; width: 400px; height: auto; color: #1c1b19; }
  h1 { margin: 0 0 22px; font-size: ${card.title.length > 20 ? 62 : 104}px; line-height: 1.08; letter-spacing: -0.02em; text-wrap: balance; }
  p { margin: 0; font-size: 34px; line-height: 1.35; color: #6b6860; text-wrap: balance; }
  small { display: block; margin-top: 30px; font-size: 28px; font-weight: 700; color: #14532d; }
</style><div id="dog"></div><div><h1>${card.title}</h1><p>${card.line.replace(/\n/g, '<br>')}</p>${card.title === 'Bork Mark' ? '' : '<small>Bork Mark</small>'}</div>
<script type="module">
  import { newBorky } from '/js/borky.js';
  const svg = newBorky('bark', 'go');
  document.getElementById('dog').append(svg);
  requestAnimationFrame(() => {
    svg.getAnimations({ subtree: true }).forEach((a) => { a.pause(); a.currentTime = ${BARK_AT}; });
    requestAnimationFrame(() => { window.posed = true; });
  });
</script>`;

const TYPES = { '.js': 'text/javascript', '.css': 'text/css' };
(async () => {
  const browser = await chromium.launch(), tab = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  let html = '';
  // The page and the app's files are handed to the browser from here: no server needed.
  await tab.route('http://og.local/**', (r) => {
    const p = new URL(r.request().url()).pathname;
    if (p === '/') return r.fulfill({ body: html, contentType: 'text/html' });
    const f = path.join(ROOT, p);
    return f.startsWith(ROOT) && fs.existsSync(f) ? r.fulfill({ body: fs.readFileSync(f), contentType: TYPES[path.extname(f)] || 'application/octet-stream' }) : r.fulfill({ status: 404 });
  });
  for (const card of CARDS) {
    html = page(card);
    await tab.goto('http://og.local/');
    await tab.waitForFunction(() => window.posed);
    await tab.screenshot({ path: __dirname + '/' + card.file });   // the page is drawn at the picture's own size: nothing is resized
    console.log('wrote icons/' + card.file);
  }
  await browser.close();
})();
