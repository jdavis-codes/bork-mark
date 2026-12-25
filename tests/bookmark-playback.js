// Simulate lock-screen commands without a device or a speech model.
const { open, addBook, check, done } = require('./lib');

(async () => {
  const { browser, page } = await open();
  try {
    await addBook(page, 'book.m4b', 'book.txt');
    await page.click('#playBtn');
    await page.waitForFunction(() => document.querySelector('audio').currentTime > 0.5);
    const start = await page.evaluate(async () => {
      const { audio } = await import('./js/ui/dom.js');
      const { play } = await import('./js/player.js');
      const { addMark } = await import('./js/marks.js');
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
      window.reloads = 0;
      audio.addEventListener('emptied', () => window.reloads++);
      addMark();
      play();
      return audio.currentTime;
    });
    await page.waitForTimeout(4900);
    check('bookmark and repeated Play keep the same audio moving', await page.evaluate(async (start) => {
      const { audio } = await import('./js/ui/dom.js');
      const { cur } = await import('./js/player.js');
      return !window.reloads && audio.currentTime > start + 2 && cur.book.marks.length === 1;
    }, start));
    await page.evaluate(async () => {
      const { audio } = await import('./js/ui/dom.js');
      const { addMark } = await import('./js/marks.js');
      // Safari reports playing, but its media clock stops until a reload.
      Object.defineProperty(audio, 'currentTime', { value: audio.currentTime, configurable: true });
      audio.addEventListener('emptied', () => { delete audio.currentTime; }, { once: true });
      addMark();
    });
    await page.waitForTimeout(2300);
    check('a slow start gets a grace period', await page.evaluate(() => window.reloads === 0));
    await page.waitForTimeout(7800);
    check('a frozen bookmark recovers once', await page.evaluate(async () => {
      const { audio } = await import('./js/ui/dom.js');
      return window.reloads === 1 && !audio.paused && audio.readyState >= 3;
    }));
    await page.evaluate(async () => {
      delete document.visibilityState;
      const { audio } = await import('./js/ui/dom.js');
      window.restarts = 0;
      audio.addEventListener('pause', () => { window.restarts++; delete audio.currentTime; }, { once: true });
    });
    await page.click('#markBtn');
    await page.waitForTimeout(2500);
    await page.evaluate(async () => {
      const { audio } = await import('./js/ui/dom.js');
      Object.defineProperty(audio, 'currentTime', { value: audio.currentTime, configurable: true });
    });
    await page.waitForTimeout(6700);
    check('a late foreground freeze restarts in place', await page.evaluate(async () => {
      const { audio } = await import('./js/ui/dom.js');
      return window.restarts === 1 && window.reloads === 1 && !audio.paused;
    }));
    await page.evaluate(async () => {
      const { pause } = await import('./js/player.js');
      const { addMark } = await import('./js/marks.js');
      addMark();
      pause();
    });
    await page.waitForTimeout(4800);
    check('a deliberate pause stays paused', await page.evaluate(async () => (await import('./js/ui/dom.js')).bookPaused()));
    done(page);
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
