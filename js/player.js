// The player: the open book (`cur`), playback, the clock and scrubber, the skip and track
// buttons, the speed and chapter lists, and the lock screen controls.

import { openAudio } from './audio/container.js';
import { loadBookText, loadPageScan } from './book-files.js';
import { loadExtras } from './extras.js';
import { forgetTrackPosition, renderFigTab, resetFigureTracking, showPendingFigure, trackFigures } from './figures.js';
import { renderInfo } from './info.js';
import { noteJump, renderJump } from './jumps.js';
import { detail, log, mb } from './log.js';
import { addMark, renderMarks } from './marks.js';
import { runQueue } from './queue.js';
import { afterMotion, renderMini, showPlayer } from './screens.js';
import { loadShared } from './shared.js';
import { checkSleep, setSleep, sleep } from './sleep.js';
import { bookmarkCue, onIOS, onToneEnd, primeSounds, silenceUrl, sound } from './sounds.js';
import { setQueueStatus } from './speech.js';
import { save, settings, state } from './state.js';
import { stored } from './storage.js';
import { $, audio, bookPaused, bookTime, el, fillRange, fmt, holding, setCuePlaying, setAttr, setHeld, setPlacing, setText, toast } from './ui/dom.js';
import { setScroll } from './ui/marquee.js';
import { outline } from './sources/extras.js';
import { busyWhile } from './ui/busy.js';
import { closeSheet } from './ui/sheets.js';
import { renderSearchTab } from './search.js';
import { coverUrl, hueOf } from './library.js';

// ---------- player ----------
// iOS gives .m4b files no usable MIME type, and Safari won't play a blob
// without one, so label the blob from its first bytes.
async function playable(f) {
  const h = new Uint8Array(await f.slice(0, 12).arrayBuffer());
  if (String.fromCharCode(...h.subarray(4, 8)) === 'ftyp') return f.slice(0, f.size, 'audio/mp4');
  if ((h[0] === 0x49 && h[1] === 0x44 && h[2] === 0x33) || (h[0] === 0xff && (h[1] & 0xe0) === 0xe0)) return f.slice(0, f.size, 'audio/mpeg');
  return f;
}

export let cur = null;   // { book, source, text, audioUrl, coverUrl }
let scrubbing = false;

const chaptersOf = (b) => (b.chapters && b.chapters.length ? b.chapters : [{ start: 0, title: '' }]);
// Where each of the given audio chapters (by index; all of them by default)
// sits in the book: see outline. Lists show a part's name above its chapters
// when the part is `missing` from the list itself.
export function chapterOutline(b, indexes) {
  const ch = chaptersOf(b), which = indexes || ch.map((_, i) => i);
  return outline(which.map((i) => ch[i].title), cur && cur.book === b ? cur.meta.toc : [], true);
}
export function chapterAt(b, t) {
  const ch = chaptersOf(b);
  let i = 0;
  while (i + 1 < ch.length && ch[i + 1].start <= t + 0.25) i++;
  return { i, start: ch[i].start, end: i + 1 < ch.length ? ch[i + 1].start : b.duration, title: ch[i].title, count: ch.length };
}

// The tab bar's click guard: a greyed-out tab shows its hint and goes no further.
$('tabbar').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-hint]');
  if (!btn) return;
  e.stopImmediatePropagation();
  toast(btn.dataset.hint);
}, true);

