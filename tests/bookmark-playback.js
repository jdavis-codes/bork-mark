// Simulate lock-screen commands without a device or a speech model.
const { open, addBook, check, done } = require('./lib');

(async () => {
  const { browser, page } = await open();
  try {
    await addBook(page, 'book.m4b', 'book.txt');
    await page.evaluate(async () => {
      const { settings } = await import('./js/state.js');
      settings.sounds = true;
      settings.soundMark = 'bark';
      // Desktop WebKit can lack the iOS session API.
      if (!navigator.audioSession) Object.defineProperty(navigator, 'audioSession', { value: { type: 'auto' } });
    });
    await page.click('#playBtn');
    await page.waitForFunction(() => document.querySelector('audio').currentTime > 0.5);
    const ios = await page.evaluate(async () => {
      const { readySound, onIOS } = await import('./js/sounds.js');
      const a = readySound('mark');
      window.markSounds = 0;
      if (onIOS) {
        const { audio, bookTime } = await import('./js/ui/dom.js');
        const { seek, setSpeed } = await import('./js/player.js');
        seek(75);
        setSpeed(1.25);
        window.cues = [];
        a.addEventListener('playing', () => window.cues.push([bookTime(), a.duration, a.playbackRate]));
        window.completed = 0;
        a.addEventListener('ended', () => window.completed++);
        audio.addEventListener('pause', () => { window.pausedForCue = true; });
      }
      const play = a.play.bind(a);
      a.play = () => { window.markSounds++; return play(); };
      return onIOS;
    });
    if (ios) await page.waitForFunction(() => document.querySelector("audio").currentTime > 75.1);
    const start = await page.evaluate(async () => {
      const { audio } = await import('./js/ui/dom.js');
      const { play } = await import('./js/player.js');
      const { addMark } = await import('./js/marks.js');
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
      window.seeks = 0;
      audio.addEventListener('seeking', () => window.seeks++);
      window.reloads = 0;
      audio.addEventListener('emptied', () => window.reloads++);
      const at = audio.currentTime;
      addMark();
      play();
      return at;
    });
    check('locked bookmark requests one native cue', await page.evaluate(() => window.markSounds) === 1);
    await page.waitForTimeout(4900);
    if (ios) {
      check('iOS asks for playback before the cue', await page.evaluate(() => navigator.audioSession.type === 'playback'));
      check('the bark does not rewind narration', await page.evaluate(() => window.seeks === 0));
      check('the bark ends naturally without pausing or reloading the book', await page.evaluate(async start => {
        const { audio } = await import('./js/ui/dom.js');
        const { cur } = await import('./js/player.js');
        const [t, duration, rate] = window.cues[0] || [];
        return !window.pausedForCue && window.completed === 1 && !window.reloads && window.cues.length === 1 && Math.abs(t - start) < 1 && duration > 0.25 && duration < 0.35 && rate === 1
          && audio.currentSrc === cur.audioUrl && audio.playbackRate === 1.25 && audio.currentTime > start + 2;
      }, start));
      check('a second locked bark finishes and leaves playback moving', await page.evaluate(async () => {
        const { confirmBookmark } = await import('./js/player.js');
        const fx = await import('./js/sounds.js');
        confirmBookmark();
        await fx.bookmarkSoundDone;
        await new Promise(resolve => setTimeout(resolve, 400));
        return window.completed === 2 && window.seeks === 0 && !window.pausedForCue && !window.reloads;
      }));
      check('a deferred cue is muted and discarded on unlock', await page.evaluate(async () => {
        const { confirmBookmark } = await import('./js/player.js');
        const fx = await import('./js/sounds.js');
        const a = fx.readySound('mark'), play = a.play;
        a.currentTime = 0;
        a.play = () => Promise.resolve();
        confirmBookmark();
        const waiting = fx.bookmarkSoundDone;
        Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
        const cancelled = !fx.bookmarkSoundDone;
        await waiting;
        a.play = play;
        Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
        return cancelled && a.muted && a.paused && !window.pausedForCue;
      }));
      await page.evaluate(async () => {
        const { confirmBookmark, seek } = await import('./js/player.js');
        confirmBookmark();
        seek(92);
      });
      await page.waitForTimeout(1200);
      check('seek during a cue is respected', await page.evaluate(() => document.querySelector('audio').currentTime >= 92));
      check('a refused cue leaves the book playing', await page.evaluate(async () => {
        const seeks = window.seeks;
        const { audio } = await import('./js/ui/dom.js');
        const { confirmBookmark, cur } = await import('./js/player.js');
        const a = (await import('./js/sounds.js')).readySound('mark');
        const play = a.play;
        a.play = () => {
          a.play = play;
          return Promise.reject(new DOMException('blocked', 'NotAllowedError'));
        };
        confirmBookmark();
        await Promise.resolve();
        return audio.src === cur.audioUrl && !audio.paused && window.seeks === seeks;
      }));
      await page.waitForFunction(() => document.querySelector('audio').currentTime > 93);
      // Exercise the frozen clock with the bookmark sound disabled.
      await page.evaluate(async () => {
        (await import('./js/state.js')).settings.markOverAudio = false;
        window.markSounds = 0;
      });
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
    check('a slow start gets a grace period', await page.evaluate(() => window.reloads === 0));
    await page.waitForTimeout(7800);
    check('a frozen bookmark recovers once', await page.evaluate(async () => {
      const { audio } = await import('./js/ui/dom.js');
      return window.reloads === 1 && !audio.paused && audio.readyState >= 3;
    }));
    await page.evaluate(async () => {
      delete document.visibilityState;
      (await import('./js/state.js')).settings.markOverAudio = true;
      const { audio } = await import('./js/ui/dom.js');
      window.restarts = 0;
      audio.addEventListener('pause', () => { window.restarts++; delete audio.currentTime; }, { once: true });
    });
    const seeksBeforeMark = await page.evaluate(() => window.seeks);
    await page.click('#markBtn');
    check('foreground bookmark requests a cue', await page.evaluate(() => window.markSounds) === (ios ? 1 : 3));
    await page.waitForTimeout(2500);
    check('foreground bookmark leaves the playhead alone', await page.evaluate(() => window.seeks) === seeksBeforeMark);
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
      (await import('./js/state.js')).settings.markOverAudio = true;
      window.holdInBrowser = true;
      const { addMark } = await import('./js/marks.js');
      addMark();
      await new Promise(resolve => setTimeout(resolve, 100));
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
      check('iOS listener can disable the cue', await page.evaluate(async () => {
        const { confirmBookmark, cur } = await import('./js/player.js');
        const { audio, bookPaused } = await import('./js/ui/dom.js');
        const count = window.markSounds;
        confirmBookmark();
        return !bookPaused() && window.markSounds === count && audio.src === cur.audioUrl;
      }));
    }
    done(page);
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
