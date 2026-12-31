// The everyday paths, about 40 s: add a book, play, the library and mini
// player, the bookmarks list (open, trim by dragging, save, delete), and every
// sheet. Also prints layout counts during playback, to compare after
// rendering changes. Screenshots go to tests/out/.
const { ENGINE, BASE, OUT, open, addBook, saved, check, done } = require('./lib');

(async () => {
  require('fs').mkdirSync(OUT, { recursive: true });
  const { browser, ctx, page } = await open();
  await addBook(page, 'book.m4b', 'book.txt');
  await page.waitForTimeout(500);
  // Four finished bookmarks, written from another page so the app can't save over them.
  await page.goto(BASE + 'buttons.html');
  await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('borkmark.v1'));
    s.books[0].marks = [10, 40, 90, 150].map((t, i) => ({ id: 'm' + i, t, created: Date.now() - i * 1000, status: 'done', loc: [100 + i * 200, 110 + i * 200, 125 + i * 200],
      before: 'Lead in text that goes on for a while before the point. And the sentence ', after: 'continues after the bookmark here. More text follows it.' }));
    localStorage.setItem('borkmark.v1', JSON.stringify(s));
  });
  await page.goto(BASE); await page.waitForSelector('.book'); await page.click('.book');
  await page.waitForSelector('#player:not([hidden])');
  // every tab is there from the start, so the bar doesn't shift as the book loads
  const tabs = () => page.$$eval('#tabbar .tabs button', (l) => l.map((b) => (b.hidden ? '-' : Math.round(b.getBoundingClientRect().left))).join(' '));
  const tabsAtFirst = await tabs();
  await page.waitForTimeout(800);
  check('the tab bar doesn’t shift as the book loads', tabsAtFirst === await tabs(), tabsAtFirst);

  // Layout counts come from Chromium's own tools; in WebKit the time just passes.
  const cdp = ENGINE === 'chromium' ? await ctx.newCDPSession(page) : null;
  if (cdp) await cdp.send('Performance.enable');
  const metrics = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
  const measure = async (label, ms) => {
    if (!cdp) { await page.waitForTimeout(ms); return; }
    const a = await metrics(); await page.waitForTimeout(ms); const z = await metrics();
    console.log('  info ' + label + ': ' + (z.LayoutCount - a.LayoutCount) + ' layouts, ' + (z.RecalcStyleCount - a.RecalcStyleCount) + ' style recalcs, '
      + Math.round((z.LayoutDuration - a.LayoutDuration) * 1000) + ' ms layout');
  };
  await page.click('#playBtn');
  await measure('5 s of playback', 5000);
  check('clock moves while playing', (await page.textContent('#elapsed')) !== '0:00', await page.textContent('#elapsed'));
  check('long chapter title scrolls', await page.$eval('#chapterText', (n) => n.classList.contains('scrolls')));
  await page.screenshot({ path: OUT + '/player.png' });

  await page.click('#backBtn'); await page.waitForTimeout(600);
  await measure('3 s of library with mini player', 3000);
  check('mini player shows', !(await page.$eval('#mini', (n) => n.hidden)));
  check('mini progress is a transform', /scaleX/.test(await page.$eval('#miniFill', (n) => n.style.transform)));
  await page.screenshot({ path: OUT + '/library.png' });
  await page.click('#miniOpen'); await page.waitForTimeout(600);
  await page.click('#playBtn');

  await page.click('#marksBtn'); await page.waitForTimeout(500);
  check('four cards under two chapter headings', (await page.$$('#marks .mark')).length === 4 && (await page.$$('#marks .grouphead')).length === 2);
  // the sort menu: other orders are one list, book order brings the chapter headings back
  await page.click('#markSort'); await page.click('#menu button:has-text("Oldest first")'); await page.waitForTimeout(200);
  check('sorting oldest first: one list, oldest on top', !(await page.$$('#marks .grouphead')).length && (await page.$eval('#marks .mark', (n) => n.dataset.id)) === 'm3');
  await page.click('#markSort');
  check('the order menu ticks the order in use', await page.$eval('#menu [aria-checked="true"]', (n) => n.textContent) === 'Oldest first' && !(await page.$('#menu .menupeople')));
  await page.click('#menu button:has-text("Book order")'); await page.waitForTimeout(200);
  check('book order: chapter headings again', (await page.$$('#marks .grouphead')).length === 2);
  // the magnifier filters the cards and marks the words
  await page.click('#marksSearchBtn'); await page.keyboard.type('follows');
  await page.waitForTimeout(200);
  check('filter keeps matching cards and marks the word', (await page.$$('#marks .mark')).length === 4 && (await page.$$('#marks mark')).length === 4);
  await page.fill('#marksSearchInput', 'nothing like this');
  check('filter with no match says so', /No bookmarks contain/.test(await page.textContent('#marks')));
  await page.click('#marksSearchCancel'); await page.waitForTimeout(200);
  check('cancel shows every card again', (await page.$$('#marks .mark')).length === 4 && !(await page.$$('#marks mark')).length);
  await page.click('#marks .mark .quote'); await page.waitForTimeout(400);
  await page.click('#marks .mark button[aria-label="Trim quote"]'); await page.waitForTimeout(600);
  const before = await page.textContent('#trimCount');
  await page.$eval('.handle.end', (n) => n.scrollIntoView({ block: 'center' })); await page.waitForTimeout(300);
  const hb = await (await page.$('.handle.end')).boundingBox();
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2); await page.mouse.down();
  for (let i = 1; i <= 30; i++) await page.mouse.move(hb.x + hb.width / 2 + 40, hb.y + hb.height / 2 + i * 4);
  await page.mouse.up(); await page.waitForTimeout(400);
  const after = await page.textContent('#trimCount');
  check('dragging the end handle widens the quote', before !== after, before + ' -> ' + after);
  await page.screenshot({ path: OUT + '/trim.png' });
  await page.click('.trimbar .primary'); await page.waitForTimeout(600);
  check('saving the trim keeps four cards', (await page.$$('#marks .mark')).length === 4);
  await page.click('#marks .mark button[aria-label="Delete bookmark"]'); await page.waitForTimeout(600);
  check('deleting leaves three, and the count follows', (await page.$$('#marks .mark')).length === 3 && (await page.textContent('#marksLabel')) === '3');
  await page.click('#marksClose'); await page.waitForTimeout(400);

  // The Quotes view (wall.js): a bookmark made now is new until it is looked over.
  await page.click('#markBtn'); await page.waitForTimeout(300);
  await page.click('#backBtn'); await page.waitForTimeout(600);
  check('quotes: the library offers Books | Quotes', await page.$eval('#libSwitch', (n) => !n.hidden));
  await page.click('#libQuotes'); await page.waitForTimeout(300);
  check('quotes: New holds the new one, and the books give way', /New 1/.test(await page.textContent('.wallpill')) && (await page.$$('#wallList .wallcard.new')).length === 1 && (await page.$$('#wallList .wallcard')).length === 1 && await page.$eval('#books', (n) => n.hidden));
  await page.click('.wallpill:has-text("All")'); await page.waitForTimeout(200);
  check('quotes: All holds every bookmark', (await page.$$('#wallList .wallcard')).length === 4);
  // Expand a long quote with the floating action visible. Hit-test actual
  // controls during the resize, including the sticky filter row.
  check('quotes: pinned controls stay live over expanding cards', await page.evaluate(async () => {
    const seen = document.getElementById('wallAllSeen'), was = seen.hidden;
    const quote = document.querySelector('#wallList .wallcard:nth-child(2) .quote');
    const extra = document.createTextNode(' More text.'.repeat(120));
    quote.append(extra);
    seen.hidden = false;
    const onTop = (el) => {
      const r = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
    };
    quote.click();
    await new Promise((resolve) => requestAnimationFrame(resolve));
    const live = onTop(seen) && onTop(document.getElementById('wallSearchBtn')) && !document.activeViewTransition;
    quote.click();
    extra.remove();
    seen.hidden = was;
    return live;
  }));
  await page.click('#wallList .wallcard:nth-child(2) button[aria-label="Add a note"]');
  const field = page.locator('#wallList .noteedit textarea');
  check('quotes: the focused editor replaces the action bar', await field.evaluate((n) =>
    n === document.activeElement && !n.closest('.wallcard').querySelector('.wallfoot')));
  await field.fill('A first thought');
  await page.click('#wallList .noteedit button.primary');
  await page.click('#wallList .marknote');
  await field.fill('Discard this change');
  await field.press('Escape');
  check('quotes: cancel keeps the saved note and restores actions', await page.$eval('#wallList .marknote', (n) =>
    n.textContent === 'A first thought' && !!n.closest('.wallcard').querySelector('.wallfoot')));
  // Trimming from a card, with the Bookmarks sheet's editor.
  await page.click('#wallList .wallcard:nth-child(2) button[aria-label="Trim quote"]'); await page.waitForTimeout(600);
  check('quotes: Trim opens the editor in the card', !!(await page.$('#wallList .wallcard.trimming .passage .w.in')));
  check('quotes: while trimming, Mark these as seen gives way to Save', await page.evaluate(() => { const b = document.getElementById('wallAllSeen'), was = b.hidden; b.hidden = false; const gone = getComputedStyle(b).display === 'none'; b.hidden = was; return gone; }));
  await page.click('#wallList .wallcard.trimming .trimbar button:not(.primary)'); await page.waitForTimeout(500);
  check('quotes: Cancel closes it', !(await page.$('#wallList .trimming')));
  await page.click('#wallSearchBtn'); await page.fill('#wallSearch', 'nothing like this'); await page.waitForTimeout(100);
  check('quotes: a search with no match says so', /No bookmarks contain/.test(await page.textContent('#wallList')));
  await page.fill('#wallSearch', ''); await page.$eval('#wallSearch', (n) => n.blur()); await page.waitForTimeout(100);
  check('quotes: emptied and left, the search closes', await page.$eval('#wallSearch', (n) => !n.value && !n.offsetWidth) && (await page.$$('#wallList .wallcard')).length === 4);
  await page.click('.wallpill:has-text("New")'); await page.waitForTimeout(200);
  await page.screenshot({ path: OUT + '/quotes.png' });
  await page.click('#wallList .wallseen'); await page.waitForTimeout(500);
  check('quotes: once seen it leaves New, and is saved so', /All caught up/.test(await page.textContent('#wallList')) && (await saved(page)).books[0].marks.every((m) => !m.fresh));
  await page.click('#libBooks'); await page.waitForTimeout(200);
  check('quotes: Books brings the list back', await page.$eval('#books', (n) => !n.hidden) && await page.$eval('#wall', (n) => n.hidden));
  await page.click('#miniOpen'); await page.waitForTimeout(600);

  for (const [btn, close] of [['#chapterBtn', '#chapClose'], ['#speedBtn', '#speedClose'], ['#sleepBtn', '#sleepClose'], ['#infoBtn', '#infoClose'], ['#shareBtn', '#shareClose'], ['#settingsBtn2', '#settingsClose']]) {
    await page.click(btn); await page.waitForTimeout(400); await page.click(close); await page.waitForTimeout(350);
  }
  check('every sheet opens and closes', (await page.$$('dialog[open]')).length === 0);
  // Where you've been (history.js): a stretch of listening and a skip, drawn; a row picked, then Go.
  if (await page.getAttribute('#playBtn', 'aria-label') === 'Play') await page.click('#playBtn');
  await page.waitForTimeout(9000);
  await page.click('#forward'); await page.waitForTimeout(300);
  await page.click('#histBtn'); await page.waitForTimeout(600);
  const rows = await page.$$eval('#histSvg .ev', (l) => l.length);
  check('history: the drawer shows the listening and the skip', await page.$eval('#histDlg', (d) => d.open) && rows >= 1 && !!(await page.$('#histSvg .wedge[d^="M"]')), rows + ' rows');
  await page.screenshot({ path: OUT + '/history.png' });
  const wasAt = await page.textContent('#elapsed');
  await page.click('#histSvg .ev:last-of-type .band', { force: true }); await page.waitForTimeout(300);
  check('history: a tap picks a row and offers Go', await page.$eval('#histGo', (b) => !b.hidden));
  await page.click('#histGo'); await page.waitForTimeout(400);
  check('history: Go moves there', (await page.textContent('#elapsed')) !== wasAt && await page.$eval('#histGo', (b) => b.hidden), wasAt + ' → ' + await page.textContent('#elapsed'));
  await page.click('#histClose'); await page.waitForTimeout(350);
  check('history: the drawer closes', !(await page.$eval('#histDlg', (d) => d.open)));
  // Feedback through the worker, which the test answers. (Not in features: its service worker
  // keeps WebKit's requests out of the test's reach.)
  let posted = null;
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type' };
  const answer = (reply) => (r) => (r.request().method() === 'OPTIONS' ? r.fulfill({ status: 204, headers: cors }) : reply(r));
  await page.route('https://worker.test/feedback', answer((r) => { posted = r.request().postDataJSON(); r.fulfill({ json: { ok: true, url: 'https://github.com/jdavis-codes/bork-mark/issues/7', number: 7 }, headers: cors }); }));
  await page.click('#settingsBtn2'); await page.waitForTimeout(400);
  check('feedback: the form is there and Send waits for words', await page.$eval('#feedbackForm', (n) => !n.hidden) && await page.$eval('#feedbackSend', (n) => n.disabled));
  await page.route('https://worker.test/labels', (r) => r.fulfill({ json: { labels: [{ name: 'bug', color: 'd73a4a', description: 'Something isn\u2019t working' }, { name: 'enhancement', color: 'a2eeef', description: 'New feature or request' }] }, headers: cors }));
  await page.click('#feedbackLabel'); await page.waitForTimeout(400);
  const pills = await page.$$eval('#menu .ghlabel', (ns) => ns.map((n) => n.textContent + ' ' + getComputedStyle(n).getPropertyValue('--c') + (n.classList.contains('deep') ? ' deep' : '')));
  check('feedback: the labels are listed as GitHub draws them, after “No label”', pills.join(', ') === 'bug #d73a4a deep, enhancement #a2eeef' && await page.$eval('#menu button', (n) => n.textContent === 'No label' && n.getAttribute('aria-checked') === 'true'), pills.join(', '));
  await page.click('#menu button:has(.ghlabel)'); await page.waitForTimeout(300);
  check('feedback: the chosen label shows on its button', await page.$eval('#feedbackLabel.ghlabel', (n) => n.textContent) === 'bug' && !(await page.$('#menu')));
  await page.fill('#feedbackText', 'The sleep timer skips a beat'); await page.click('#feedbackSend'); await page.waitForTimeout(500);
  check('feedback: the message, its label and the copy it came from are sent', !!posted && posted.message === 'The sleep timer skips a beat' && posted.label === 'bug' && /^Bork Mark local copy, /.test(posted.app) && !!posted.agent, JSON.stringify(posted));
  check('feedback: once sent, the label is put back', await page.$eval('#feedbackLabel', (n) => n.textContent === 'Label' && !n.classList.contains('ghlabel')));
  check('feedback: thanked, with a link to the issue, and the field emptied', await page.textContent('#feedbackDone span') === 'Sent, thank you.' && await page.textContent('#feedbackDone a') === 'Follow the issue on GitHub' && await page.getAttribute('#feedbackDone a', 'href') === 'https://github.com/jdavis-codes/bork-mark/issues/7' && await page.inputValue('#feedbackText') === '');
  await page.unroute('https://worker.test/feedback');
  await page.route('https://worker.test/feedback', answer((r) => r.fulfill({ status: 429, json: { error: 'Too many at once. Try again in a minute.' }, headers: cors })));
  await page.fill('#feedbackText', 'Again'); await page.click('#feedbackSend'); await page.waitForTimeout(500);
  check('feedback: a refusal is said, and the words are kept', await page.textContent('#toast') === 'Too many at once. Try again in a minute.' && await page.inputValue('#feedbackText') === 'Again' && !(await page.$eval('#feedbackSend', (n) => n.disabled)));
  // Nothing the suite did (adding, replacing, removing, emptying Recently deleted) left files with no book.
  { const left = await page.evaluate(async () => (await (await import('./js/heal.js')).leftovers()).map((x) => x.id + ' ' + x.bytes)); check('no files are left on the device without a book', left.length === 0, left.join(', ')); }
  await page.click('#settingsClose'); await page.waitForTimeout(350);
  done(page); await browser.close();
})();