// Opening a book is in two parts. prepareBook does the slow steps (finding
// the audio file, the cover, decoding it) and resolves to show(), which swaps
// the screen to the player at once, so the opening animation (openPlayer)
// starts with everything ready.
export async function openBook(id) {
  const show = await prepareBook(id);
  if (show) show();
}
export async function prepareBook(id) {
  const book = state.books.find((b) => b.id === id);
  if (!book) return null;
  if (cur && cur.book === book) return showPlayer;   // already loaded, maybe playing
  const file = await stored(id, 'audio');
  if (!file) { toast('Audio not on this device', 'warn'); return null; }
  const blob = await playable(file);
  // The cover, at the same address the library shows it at (see coverUrl),
  // decoded now so the player has it drawn from its first frame.
  const coverAt = await coverUrl(book);
  if (coverAt) { const img = new Image(); img.src = coverAt; try { await img.decode(); } catch (e) { /* show what there is */ } }
  return () => showBook(book, file, blob, coverAt);
}
function showBook(book, file, blob, coverAt) {
  closeBook();
  settings.openBook = book.id; save(true);   // opened again, paused, when the app next opens (app.js)
  cur = { book, source: null, text: null, meta: { toc: [], pages: [], figures: [] }, pageSrc: null, audioUrl: null, coverUrl: coverAt, openedAt: Date.now() };
  detail('opening ' + book.title + ': audio ' + mb(file.size));
  if (coverAt) $('cover').src = coverAt; else $('cover').removeAttribute('src');
  for (const img of [$('cover'), $('miniCover'), $('coverBorky')]) img.style.setProperty('--hue', hueOf(book));
  showPlayer();
  renderJump();
  setScroll($('title'), book.title);
  $('author').textContent = book.author;
  $('playerError').hidden = true;
  renderInfo();
  renderSpeed();
  cur.audioUrl = URL.createObjectURL(blob);
  loadBook();
  renderTime(book.position || 0);
  renderMarks(); setMediaSession(); renderFigTab(); renderSearchTab();

  // The rest is heavy (the text's word index, the audio's index) and can wait
  // until the player has finished sliding in.
  const mine = cur;
  afterMotion(() => {
    if (cur !== mine) return;
    busyWhile('Reading audio', openAudio(file, null, () => stored(book.id, 'audio'))).then((s) => { if (cur === mine) { mine.source = s; runQueue(); } })
      .catch((e) => { if (cur === mine) setQueueStatus('Cannot read this audio for quotes: ' + e.message); });
    if (book.hasText) busyWhile('Loading text', loadBookText(mine));
    if (book.pageSrcName) busyWhile('Loading pages', loadPageScan(mine));
    if (book.hasExtras) loadExtras(mine);
    if (book.drive) loadShared(mine);
  });
}

export function closeBook() {
  if (!cur) return;
  setSleep(null);
  resetFigureTracking();
  wantPlaying = false; clearTimeout(playCheck); playCheck = null;
  const at = bookTime();
  cancelCue(); endHold(); setPlacing(null);
  audio.pause();
  cur.book.position = at || cur.book.position || 0;
  save(true);
  audio.removeAttribute('src'); audio.load();
  if (cur.audioUrl) URL.revokeObjectURL(cur.audioUrl);
  cur = null;
  renderMini();
}

