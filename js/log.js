// Diagnostics: a rolling log of button presses and player events, and crash breadcrumbs.

import { NS } from './state.js';
import { CHANNEL } from './version.js';
import { bookPaused } from './ui/dom.js';

// A short rolling record of button presses and player events, kept on the
// device and copyable from Settings, for working out problems after the fact.
const LOGKEY = 'borkmark.' + NS + 'log';
export let logLines = [];
try { logLines = JSON.parse(localStorage.getItem(LOGKEY)) || []; } catch (e) {}
// Written to storage in batches: a burst of player events costs one write.
// Flushed straight away when the page is hidden, which is when iOS may end it.
let logTimer = null;
export function flushLog() {
  clearTimeout(logTimer); logTimer = null;
  try { localStorage.setItem(LOGKEY, JSON.stringify(logLines)); } catch (e) {}
}
export function log(msg) {
  const d = new Date();
  const stamp = d.toLocaleTimeString([], { hour12: false }) + '.' + String(d.getMilliseconds()).padStart(3, '0');
  logLines.push(stamp + (document.visibilityState === 'hidden' ? ' [bg] ' : ' ') + msg);
  if (logLines.length > 300) logLines = logLines.slice(-300);
  // (while hidden too, at most once a second: every line used to be written at once there, the whole
  // log each time, many times a second while listening; the page being hidden is itself flushed below)
  if (!logTimer) logTimer = setTimeout(flushLog, 1000);
}
window.addEventListener('pagehide', flushLog);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushLog(); });
// Extra detail (sizes, timings, steps) for working out problems. Only the
// development and local copies record it, so the released log stays short.
export const detail = CHANNEL === 'release' ? () => {} : (msg) => log('· ' + msg);
export const mb = (bytes) => (bytes / 1048576).toFixed(1) + ' MB';
log('--- app opened' + ((window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true) ? ' (home screen)' : ' (browser)'));
// ---------- a page that stopped running ----------
// iOS freezes a hidden Home Screen app that plays nothing: no timer runs, and work in hand waits
// until the app is back (naming chapters, 2026-12-08). Seen in the log only as a gap, so a clock
// that ticks every 2 s says when a tick came much later than that.
let tickAt = Date.now(), tickHidden = false;
setInterval(() => {
  const now = Date.now(), gap = now - tickAt;
  if (gap > 6000) detail('page was frozen for ' + Math.round(gap / 1000) + ' s' + (tickHidden ? ', while hidden' : ''));
  tickAt = now; tickHidden = document.visibilityState === 'hidden';
}, 2000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') tickHidden = true; });

// ---------- how the last session ended ----------
// A page that closes normally says goodbye (pagehide). One that iOS ends does
// not, and from the log alone those launches all look alike. So each session
// keeps a note of whether it is on screen, and the next launch reads it: ended
// in the background is iOS making room (or the app being swiped away), which
// is ordinary; ended while on screen is a crash.
const OPEN = 'borkmark.' + NS + 'open', LEFT = 'borkmark.' + NS + 'left';
// The app is about to reload itself (an update): the next launch says why, and requests cut off by
// the reload meanwhile aren't taken for a network that didn't answer.
let goingAway = false;
export const leavingNow = () => goingAway;
export function leaving(why) {
  goingAway = true;
  try { localStorage.setItem(LEFT, why); } catch (e) { /* the next launch just won't know */ }
}
try {
  const was = localStorage.getItem(OPEN), left = localStorage.getItem(LEFT);
  localStorage.removeItem(LEFT);
  if (left) log('reopened ' + left);   // the app left on purpose (leaving), whatever the note says
  else if (was) log('the last session was ended ' + (was === 'hidden' ? 'in the background (by iOS, or swiped away)' : 'while on screen: a crash'));
  const note = () => localStorage.setItem(OPEN, document.visibilityState === 'hidden' ? 'hidden' : 'shown');
  note();
  document.addEventListener('visibilitychange', note);
  // A page kept whole while away (back/forward) carries on when it returns.
  window.addEventListener('pageshow', note);
  window.addEventListener('pagehide', () => localStorage.removeItem(OPEN));
} catch (e) { /* storage unavailable */ }

// ---------- crash breadcrumbs ----------
// iOS kills a page that uses too much memory without any error we can catch.
// Noting the current heavy step lets the next launch say what was going on,
// and stops it from walking straight back into the same crash.
const CRUMB = 'borkmark.' + NS + 'crumb';
export let lastCrash = null;
try { lastCrash = JSON.parse(localStorage.getItem(CRUMB)); } catch (e) {}
export function crumb(stage) {
  if (stage) log('work: ' + stage);
  try {
    if (stage) localStorage.setItem(CRUMB, JSON.stringify({ stage, t: Date.now(), playing: !bookPaused() }));
    else localStorage.removeItem(CRUMB);
  } catch (e) {}
  // Heavy steps are when iOS ends the app, so the log is written out now
  // rather than in the next batch, which a crash would lose.
  flushLog();
}
crumb(null);
// Leaving the page normally (closing it, or reloading for an update) is not a
// crash, even partway through a step: the page gets to say goodbye. Only an
// ending without that, such as iOS stopping the app for memory, leaves the
// note for the next launch.
window.addEventListener('pagehide', () => crumb(null));
