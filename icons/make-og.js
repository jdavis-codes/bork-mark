// Draws the earlier pictures for when a link to Bork Mark is sent in Messages, Slack and the like
// (Open Graph images, 1200 × 630): og.png for the app itself and og-shared.png for a link to a
// shared book (shared.html). They are kept, but the pages point at og-book.png and
// og-book-shared.png, drawn by make-og-book.js. Run after changing the wording, Borky or the Sharing picture:
//   node icons/make-og.js
// og.png has Borky, the app's own animated drawing (js/borky.js, borky.css) in the light theme's ink,
// stopped mid-bark (BARK_AT ms into the 'bark' animation): mouth open, ear up, the sound lines out.
// og-shared.png has the same Borky filling a narrower column (so the heading fits on two lines), with
// the Sharing button's picture (two people, #shareBtn in index.html) small in its top right corner.
// Either way the words' last baseline sits level with the bottom of Borky's neck.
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
  { file: 'og.png', art: 'borky', title: 'Bork Mark', line: 'A browser-based audiobook player\nthat transcribes bookmarks into\nquotes, on the go.' },
  { file: 'og-shared.png', art: 'pair', title: 'Listen and take notes together on BorkMark', line: 'Someone shared an audiobook with you.\nRead each other’s bookmarks and notes,\nsaved in Google Drive.' },
];
// The Sharing button's picture, as in index.html (#shareBtn)
// its lines as thick as Borky's: his 1.4 of 40.3776 across 340px, the people's 24 across 92px
const PEOPLE_STROKE = +(1.4 * (340 / 40.3776) / (92 / 24)).toFixed(3);
const PEOPLE = '<svg class="people" viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3.4"/><path d="M2.800 19.500a6.200 6.200 0 0 1 12.400 0M15.800 4.900a3.400 3.400 0 0 1 0 6.200M18 14a6.200 6.200 0 0 1 3.200 5.500"/></svg>';
const page = (card) => `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/borky.css"><style>
  html, body { margin: 0; width: 1200px; height: 630px; }
  body { display: grid; grid-template-columns: ${card.art === 'pair' ? '340px' : '400px'} 1fr; gap: ${card.art === 'pair' ? 44 : 56}px; align-items: center; padding: 0 ${card.art === 'pair' ? 48 : 84}px 0 ${card.art === 'pair' ? 60 : 74}px; box-sizing: border-box;
    background: #f6f5f1; color: #1c1b19; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Helvetica Neue", Arial, sans-serif; }
  .borky { display: block; width: 400px; height: auto; color: #1c1b19; }
  .people { display: block; fill: none; stroke: #1c1b19; stroke-width: 1.8; stroke-linecap: round; }
  .pair { position: relative; width: 340px; height: 350px; }
  .pair .borky { position: absolute; left: 0; bottom: 0; width: 340px; }
  .pair .people { position: absolute; right: 0; top: 0; width: 92px; height: 92px; stroke-width: ${PEOPLE_STROKE}; }
  h1 { margin: 0 0 22px; font-size: ${card.title.length > 20 ? 58 : 104}px; line-height: 1.08; letter-spacing: -0.02em; text-wrap: balance; }
  p { margin: 0; font-size: 34px; line-height: 1.35; color: #6b6860; text-wrap: balance; }
  #base { display: inline-block; width: 0; height: 0; }   /* put at the end of the last line: its bottom sits on that line's baseline */
</style><div id="art" class="${card.art}">${card.art === 'pair' ? PEOPLE : ''}</div><div id="words"><h1>${card.title}</h1><p>${card.line.replace(/\n/g, '<br>')}</p></div>
<script type="module">
  import { newBorky } from '/js/borky.js';
  const art = document.getElementById('art');
  const dog = newBorky('bark', 'go');
  art.prepend(dog);
  requestAnimationFrame(() => {
    dog.getAnimations({ subtree: true }).forEach((a) => { a.pause(); a.currentTime = ${BARK_AT}; });
    // The bottom of Borky's neck: the line's end, plus its round cap
    const r = dog.querySelector('.neck path').getBoundingClientRect(), cap = 0.7 * dog.getBoundingClientRect().width / dog.viewBox.baseVal.width;
    const words = document.getElementById('words'), base = document.createElement('i');
    base.id = 'base'; words.lastElementChild.append(base);
    words.style.transform = 'translateY(' + (r.bottom + cap - base.getBoundingClientRect().bottom) + 'px)';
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