audio.addEventListener('loadedmetadata', () => {
  if (cur && holding()) { holdPlace(); audio.playbackRate = HOLD_RATE; updatePositionState(); return; }   // the silent track: to the book's place, slowed
  if (!cur) return;
  const p = cur.book.position || 0;
  if (p > 0 && p < audio.duration - 1) audio.currentTime = p;
  setPlacing(null);
  updatePositionState();
});
// The book into its player; `loadedmetadata` above puts it at its place. Until then `bookTime` is
// that place, not the player's 0:00: a pause in that moment (a watch's pause pressed twice) once
// held the book at 0:00 and sent it back to its start (2026-12-14).
function loadBook() {
  setPlacing(cur.book.position || 0);
  audio.src = cur.audioUrl; audio.playbackRate = cur.book.speed || 1;
}
audio.addEventListener('timeupdate', () => {
  if (!cur || holding() || audio.readyState < 1) return;
  cur.book.position = audio.currentTime;
  cur.book.posWhen = Date.now();   // when the place last moved here: a later one from this reader's other device is taken (shared.js)
  save();
  if (!scrubbing) renderTime(audio.currentTime);
  if (!$('mini').hidden) renderMini();
  if (sleep && sleep.end != null) checkSleep();
  trackFigures();
  if (bar.chapter >= 0 && chapterAt(cur.book, audio.currentTime).i !== bar.chapter) updatePositionState();   // into another chapter: the lock screen's bar starts again
});
audio.addEventListener('error', () => {
  // Unloading the previous book can raise a stray error; only a real one for this book counts.
  if (!cur || !audio.error || audio.getAttribute('src') !== cur.audioUrl) return;
  const e = audio.error;
  log('book playback error ' + e.code + ': ' + (e.message || 'no details'));
  $('playerError').hidden = false;
  $('playerError').textContent = 'This file cannot be played here (code ' + (e ? e.code : '?') + (e && e.message ? ': ' + e.message : '') + ').';
  toast('Can’t play this file here', 'warn');
});
const PLAY = 'M8 5v14l11-7z', PAUSE = 'M7 5h4v14H7zM13 5h4v14h-4z';
function syncPlayState() {
  const playing = !bookPaused();
  $('playIcon').setAttribute('d', playing ? PAUSE : PLAY);
  $('playBtn').setAttribute('aria-label', playing ? 'Pause' : 'Play');
  $('miniPlayIcon').setAttribute('d', playing ? PAUSE : PLAY);
  $('miniPlay').setAttribute('aria-label', playing ? 'Pause' : 'Play');
  if ('mediaSession' in navigator) navigator.mediaSession.playbackState = playing ? 'playing' : 'paused';
  // …and the place again, which has the lock screen drawn afresh: with the silent loop running it
  // has kept the wrong button after a press (seen on an iPhone, 2026-11-30).
  updatePositionState();
  if (!playing && cur) save(true);
}
audio.addEventListener('play', syncPlayState);
// iOS has started a paused book by itself as the app came back on screen (seen 2026-11-30, a few
// milliseconds after "page visible", with the silent loop running). Everything that plays goes
// through play(), so a start nobody asked for is paused again.
audio.addEventListener('play', () => { if (cur && !wantPlaying && !holding()) { log('playing without being asked: paused again'); audio.pause(); } });
audio.addEventListener('pause', syncPlayState);
// After every start, the lock screen is sent everything again: the switch between the book and the
// silence (at a pause, and at play) passes through an empty player, and iOS could draw the lock
// screen then and not again, showing "paused" while the book played or the other way about (an
// iPhone, 2026-12-01). Sending it again is what set it right after a tone (`onToneEnd`).
audio.addEventListener('playing', () => { setTimeout(() => { if (cur) { detail('playing: lock screen sent the book again'); setMediaSession(); } }, 250); });
audio.addEventListener('ratechange', () => { if (!holding()) updatePositionState(); });
audio.addEventListener('seeked', () => { if (!holding()) { updatePositionState(); forgetTrackPosition(); } });
document.addEventListener('visibilitychange', () => {
  log('page ' + document.visibilityState);
  showPendingFigure();
  if (document.visibilityState === 'visible' && wantPlaying && cur && !cue) {
    // Share the startup check so opening the app can't race a pending recovery.
    if (playCheck == null && !audio.ended) {
      playingFrom = audio.currentTime;
      checkPlayback(0);
    }
  }
  if (document.visibilityState === 'hidden') { if (cur) save(true); }
  runQueue();
});

// Whole-book progress: a pie, the percentage, and the listening time left at
// the current speed.
function renderOverall(t) {
  const b = cur.book, frac = Math.max(0, Math.min(1, t / (b.duration || 1)));
  const left = Math.max(0, b.duration - t) / (b.speed || 1);
  const mins = Math.round(left / 60), h = Math.floor(mins / 60), m = mins % 60;   // whole minutes first, so 59.6 min is 1h 0m, not 0h 60m
  const leftText = left < 30 ? 'finished' : (h ? h + 'h ' : '') + (mins ? m + 'm' : '<1m') + ' left';
  const pie = $('pie'), p = (frac * 100).toFixed(1);
  if (pie.style.getPropertyValue('--p') !== p) pie.style.setProperty('--p', p);
  setText($('overallText'), Math.floor(frac * 100) + '% · ' + leftText);
  setAttr($('overall'), 'aria-label', Math.floor(frac * 100) + ' percent of the book, ' + leftText);
}

