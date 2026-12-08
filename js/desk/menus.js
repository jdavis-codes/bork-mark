// The desk's speed and sleep menus: a small menu that opens above its button in the bottom bar, as a
// desktop app's would, instead of the phone's bottom sheet (js/phone/menus.js). What they set is in
// player.js (setSpeed) and sleep.js (chooseSleep).

import { atDesk } from './layout.js';
import { cur, SPEEDS, setSpeed } from '../player.js';
import { chooseSleep, sleepOptions } from '../sleep.js';
import { $, el } from '../ui/dom.js';

const menu = el('div', 'deskmenu');
menu.id = 'deskMenu'; menu.setAttribute('popover', 'auto'); menu.setAttribute('role', 'menu');
document.body.append(menu);

function open(btn, title, items) {
  menu.textContent = '';
  menu.append(el('div', 'deskmenuhead', title));
  for (const { text, note, current, run } of items) {
    const b = el('button');
    b.type = 'button'; b.setAttribute('role', 'menuitemradio'); b.setAttribute('aria-checked', String(!!current));
    b.append(el('span', '', text));
    if (note) b.append(el('span', 'muted', note));
    b.addEventListener('click', () => { run(); menu.hidePopover(); });
    menu.append(b);
  }
  menu.showPopover();
  // above the button, centred on it, kept inside the window
  const r = btn.getBoundingClientRect(), w = menu.offsetWidth;
  menu.style.left = Math.round(Math.min(window.innerWidth - w - 8, Math.max(8, r.left + r.width / 2 - w / 2))) + 'px';
  menu.style.bottom = Math.round(window.innerHeight - r.top + 8) + 'px';
  const on = menu.querySelector('[aria-checked="true"]') || menu.querySelector('button');
  if (on) on.focus();
}
// Arrow keys move between the items.
menu.addEventListener('keydown', (e) => {
  const items = [...menu.querySelectorAll('button')], i = items.indexOf(document.activeElement);
  const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
  if (!step) return;
  e.preventDefault();
  items[(i + step + items.length) % items.length].focus();
});

// Above the given button: the player's own, or the library's bar's (desk/libbar.js).
export function speedMenu(btn) {
  if (!cur) return;
  const now = cur.book.speed || 1;
  open(btn, 'Speed', SPEEDS.map((v) => ({ text: v + '×', note: v === 1 ? 'normal' : '', current: v === now, run: () => setSpeed(v) })));
}
export function sleepMenu(btn) {
  if (!cur) return;
  open(btn, 'Sleep timer', sleepOptions().map((o) => ({ text: o.text, current: o.current, run: () => chooseSleep(o) })));
}
$('speedBtn').addEventListener('click', () => { if (atDesk()) speedMenu($('speedBtn')); });
$('sleepBtn').addEventListener('click', () => { if (atDesk()) sleepMenu($('sleepBtn')); });
