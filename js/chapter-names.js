// Naming the audio's chapters from the book's contents, by listening to the start of each.

import { busyWhile } from './ui/busy.js';
import { transcribeAround } from './audio/listen.js';
import { probing } from './figures.js';
import { renderInfo, setChapStatus } from './info.js';
import { crumb, lastCrash, log } from './log.js';
import { renderMarks } from './marks.js';
import { cur, renderTime } from './player.js';
import { queueBusy, runQueue } from './queue.js';
import { modelState, transcribe, warmModel } from './speech.js';
import { byWords, canWork, save } from './state.js';
import { entryAt, findInBook } from './text/book.js';
import { bookTime, fmt } from './ui/dom.js';

export const keepAudioChapters = (b) => { if (!b.audioChapters) b.audioChapters = b.chapters.map((c) => ({ start: c.start, title: c.title })); };
export function chaptersChanged() {
  save(true); renderInfo();
  renderTime(bookTime() || cur.book.position || 0); renderMarks();
}

// Names chapters from the book's contents list. The audio file knows when
// each chapter starts but often not what it is called; the EPUB knows the
// names but not the times. Listening to the first seconds of each chapter
// and finding those words in the text connects the two.
//
// It runs from the button in About this book, and once by itself for each
// book that has both chapters and a contents list (see autoNameChapters).
export let naming = false;   // listening to a chapter right now: other listening waits
let pass = null;             // the whole run through the chapters, while it lasts
export const namingChapters = () => !!pass;
const LISTEN = 25;        // seconds heard at the start of each chapter
const NEAR_START = 1500;  // characters: how close to a contents entry counts as its beginning
const CREDITS = [0, 35, 80];   // seconds further into the first chapter to try, past any opening credits
const AGAIN = [0, 30];         // …and into the others: a second listen when the first finds nothing
const PACE = 20;          // characters read aloud per second, at the most
const MORE = ' (continued)';   // a chapter of the audio that starts partway through a section of the book
const rest = (ms) => new Promise((r) => setTimeout(r, ms));

export function nameChapters() { return startPass(false); }
function startPass(auto) {
  if (pass || !cur || !cur.text || !cur.source) return pass;
  pass = run(auto).finally(() => { pass = null; renderInfo(); });   // the button is usable again
  renderInfo();   // …and not while this runs
  return pass;
}

// The automatic run: once per book, as soon as the book has chapters, a
// contents list, its text and audio loaded, and the speech model can be used.
// b.autoNaming is the next chapter to listen to, or 'done'. Progress is kept
// after each chapter, so a run cut short (the app closed, or put away) picks
// up where it stopped. Called whenever the bookmark queue finishes.
// It also waits until the book has been open a little while (SETTLE), so it
// doesn't start while opening or adding the book still has work in hand.
const SETTLE = 15000;
let settleTimer = null;
export function autoNameChapters() {
  if (pass || !cur || !cur.text || !cur.source || !canWork() || modelState === 'failed' || lastCrash) return;
  const b = cur.book;
  if (b.autoNaming === 'done' || (b.chapters || []).length < 2 || !cur.meta.toc.length) return;
  const wait = cur.openedAt + SETTLE - Date.now();
  if (wait > 0) { clearTimeout(settleTimer); settleTimer = setTimeout(autoNameChapters, wait); return; }
  startPass(true);
}

