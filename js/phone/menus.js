// The phone's speed and sleep sheets: a list in a bottom sheet each. What they set is in player.js
// (setSpeed) and sleep.js (chooseSleep); a wide screen's menus are js/desk/menus.js.

import { atDesk } from '../desk/layout.js';
import { cur, SPEEDS, setSpeed } from '../player.js';
import { chooseSleep, sleepOptions } from '../sleep.js';
import { $, el } from '../ui/dom.js';
import { closeSheet } from '../ui/sheets.js';

function list(ol, items, dlg) {
  ol.textContent = '';
  for (const { text, current, run } of items) {
    const btn = el('button');
    btn.append(el('span', '', text));
    if (current) btn.setAttribute('aria-current', 'true');
    btn.addEventListener('click', () => { run(); closeSheet(dlg); });
    const li = el('li'); li.append(btn); ol.append(li);
  }
  dlg.showModal();
}
$('speedBtn').addEventListener('click', () => {
  if (atDesk() || !cur) return;
  const now = cur.book.speed || 1;
  list($('speedList'), SPEEDS.map((v) => ({ text: v + '×' + (v === 1 ? '  (normal)' : ''), current: v === now, run: () => setSpeed(v) })), $('speedDlg'));
});
$('speedClose').addEventListener('click', () => closeSheet($('speedDlg')));
$('sleepBtn').addEventListener('click', () => {
  if (atDesk() || !cur) return;
  list($('sleepList'), sleepOptions().map((o) => ({ text: o.text, current: o.current, run: () => chooseSleep(o) })), $('sleepDlg'));
});
$('sleepClose').addEventListener('click', () => closeSheet($('sleepDlg')));