export function renderTime(t) {
  const b = cur.book, c = chapterAt(b, t);
  const label = c.count > 1 ? c.title : 'Whole book';
  setScroll($('chapterText'), label);
  if ($('chapterBtn').disabled !== (c.count <= 1)) $('chapterBtn').disabled = c.count <= 1;
  // The slider moves in whole seconds, so it is only touched when that changes.
  const s = $('scrub'), min = String(Math.floor(c.start)), max = String(Math.max(Math.floor(c.start) + 1, Math.ceil(c.end)));
  if (s.min !== min || s.max !== max || s.value !== String(Math.round(t))) { s.min = min; s.max = max; s.value = t; fillRange(s); }
  setText($('elapsed'), fmt(t - c.start));
  setText($('remaining'), '−' + fmt(c.end - t));
  renderOverall(t);
}
// quiet: not noted in the jump list (jumps.js): going back along that list itself.
export function seek(t, quiet) {
  if (!cur) return;
  t = Math.max(0, Math.min(cur.book.duration - 0.5, t));
  if (cue) finishCue(cue);
  if (!quiet) noteJump(bookTime(), t);
  cur.book.position = t;
  cur.book.posWhen = Date.now();
  if (holding()) { setHeld(t); holdRespan(); updatePositionState(); forgetTrackPosition(); }   // the player has the silent track: the place is kept for when the book is back
  else { if (audio.readyState < 1) setPlacing(t); try { audio.currentTime = t; } catch (e) {} }   // still loading: `loadedmetadata` takes the new place
  // Explicit jumps resume the reader. The audio element also seeks internally when restoring a hold.
  document.dispatchEvent(new CustomEvent('bookseek'));
  renderTime(t);
}
$('scrub').addEventListener('input', () => {
  scrubbing = true;
  const t = Number($('scrub').value), c = chapterAt(cur.book, bookTime());
  setText($('elapsed'), fmt(t - c.start));
  setText($('remaining'), '−' + fmt(c.end - t));
  renderOverall(t);
});
$('scrub').addEventListener('change', () => { scrubbing = false; seek(Number($('scrub').value)); });

