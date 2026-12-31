// The sleep timer.

import { log } from './log.js';
import { borkyAsleep } from './logo.js';
import { chapterAt, cur, pause } from './player.js';
import { $, bookPaused, bookTime, fmt, toast } from './ui/dom.js';

// Either a clock time to stop at, or a position in the book (end of chapter).
export let sleep = null, sleepTick = null;
export function setSleep(next) {
  sleep = next;
  clearInterval(sleepTick);
  if (sleep) sleepTick = setInterval(checkSleep, 1000);
  renderSleep();
}
export function checkSleep() {
  if (!sleep || !cur) return;
  const due = sleep.at ? Date.now() >= sleep.at : bookTime() >= sleep.end - 0.4;
  if (!due) { renderSleep(); return; }
  log('sleep timer: pausing');
  setSleep(null);
  if (!bookPaused()) { pause(); toast('Sleep timer: paused'); borkyAsleep(); }
}
function renderSleep() {
  const label = !sleep ? '' : sleep.at ? fmt(Math.max(0, (sleep.at - Date.now()) / 1000)) : 'chapter';
  $('sleepLabel').textContent = label;
  $('sleepBtn').classList.toggle('on', !!sleep);
  $('sleepBtn').setAttribute('aria-label', sleep ? 'Sleep timer, ' + (sleep.at ? label + ' left' : 'end of chapter') : 'Sleep timer');
}
// What the timer can be set to, as { text, value, current }: choosing one is the phone's sleep sheet or the
// desk's menu (js/phone/menus.js, js/desk/menus.js), which call chooseSleep.
export function sleepOptions() {
  const out = [{ text: 'Off', value: null, current: !sleep }];
  for (const m of [5, 10, 15, 30, 45, 60]) out.push({ text: m + ' minutes', value: { at: Date.now() + m * 60000, mins: m }, current: !!sleep && sleep.mins === m });
  const c = chapterAt(cur.book, bookTime());
  out.push({ text: c.count > 1 ? 'End of chapter' : 'End of book', value: { end: c.end }, current: !!sleep && sleep.end != null });
  return out;
}
export function chooseSleep(o) {
  setSleep(o.value);
  if (o.value) log('sleep timer: ' + o.text);
}
