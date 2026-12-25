// Saved state: the library (books and their bookmarks) and settings, kept in localStorage.

import { toast } from './ui/dom.js';
import { CHANNEL } from './version.js';

// The development copy lives at the same web address as the released one, so
// it keeps its books and settings under different names.
export const NS = CHANNEL === 'dev' ? 'dev.' : '';
export const KEY = 'borkmark.' + NS + 'v1';

// ---------- saved state ----------
// `found` says what was there at launch: 'ok', 'none' (nothing kept under the name) or 'unreadable'
// (something, that could not be read: it is put aside under KEY + '.broken', not written over).
// heal.js acts on it: iOS has handed the record back empty with every book's files still there.
export let state = { books: [] };
export let found = 'none';
try {
  const raw = localStorage.getItem(KEY);
  if (raw != null) {
    found = 'unreadable';
    try {
      const saved = JSON.parse(raw);
      if (saved && Array.isArray(saved.books)) { state = saved; found = 'ok'; }
    } catch (e) { /* put aside below */ }
    if (found !== 'ok') localStorage.setItem(KEY + '.broken', raw);
  }
} catch (e) { /* storage unavailable: run without persistence */ }

// A book's details can come from four places. In order of trust: typed by
// you, the book text (EPUB), the audio file's tags, the file name.
export const META = ['title', 'author', 'publisher', 'year'];
export const fromDoc = (doc) => (doc ? Object.fromEntries(META.map((f) => [f, doc[f] || ''])) : {});
export function resolveMeta(b) {
  b.edited = b.edited || {}; b.fromText = b.fromText || {}; b.src = b.src || {};
  // Books added before sources were tracked only have the audio's values.
  b.fromAudio = b.fromAudio || { title: b.title || '', author: b.author || '' };
  for (const f of META) {
    const pick = b.edited[f] ? 'you' : b.fromText[f] ? 'text' : b.fromAudio[f] ? 'audio' : 'file';
    b.src[f] = pick;
    b[f] = pick === 'you' ? b.edited[f] : pick === 'text' ? b.fromText[f] : pick === 'audio' ? b.fromAudio[f]
      : f === 'title' ? (b.audioName || 'Untitled').replace(/\.[^.]+$/, '') : '';
  }
}
state.books.forEach(resolveMeta);
state.trash = state.trash || [];   // Recently deleted (trash.js)

// What each button does. `next` and `prev` are the track buttons a headset or
// watch sends; an action is mark | fwd | back | nextChapter | prevChapter | none.
export const DEFAULTS = {
  next: { action: 'mark', secs: 30 },
  prev: { action: 'mark', secs: 30 },
  skipBack: 30, skipFwd: 30,     // on-screen and lock-screen skip buttons
  lockSeek: true,                // lock screen shows skip buttons rather than track buttons
  lockBar: 'chapter',            // the lock screen's and the mini player's progress bar spans: book | chapter
  holdOn: true,                  // a pause in the Home Screen app plays silence, so play works from the lock screen (see hold in player.js)
  holdFor: 60,                   // minutes a pause keeps play working from the lock screen (Home Screen app); 0: until the book is closed
  bgQuotes: true,                // find quotes while the phone is locked (on unless turned off; see bgOn below)
  sounds: true,                  // short tones for bookmark, skip and figures
  soundVolume: 50,               // loudness of the tones, 10 to 100
  // The sound for each event: chime | soft | bell | click | none.
  markOverAudio: true,           // iOS: mix the selected bookmark tone over the book
  soundMark: 'chime',            // a bookmark
  soundSkip: 'chime',            // a skip from the headphones, watch or lock screen
  soundFigure: 'chime',          // reaching a picture or table
  figAlert: true,                // chime when the narration reaches a picture or table
  figPause: false,               // …and pause there
  // What a bookmark captures: seconds of audio either side, or whole paragraphs.
  capture: { mode: 'time', before: 45, after: 15, parasBefore: 1, parasAfter: 1 },
  trimSnap: true,                // trimming: ends settle on whole sentences
  citeStyle: 'simple',           // simple | mla | apa | chicago
  citeTime: true,                // citations end with the place in the audio
  citeTimeText: 'audiobook, {time}',
  followListen: true,            // the text beside the player (follow.js) listens every 20 s to keep its place
  wallOrder: 'new',              // the library's quotes: the same orders, newest first unless chosen
  markOrder: 'book',             // bookmarks list: book | new | old | long | short | attention (see ORDERS in marks.js)
  accent: null,                  // custom accent color as #rrggbb, or null for the default green
  iconColor: null,               // the Home Screen icon's tile as #rrggbb, or null for the default blue
  markPlace: 'cut',              // how the word at a bookmark is found: cut (the clip is cut there) | words (the model times each word), see listen.js
  speechModel: 'whisper',        // the model that hears quotes: whisper (tiny) | moonshine (tiny), see MODELS in speech.js
  speechRuntime: 'auto',         // the speech model's runtime: auto (the plain build) | library (what the library picks), see speech-worker.js
  trashDays: 10,                 // days deleted books and bookmarks are kept (trash.js); 0: until emptied
  quotesView: 'margin',          // beside that text, its quotes: margin (in its margin, following it) | list (all, scrolled on their own); desk/layout.js
};
export const settings = state.settings = {
  ...DEFAULTS, ...(state.settings || {}),
  next: { ...DEFAULTS.next, ...((state.settings || {}).next || {}) },
  prev: { ...DEFAULTS.prev, ...((state.settings || {}).prev || {}) },
  capture: { ...DEFAULTS.capture, ...((state.settings || {}).capture || {}) },
};
// The old opt-in enabled a competing media player. Restore the selected
// bookmark tone once with Web Audio. Sounds off and None still take priority.
if (!settings.markMix) { settings.markMix = 1; settings.markOverAudio = true; }
// Finding quotes while locked began as off. It is now on for everyone, once: a copy that had it
// off had never been asked, and may turn it off again in Settings.
if (!settings.bgOn) { settings.bgOn = 1; settings.bgQuotes = true; }
// Keep open while locked (holdOn) is on for everyone, once (2026-12-14): copies that had turned it off
// lost lock-screen play after a pause. It may be turned off again in Settings.
if (!settings.holdReset) { settings.holdReset = 1; settings.holdOn = true; }
if (settings.speechRuntime !== 'library') settings.speechRuntime = 'auto';   // the choices tried while testing (plain, single, older) are gone
delete settings.keepLoop; delete settings.audioPlayback; delete settings.holdDelay; delete settings.holdSilence;   // switches tried for the lock screen (2026-11-30), gone
export const byWords = () => settings.markPlace === 'words' && settings.speechModel !== 'moonshine';   // the earlier way of placing a bookmark (listen.js)
export const canWork = () => document.visibilityState !== 'hidden' || settings.bgQuotes;
let saveTimer = null;
// Told of every save: `fn` runs each time, so it should do next to nothing itself (shared.js sets a timer).
const savers = [];
export const onSave = (fn) => { savers.push(fn); };
export function save(now) {
  for (const fn of savers) fn();
  const write = () => {
    saveTimer = null;
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { toast('Not saved: storage is full', 'warn'); }
  };
  if (now) { clearTimeout(saveTimer); write(); } else if (!saveTimer) saveTimer = setTimeout(write, 4000);
}
