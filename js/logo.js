// Borky in the header, on the player's cover when a book has none, and on the welcome screen: what he
// is doing follows what the app is doing.

import { newBorky } from './borky.js';
import { readySound, sound } from './sounds.js';
import { $, audio, bookPaused } from './ui/dom.js';

// People who ask for less motion get the plain drawing: no state class at all.
const still = matchMedia('(prefers-reduced-motion: reduce)');
function place(id) { $(id).replaceWith(Object.assign(newBorky(), { id })); return $(id); }
const logo = place('logo'), cover = place('coverBorky');

// The header's Borky sketches himself in when the page loads. After that both are: asleep once the
// sleep timer has stopped the book (until it plays again), panting along while a book plays, idling
// otherwise. A tap or click makes one bark twice, out loud if sounds are on, then he goes back to what
// he was doing.
let asleep = false;
const busy = new Set();          // those in the middle of an entrance or a bark
function settle() {
  if (still.matches) return;
  const mood = asleep ? 'sleep' : bookPaused() ? 'idle' : 'playing';
  for (const b of [logo, cover]) if (!busy.has(b) && !b.classList.contains(mood)) b.setAttribute('class', 'borky ' + mood);
}
function act(b, classes, ms) {
  busy.add(b);
  b.setAttribute('class', 'borky');
  b.getBoundingClientRect();     // so that the same act can start over
  b.setAttribute('class', 'borky ' + classes);
  setTimeout(() => { busy.delete(b); settle(); }, ms);
}
if (!still.matches) { act(logo, 'sketch flat go', 3400); settle(); }   // the sketch runs about 3.2 s
for (const b of [logo, cover]) b.addEventListener('click', () => {
  if (busy.has(b)) return;
  const heard = sound('bark');
  if (still.matches) return;
  // On iOS the sound starts a moment after the tap, so the bark waits for it to be heard (but not
  // for long, in case it never is).
  if (!heard) { act(b, 'bark go', 950); return; }
  busy.add(b);
  let begun = false;
  const begin = () => { if (!begun) { begun = true; act(b, 'bark go', 950); } };
  heard.addEventListener('playing', begin, { once: true });
  setTimeout(begin, 400);
});
readySound('bark');
audio.addEventListener('play', () => { asleep = false; settle(); });
audio.addEventListener('pause', settle);
still.addEventListener('change', () => { if (still.matches) for (const b of [logo, cover]) b.setAttribute('class', 'borky'); else settle(); });

// Called by the sleep timer when it stops the book.
export function borkyAsleep() { asleep = true; settle(); }

// The welcome screen that opens the intro guide: a book springs in and becomes Borky, who barks hello.
// It is a dialog of its own so that it covers the guide's sheet, which opens underneath it. It goes
// away by itself, or at a tap or a key.
export function welcome() {
  if (still.matches) return;
  const dlg = document.createElement('dialog');
  dlg.className = 'welcome';
  const title = document.createElement('h1');
  title.textContent = 'Welcome to BorkMark';
  dlg.append(newBorky('pop', 'flat', 'go'), title);
  document.body.append(dlg);
  dlg.showModal();
  let leaving = false;
  const leave = () => {
    if (leaving) return;
    leaving = true;
    dlg.classList.add('leaving');
    setTimeout(() => dlg.close(), 320);
  };
  const timer = setTimeout(leave, 3400);   // the entrance and its bark take about 3 s
  dlg.addEventListener('click', leave);
  dlg.addEventListener('keydown', leave);
  dlg.addEventListener('close', () => { clearTimeout(timer); dlg.remove(); });
}
