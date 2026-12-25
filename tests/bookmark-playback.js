// Simulate lock-screen commands without a device or a speech model.
const { open, addBook, check, done } = require('./lib');

(async () => {
  const { browser, page } = await open();
  try {
    await addBook(page, 'book.m4b', 'book.txt');
    await page.click('#playBtn');
    await page.waitForFunction(() => document.querySelector('audio').currentTime > 0.5);
    const ios = await page.evaluate(async () => {
      const { readySound, onIOS } = await import('./js/sounds.js');
      const { settings } = await import('./js/state.js');
      settings.sounds = true;
      settings.soundMark = 'bark';
      const a = readySound('mark');
      window.markSounds = 0;
      window.cues = [];
      if (onIOS) {
        const start = AudioBufferSourceNode.prototype.start;
        AudioBufferSourceNode.prototype.start = function (...args) {
          if (this.buffer?.getChannelData(0).some(v => Math.abs(v) > 0.01)) {
            const cue = { ctx: this.context, ended: false }, end = this.context.currentTime + this.buffer.duration;
            window.cues.push(cue);
            if (window.cues.length === 3) setTimeout(async () => {
              await cue.ctx.suspend();
              cue.interrupted = true;
            }, 40);
            this.addEventListener('ended', () => { cue.ended = cue.ctx.currentTime >= end - 0.02; });
          }
          return start.apply(this, args);
        };
      }
      a.play = () => { window.markSounds++; return Promise.resolve(); };
      return onIOS;
    });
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
    check('locked bookmark leaves the iOS player alone and preserves other platforms', await page.evaluate(() => window.markSounds) === (ios ? 0 : 1));
    await page.waitForTimeout(4900);
    if (ios) {
      check('locked bark rendered to completion', await page.evaluate(() => window.cues.length === 1 && window.cues[0].ended));
      await page.evaluate(() => window.cues[0]?.ctx.suspend());
    }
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
    if (ios) check('second locked bark resumes the suspended context', await page.evaluate(() => window.cues.length === 2 && window.cues[1].ended));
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
    check('foreground bookmark follows the same sound policy', await page.evaluate(() => window.markSounds) === (ios ? 0 : 3));
    await page.waitForTimeout(2500);
    if (ios) check('foreground bark resumes after a mid-tone suspension', await page.evaluate(() => window.cues.length === 3 && window.cues[2].interrupted && window.cues[2].ended));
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
    check('paused bookmark keeps its tone', await page.evaluate(async () => {
      const { sound } = await import('./js/sounds.js');
      const count = window.markSounds;
      sound('mark');
      return window.markSounds === count + 1;
    }));
    await page.click('#settingsBtn2');
    await page.waitForSelector('#settingsDlg[open]');
    check('sound override is iOS only', await page.isVisible('#markOverAudioField') === ios);
    if (ios) {
      await page.uncheck('#markOverAudio');
      await page.click('#settingsClose');
      await page.click('#playBtn');
      check('iOS listener can disable the overlay', await page.evaluate(async () => {
        const { sound } = await import('./js/sounds.js');
        const { bookPaused } = await import('./js/ui/dom.js');
        const count = window.markSounds;
        sound('mark');
        return !bookPaused() && window.markSounds === count && window.cues.length === 4;
      }));
    }
    done(page);
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