// Starts playback, and checks a few seconds later that audio is really
// moving. Safari can report "playing" while nothing comes out. `tries` counts the attempts.
let wantPlaying = false, playCheck = null;
// Where the book was at its last `playing` (or seek): it is moving once it has gone past that.
// Not the place at the call: after a hold the book's place is set as it loads, which looked
// like movement and hid a book that never started (an iPhone, 2026-12-08).
let playingFrom = null;
audio.addEventListener('playing', () => { if (!holding()) playingFrom = audio.currentTime; });
audio.addEventListener('seeked', () => { if (!holding() && playingFrom != null) playingFrom = audio.currentTime; });
const bookMoving = () => !audio.paused && playingFrom != null && audio.currentTime > playingFrom;
export function play(tries = 0) {
  if (!cur || cue) return;
  wantPlaying = true;
  // A repeated lock-screen Play need not fire another playing event.
  playingFrom = !bookPaused() && audio.readyState >= 3 ? audio.currentTime : null;
  if (holding()) {   // the book goes back into its player; `loadedmetadata` above finds the place
    cur.book.position = bookTime();
    endHold();
    if (audio.getAttribute('src') !== cur.audioUrl) loadBook();   // still there if the silence had not begun
    log('hold: off, the book is back at ' + fmt(cur.book.position));
  }
  primeSounds();
  const p = audio.play();
  // An AbortError is a play overtaken by a pause or a new load: nothing to tell.
  if (p) p.catch((e) => { log('play() refused: ' + e.name + ': ' + e.message); if (!tries && wantPlaying && e.name !== 'AbortError') toast('Couldn’t start playing', 'warn'); });
  checkPlayback(tries);
}
// iOS can interrupt Web Audio while locked. Keep the book loaded and
// let the native cue take a short turn. Only pause once the cue starts,
// and request narration again during its silent tail, before stopping it.
let cue = null;
function cancelCue() {
  if (!cue) return;
  clearTimeout(cue.timer);
  cue.player.pause();
  cue = null;
  setCuePlaying(false);
}
function finishCue(active) {
  if (active !== cue) return;
  clearTimeout(active.timer);
  cue = null;
  setCuePlaying(false);
  if (wantPlaying && cur && !audio.ended) {
    if (active.started || audio.paused) play();
    watchBookmark();
  }
  active.player.pause();
  if (cur) setMediaSession();
}
export function confirmBookmark() {
  if (!cur || cue) return;
  if (!onIOS || bookPaused()) { watchBookmark(); sound('mark'); return; }
  const active = wantPlaying && bookmarkCue();
  if (!active) { watchBookmark(); return; }
  clearTimeout(playCheck); playCheck = null;
  cue = active;
  active.timer = setTimeout(() => finishCue(active), 2500);
  active.player.play().then(() => {
    if (cue !== active) return;
    if (audio.ended || active.player.paused) { finishCue(active); return; }
    active.started = true;
    setCuePlaying(true);
    audio.pause();
    detail('bookmark sound: book kept at ' + fmt(bookTime()));
    clearTimeout(active.timer);
    active.timer = setTimeout(() => finishCue(active), Math.max(0, active.ms - active.player.currentTime * 1000));
  }, e => {
    if (cue !== active) return;
    log('bookmark sound refused: ' + e.name);
    finishCue(active);
  });
}
// Check through the first seconds of transcription. A healthy first tick
// doesn't rule out a later freeze. Never start playback for a paused mark.
function watchBookmark() {
  if (!wantPlaying || bookPaused() || audio.ended) return;
  playingFrom = audio.currentTime;
  checkPlayback(0, 6);
}
function checkPlayback(tries, samples = 0) {
  clearTimeout(playCheck);
  function check(grace) {
    playCheck = null;
    if (!cur || !wantPlaying || holding() || audio.ended) return;
    if (samples) {
      detail('after bookmark: ' + audio.currentTime.toFixed(2) + ' s, ready ' + audio.readyState
        + (audio.paused ? ', paused' : '') + (audio.seeking ? ', seeking' : '')
        + (audio.muted ? ', muted' : '') + ', volume ' + audio.volume
        + (navigator.audioSession ? ', audio session ' + navigator.audioSession.state : ''));
      // An OS interruption may have paused the player independently.
      if (audio.paused) return;
    }
    if (bookMoving()) {
      if (samples > 1) {
        samples--;
        playingFrom = audio.currentTime;
        playCheck = setTimeout(() => check(true), 2000);
      }
      return;
    }
    // A late playing/seeked event can arrive just before the first check.
    // Give it another observation interval before disturbing the decoder.
    if (grace && !audio.paused && !audio.error) {
      playCheck = setTimeout(() => check(false), 2500);
      return;
    }
    log('playback is not moving (paused=' + audio.paused + ', readyState=' + audio.readyState + ', networkState=' + audio.networkState
      + ', error=' + (audio.error ? audio.error.code : 'none') + ')');
    const locked = document.visibilityState === 'hidden';
    if (!tries && (!locked || audio.readyState >= 3)) {
      // A buffered book can restart in place without another load or seek.
      log('restarting stuck playback');
      audio.pause();
      play(1);
    } else if (locked && tries < 2) {
      // Only one fresh load. Repeated loads abort Safari's pending play().
      log('locked and not playing: the book loaded again');
      loadBook();
      play(2);
    } else if (locked) {
      log('locked and the book would not start: paused again');
      pause();
      if (audio.paused) syncPlayState();
    }
  }
  playCheck = setTimeout(() => check(true), 2000);
}
export function pause() {
  const duringCue = !!cue;
  wantPlaying = false;
  cancelCue();
  clearTimeout(playCheck); playCheck = null;
  if (holding()) return;
  if (cur && (duringCue || !audio.paused) && holds()) { hold(); return; }
  audio.pause();
  if (duringCue) syncPlayState();
}
// ---------- a pause that keeps the player going ----------
// In the Home Screen app, iOS will not let the app start audio from the lock screen once it has
// been silent for a while: play reports "playing" and nothing is heard until the app is opened.
// So at a pause the book's own player is not paused but given silence to play, and at play the
// book is put back (after ajaxsys/pwa-audio-player). iOS then never sees the app stop playing.
// It is one player, not two, because the lock screen is drawn from one of the page's players and
// reads the place and the length from that player itself: a second one put its own there (see
// "The lock screen" in CLAUDE.md). So the silence is a track as long as the book (`silenceUrl`),
// put at the book's place and played as slowly as a player goes, and set back there now and then.
// While it lasts, `bookTime` and `bookPaused` (js/ui/dom.js) answer for the book, and the
// player's own events are the silence's and are ignored. After settings.holdFor minutes (0: until
// the book is closed) the book is put back, paused: the silence costs about what playing does.
const homeScreen = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const holds = () => settings.holdOn !== false && (homeScreen || window.holdInBrowser === true);   // the tests set holdInBrowser
const HOLD_RATE = 0.0625;
const holdMinutes = () => (Number.isFinite(settings.holdFor) && settings.holdFor >= 0 ? settings.holdFor : 60);
let holdTimer = null, holdTick = null;
// The silence spans what the lock screen's bar spans (`barSpan`): the whole book, or the chapter,
// at the same place in it, since iOS reads the length and place from the player itself. A silence
// as long as the book had the bar show the whole book for a moment at each pause, with the bar set
// to the chapter (an iPhone, 2026-12-02).
let holdSpan = { start: 0, length: 0 };
function holdPlace() {
  const at = Math.max(0, Math.min(holdSpan.length - 0.5, bookTime() - holdSpan.start));
  if (audio.readyState < 1 || Math.abs(audio.currentTime - at) < 0.3) return;
  try { audio.currentTime = at; } catch (e) {}
}
// The book's place has moved into another span (a skip during a pause, or the bar's setting changed).
function holdRespan() {
  const s = barSpan(bookTime());
  if (s.start !== holdSpan.start || Math.abs(s.length - holdSpan.length) > 0.5) startSilence(); else holdPlace();
}
// Should the silence run out (a pause in the last moment of a chapter), it starts again at its end.
audio.addEventListener('ended', () => { if (cur && holding()) { holdPlace(); const p = audio.play(); if (p) p.catch(() => {}); } });
function hold() {
  setHeld(bookTime());
  setPlacing(null);
  cur.book.position = bookTime();
  // Changing the source of a playing player lets a short glitch through at each pause. Tried against
  // it on an iPhone (2026-12-01) and dropped: pausing first (with the phone locked, iOS then would
  // not start the silence, and play was lost); muting across the swap (unmuting the silence had the
  // lock screen show "playing" again); keeping the silence muted (iOS paused it once the app was
  // hidden, and the app was let go).
  // A real pause first, and the silence a moment later, was tried too (2026-12-01): after 1 s the
  // silence started and the lock screen went back to "playing"; after 3 s iOS would not start it.
  startSilence();
  clearTimeout(holdTimer); if (holdMinutes()) holdTimer = setTimeout(unhold, holdMinutes() * 60000);
  clearInterval(holdTick); holdTick = setInterval(holdPlace, 10000);   // 10 s of silence at this speed is 0.6 s
  syncPlayState(); save(true); setMediaSession();
}
function startSilence() {
  if (!holding() || !cur) return;
  holdSpan = barSpan(bookTime());
  audio.loop = false; audio.src = silenceUrl(holdSpan.length);
  const p = audio.play();
  if (p) p.then(() => log('hold: on, the book kept at ' + fmt(bookTime())), (e) => { log('hold refused: ' + e.name); unhold(); });
  // A start that hangs says nothing by itself (it did, with the phone locked): said here.
  setTimeout(() => { if (holding() && audio.getAttribute('src') !== cur.audioUrl && (audio.paused || audio.readyState < 3)) log('hold: the silence has not started (paused=' + audio.paused + ', ready ' + audio.readyState + ')'); }, 3000);
}
function endHold() { clearTimeout(holdTimer); clearInterval(holdTick); setHeld(null); }
// The book goes back into its player, paused, when the time chosen for a pause has run out.
function unhold() {
  if (!holding() || !cur) return;
  cur.book.position = bookTime();
  endHold();
  audio.pause();
  if (audio.getAttribute('src') !== cur.audioUrl) loadBook();
  log('hold: off, paused at ' + fmt(cur.book.position));
  syncPlayState(); setMediaSession();
}
$('playBtn').addEventListener('click', () => {
  log('screen: ' + (bookPaused() ? 'play' : 'pause'));
  if (bookPaused()) play(); else pause();
});
for (const ev of ['play', 'playing', 'pause', 'waiting', 'stalled', 'ended', 'error', 'emptied', 'loadedmetadata']) {
  audio.addEventListener(ev, () => log('audio: ' + ev + ' at ' + fmt(audio.currentTime) + ' (ready ' + audio.readyState + ')'));
}
$('backward').addEventListener('click', () => seek(bookTime() - settings.skipBack));
$('forward').addEventListener('click', () => seek(bookTime() + settings.skipFwd));

