// Draws the pictures that show when a link to Bork Mark is sent in Messages, Slack and the like
// (Open Graph images, 1200 × 630): og.png for the app itself and og-shared.png for a link to a
// shared book (shared.html). Run after changing the wording or the icon:
//   node icons/make-og.js
// A preview can't name the book or the person: the service that draws it never sees the part of
// the link after the #, which is where the folder is, and the site is only files, with no server
// to answer each link differently. So there is one picture for every shared book.
const fs = require('fs');
const { chromium } = require('playwright');

const CARDS = [
  { file: 'og.png', title: 'Bork Mark', line: 'An audiobook player that turns bookmarks into quotes.' },
  { file: 'og-shared.png', title: 'Someone wants to share an audiobook with you', line: 'Listen along and read each other’s bookmarks and notes, in Bork Mark.' },
];
const icon = 'data:image/png;base64,' + fs.readFileSync(__dirname + '/icon-512.png').toString('base64');
const page = (card) => `<!doctype html><meta charset="utf-8"><style>
  html, body { margin: 0; width: 1200px; height: 630px; }
  body { display: grid; grid-template-columns: 300px 1fr; gap: 64px; align-items: center; padding: 0 90px; box-sizing: border-box;
    background: #f6f5f1; color: #1c1b19; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Helvetica Neue", Arial, sans-serif; }
  img { width: 300px; height: 300px; border-radius: 66px; box-shadow: 0 18px 48px rgba(0, 0, 0, 0.18); }
  h1 { margin: 0 0 22px; font-size: ${card.title.length > 20 ? 62 : 104}px; line-height: 1.08; letter-spacing: -0.02em; text-wrap: balance; }
  p { margin: 0; font-size: 34px; line-height: 1.35; color: #6b6860; text-wrap: balance; }
  small { display: block; margin-top: 30px; font-size: 28px; font-weight: 700; color: #14532d; }
</style><img src="${icon}" alt=""><div><h1>${card.title}</h1><p>${card.line}</p>${card.title === 'Bork Mark' ? '' : '<small>Bork Mark</small>'}</div>`;

(async () => {
  const browser = await chromium.launch(), tab = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  for (const card of CARDS) {
    await tab.setContent(page(card));
    await tab.screenshot({ path: __dirname + '/' + card.file });   // the page is drawn at the picture's own size: nothing is resized
    console.log('wrote icons/' + card.file);
  }
  await browser.close();
})();