// The whole pass shows the background notice.
function run(auto) { return busyWhile('Naming chapters', namingPass(auto)); }
async function namingPass(auto) {
  const mine = cur, b = mine.book;
  const say = (msg) => { if (cur === mine) setChapStatus(msg); };
  let named = 0, parts = 0, kept = 0, lastAt = -1, from = auto ? Number(b.autoNaming) || 0 : 0, finished = false;   // lastAt: where the chapter before was found in the text
  if (auto) log('naming chapters from the contents' + (from ? ', from chapter ' + (from + 1) : ''));
  try {
    await warmModel();
    for (let i = from; ; i++) {
      if (cur !== mine) break;
      if (i >= b.chapters.length) { finished = true; break; }
      // Bookmarks come first: any waiting are handled between chapters.
      if (auto && b.marks.some((m) => m.status === 'pending')) await runQueue();
      while (cur === mine && (queueBusy || probing)) { say('Waiting for bookmarks to finish…'); await rest(500); }
      if (cur !== mine || (auto && !canWork())) break;   // put away: carries on when back
      const ch = b.chapters[i];
      if (ch.src !== 'you' && ch.src !== 'shared') {   // not ones named by hand, here or by whoever shared the book
        say((auto ? 'Naming chapters from the book’s contents: ' : 'Listening to the start of chapter ') + (i + 1) + ' of ' + b.chapters.length + '…');
        // The first chapter usually opens with the title and credits, which are
        // not in the book's text: listen further in before giving up on it. The
        // others get a second listen too, and each listen is logged.
        // A chapter heard partway through a section (the publisher's cut of a long one into two
        // tracks, 2026-12-08) is named after that section, “(continued)”: only after the first,
        // and only when found further on than the chapter before, so a mishearing that lands
        // elsewhere in the book names nothing.
        let title = null, within = null;
        for (const later of i === 0 ? CREDITS : AGAIN) {
          if (later && ch.start + LISTEN + later + LISTEN > (b.chapters[i + 1] ? b.chapters[i + 1].start : b.duration)) break;   // no further than the chapter runs
          let r;
          naming = true;
          try {
            r = await transcribeAround(mine.source, ch.start + LISTEN + later, LISTEN, 0, transcribe, (stage) => crumb(stage && 'naming chapters: ' + stage), byWords());
          } finally { naming = false; crumb(null); }
          if (cur !== mine) break;
          const loc = findInBook(mine.text, r.words, 0);
          const at = loc && mine.text.starts.length ? mine.text.starts[Math.min(loc.start, mine.text.starts.length - 1)] : null;
          const entry = at == null ? null : entryAt(mine.meta.toc, at + 200);
          // Heard later, the place found is further into the section by about that much reading.
          const fits = entry && at - entry.at <= NEAR_START + later * PACE;
          log('chapter ' + (i + 1) + ' at ' + fmt(ch.start + later) + ': ' + (r.words.length ? 'heard “' + r.words.slice(0, 6).join(' ') + '…”' : 'heard nothing') + ' → '
            + (!r.words.length ? 'nothing to look for' : at == null ? 'not found in the text' : !entry ? 'found before the contents begin'
              : fits ? entry.label : (at - entry.at) + ' characters into ' + entry.label + ', not its start'));
          if (fits) { title = entry.label; lastAt = at; break; }
          if (entry && i > 0 && at > lastAt && !within) within = { label: entry.label + MORE, at };
        }
        if (!title && within) { title = within.label; lastAt = within.at; }
        if (cur !== mine) break;
        if (title) { if (title.endsWith(MORE)) parts++; else named++; } else kept++;
        if (title && title !== ch.title) {
          keepAudioChapters(b);
          ch.title = title; ch.src = 'text';
          chaptersChanged();   // shows the new name straight away
        }
      }
      if (auto) { b.autoNaming = i + 1; save(true); }
    }
    if (finished) {
      if (auto) { b.autoNaming = 'done'; save(true); }
      log('chapters named: ' + named + (parts ? ', ' + parts + ' continuing a section' : '') + (kept ? ', ' + kept + ' kept their audio names' : ''));
      const n = (k) => k + (k === 1 ? ' chapter' : ' chapters');
      say(named || parts ? 'Named ' + n(named) + ' from the book’s contents'
        + (parts ? (parts === 1 ? '; one starts' : '; ' + parts + ' start') + ' partway through a section and ' + (parts === 1 ? 'is' : 'are') + ' named after it, “continued”' : '')
        + '.' + (kept ? ' The rest couldn’t be placed in the text, so they keep their audio names.' : '')
        : 'No chapter starts lined up with the book’s contents, so nothing was changed.');
    } else if (auto) say('');
  } catch (err) {
    say('Stopped: ' + ((err && err.message) || err));
  }
  crumb(null);
  if (cur === mine) chaptersChanged();
  runQueue();
}

// A chapter's title as its number and its name: "1 Introduction", "1. Not Fade Away" and "Chapter 5:
// The Pool" give their number to the number column; an audio track named after the book ("Title -
// Track 001") is "Track 1". A title with no number of its own has none shown.
export function chapterName(title, b) {
  let t = title.trim();
  if (b.title && t.toLowerCase().startsWith(b.title.toLowerCase())) {
    const rest = t.slice(b.title.length).replace(/^[\s:\-–—,|]+/, '');
    if (rest) t = rest.replace(/^(track|part|chapter)\s+0*(\d+)$/i, (x, w, n) => w[0].toUpperCase() + w.slice(1).toLowerCase() + ' ' + n);
  }
  const m = /^(?:(?:chapter|ch\.?|part)\s+)?(\d{1,3})(?:[.:)\]–—-]\s*|\s+)(?=\S)/i.exec(t)
    || /^(?:chapter|part)\s+([ivxlc]+)\b[.:)–—-]?\s*(?=\S)/i.exec(t)
    || /^([IVXLC]+)[.:)–—-]\s*(?=\S)/.exec(t);
  return m ? { num: m[1], name: t.slice(m[0].length) } : { num: '', name: t };
}