// Runs whatever a track button is set to do.
function runAction(cfg) {
  if (!cur) return;
  const t = bookTime(), c = chapterAt(cur.book, t), ch = chaptersOf(cur.book);
  switch (cfg.action) {
    case 'mark': addMark(); break;
    case 'fwd': seek(t + cfg.secs); sound('fwd'); break;
    case 'back': seek(t - cfg.secs); sound('back'); break;
    case 'nextChapter': if (c.i + 1 < ch.length) seek(ch[c.i + 1].start); break;
    // Like a music player: first press returns to the chapter start.
    case 'prevChapter': seek(t - c.start > 3 || c.i === 0 ? c.start : ch[c.i - 1].start); break;
  }
}
// Playback speed. Choosing one is the phone's speed sheet or the desk's menu (js/phone/menus.js, js/desk/menus.js).
export const SPEEDS = [0.8, 1, 1.1, 1.25, 1.5, 1.75, 2];
export function setSpeed(v) {
  if (!cur) return;
  cur.book.speed = v; audio.playbackRate = v;
  save(true); renderSpeed(); renderOverall(bookTime() || cur.book.position || 0);
}
function renderSpeed() {
  const v = (cur && cur.book.speed) || 1;
  $('speedLabel').textContent = v + '×';
  $('speedBtn').setAttribute('aria-label', 'Playback speed, ' + v + ' times');
  $('speedBtn').classList.toggle('on', v !== 1);
}

// chapters
$('chapterBtn').addEventListener('click', () => {
  const b = cur.book, now = chapterAt(b, bookTime()).i, ol = $('chapList');
  ol.textContent = '';
  let current = null;
  const places = chapterOutline(b);
  ol.classList.toggle('nested', places.some((o) => o.depth > 0));
  chaptersOf(b).forEach((ch, i) => {
    const btn = el('button');
    btn.append(el('span', '', ch.title), el('span', '', fmt(ch.start)));
    if (i === now) { btn.setAttribute('aria-current', 'true'); current = btn; }
    btn.addEventListener('click', () => { seek(ch.start); closeSheet($('chapDlg')); });
    if (places[i].missing) ol.append(el('li', 'parthead', places[i].parent));
    const li = el('li', places[i].depth ? 'sub' : ''); li.append(btn); ol.append(li);
  });
  $('chapDlg').showModal();
  if (current) current.scrollIntoView({ block: 'center' });
});
$('chapClose').addEventListener('click', () => closeSheet($('chapDlg')));

// ---------- lock screen, headphone and watch buttons ----------
export function setMediaSession() {
  if (!('mediaSession' in navigator) || !cur) return;
  const ms = navigator.mediaSession, b = cur.book;
  if (window.MediaMetadata) {
    ms.metadata = new MediaMetadata({
      // During a pause the lock screen's button can show "pause" (see "The lock screen" in
      // CLAUDE.md), so the title says the book is paused.
      title: (holding() ? 'Paused · ' : '') + b.title, artist: b.author, album: 'BorkMark',
      artwork: cur.coverUrl ? [{ src: cur.coverUrl, sizes: '512x512' }] : [],
    });
  }
  const on = (action, fn) => { try { ms.setActionHandler(action, fn); } catch (e) { if (fn) log('lock screen: ' + action + ' refused (' + e.name + ')'); } };
  on('play', () => { log('button: play'); play(); });
  on('pause', () => {
    // During a pause the player plays silence, and iOS can show "pause" while the book is
    // paused; pressing it then means play.
    if (bookPaused() && holding()) { log('button: pause (book already paused, so play)'); play(); return; }
    log('button: pause'); pause();
  });
  // With seek handlers set, the lock screen shows skip buttons, while a watch
  // or headset still sends next / previous.
  on('seekbackward', settings.lockSeek ? () => { log('button: skip back'); seek(bookTime() - settings.skipBack); sound('back'); } : null);
  on('seekforward', settings.lockSeek ? () => { log('button: skip forward'); seek(bookTime() + settings.skipFwd); sound('fwd'); } : null);
  // Dragging the lock screen's progress bar.
  on('seekto', (d) => { if (d.seekTime == null) return; const t = bar.start + d.seekTime; log('button: seek to ' + fmt(t)); seek(t); });
  on('nexttrack', settings.next.action === 'none' ? null : () => { log('button: next track -> ' + settings.next.action); runAction(settings.next); });
  on('previoustrack', settings.prev.action === 'none' ? null : () => { log('button: previous track -> ' + settings.prev.action); runAction(settings.prev); });
  if (holding() && !holds()) unhold();   // switched off during a pause
  else if (holding()) holdRespan();   // the bar's setting may have changed
  updatePositionState();
}
// What the lock screen's progress bar spans: the whole book, or (settings.lockBar) the chapter
// being played, when the book has more than one. `bar` is where the bar starts in the book and
// which chapter it shows (-1: the whole book).
const bar = { start: 0, chapter: -1 };
// A tone has ended, and the lock screen may now be drawn from its player: everything it is shown
// is sent again, so that iOS chooses afresh (see sounds.js). Logged in the dev copy, to compare
// with what the lock screen showed.
onToneEnd(() => { if (!cur) return; detail('tone ended: lock screen sent the book again'); setMediaSession(); });
// The stretch of the book the lock screen's bar spans at the book's place `t`.
function barSpan(t) {
  const whole = cur.book.duration || audio.duration, c = chapterAt(cur.book, Math.min(t, whole)), byChapter = settings.lockBar === 'chapter' && c.count > 1;
  return byChapter ? { start: c.start, length: Math.min(c.end, whole) - c.start, chapter: c.i } : { start: 0, length: whole, chapter: -1 };
}
function updatePositionState() {
  if (!('mediaSession' in navigator) || !navigator.mediaSession.setPositionState) return;
  const whole = cur && holding() ? cur.book.duration : audio.duration;   // during a hold the player's own length is the silent track's
  if (!cur || !isFinite(whole) || !whole) return;
  const t = Math.min(bookTime(), whole), { start, length, chapter } = barSpan(t), byChapter = chapter >= 0;
  if (!(length > 0)) return;
  detail('lock screen told: ' + fmt(t - start) + ' of ' + fmt(length) + (bookPaused() ? ', paused' : ', playing'));
  bar.start = start; bar.chapter = byChapter ? chapter : -1;
  try {
    navigator.mediaSession.setPositionState({ duration: length, playbackRate: holding() ? audio.playbackRate : audio.playbackRate || 1, position: Math.max(0, Math.min(length, t - start)) });
  } catch (e) {}
}
