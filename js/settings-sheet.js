// The Settings sheet.

import { formatCitation, STYLES } from './cite.js';
import { log, logLines } from './log.js';
import { chapterAt, cur, setMediaSession } from './player.js';
import { runQueue } from './queue.js';
import { requoteAll } from './quotes.js';
import { onIOS, retuneSounds } from './sounds.js';
import { restartModel } from './speech.js';
import { DEFAULTS, save, settings, state } from './state.js';
import { clearLeftovers, leftovers, leftoverTitle } from './heal.js';
import { renderSwatches } from './theme.js';
import { CHANNEL, VERSION } from './version.js';
import { renderTrash } from './trash.js';
import { $, el, fillRange, fmt, toast } from './ui/dom.js';
import { closeSheet, openSheet } from './ui/sheets.js';

// Each slider: element id, where its value lives, and how to show it.
const secs = (v) => v + ' s';
const paras = (v) => '+' + v;
const percent = (v) => v + '%';
const SLIDERS = [
  ['nextSecs', settings.next, 'secs', secs], ['prevSecs', settings.prev, 'secs', secs],
  ['skipBack', settings, 'skipBack', secs], ['skipFwd', settings, 'skipFwd', secs],
  ['capBefore', settings.capture, 'before', secs], ['capAfter', settings.capture, 'after', secs],
  ['parasBefore', settings.capture, 'parasBefore', paras], ['parasAfter', settings.capture, 'parasAfter', paras],
  ['soundVolume', settings, 'soundVolume', percent],
];
const isSkip = (a) => a === 'fwd' || a === 'back';
// The sound chosen for each event. Older settings had one style for all and a switch for each.
const EVENT_SOUNDS = ['soundMark', 'soundSkip', 'soundFigure'];
const soundChoice = (id) => (settings[id] === false ? 'none' : typeof settings[id] === 'string' ? settings[id] : settings.soundStyle || 'chime');
// Leftover files (heal.js): shown only when there are some.
async function renderLeft() {
  $('leftField').hidden = true;
  const list = state.books.length || (state.trash || []).length ? await leftovers() : [];
  $('leftField').hidden = !list.length;
  $('leftNote').textContent = size(list.reduce((n, x) => n + x.bytes, 0));
}
// Inspect: every leftover folder, what its audio says it is, and each file in it.
const KINDS = { audio: 'the audiobook', text: 'the book’s text', meta: 'contents, pages and figures', cover: 'cover', pagepdf: 'page scan (PDF)', pagesrc: 'page scan (its words)', extraspdf: 'extras (PDF)', extras: 'extras (what was found)', shared: 'other readers’ bookmarks' };
const size = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');
$('leftInspect').addEventListener('click', async () => {
  const list = await leftovers(), box = $('leftList');
  $('leftSum').textContent = list.length + (list.length === 1 ? ' folder' : ' folders') + ' on this device with no book in the library or in Recently deleted, ' + size(list.reduce((n, x) => n + x.bytes, 0)) + ' in all.';
  box.replaceChildren();
  for (const x of list) {
    const sec = el('section'), name = el('h3', '', x.files.length ? 'A book’s files' : 'An empty folder'), table = el('table');
    const when = x.files.length ? new Date(Math.max(...x.files.map((f) => f.modified))).toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' }) : '';
    sec.append(name, el('p', 'muted', [size(x.bytes), x.files.length + (x.files.length === 1 ? ' file' : ' files'), when && 'last written ' + when, x.id].filter(Boolean).join(' · ')));
    const pics = x.files.filter((f) => /^img-\d+$/.test(f.name));
    for (const f of x.files.filter((f) => !/^img-\d+$/.test(f.name))) { const tr = el('tr'); tr.append(el('td', '', KINDS[f.name] || f.name), el('td', '', size(f.size)), el('td', '', new Date(f.modified).toLocaleDateString([], { month: 'short', day: 'numeric' }))); table.append(tr); }
    if (pics.length) { const tr = el('tr'); tr.append(el('td', '', pics.length + (pics.length === 1 ? ' picture' : ' pictures') + ' from the text'), el('td', '', size(pics.reduce((n, f) => n + f.size, 0))), el('td', '')); table.append(tr); }
    if (x.files.length) sec.append(table);
    box.append(sec);
    leftoverTitle(x.id).then((t) => { if (t) name.textContent = t; });
  }
  if (!$('leftDlg').open) $('leftDlg').showModal();
});
$('leftClose').addEventListener('click', () => closeSheet($('leftDlg')));
$('leftClear').addEventListener('click', async () => { $('leftClear').disabled = true; await clearLeftovers(); $('leftClear').disabled = false; toast('Untracked files cleared'); renderLeft(); });
export function renderSettings() {
  renderLeft();
  renderTrash();
  for (const [id, obj, key, show] of SLIDERS) {
    const input = $(id);
    input.value = Math.max(Number(input.min), Math.min(Number(input.max), obj[key]));
    $(id + 'Out').textContent = show(Number(input.value));
    fillRange(input);
  }
  renderSwatches();
  $('nextAction').value = settings.next.action; $('prevAction').value = settings.prev.action;
  $('nextSecsField').hidden = !isSkip(settings.next.action);
  $('prevSecsField').hidden = !isSkip(settings.prev.action);
  $('capMode').value = settings.capture.mode;
  $('capTime').hidden = settings.capture.mode !== 'time';
  $('capParas').hidden = settings.capture.mode !== 'paras';
  $('lockSeek').value = settings.lockSeek ? 'skip' : 'track';
  $('lockBar').value = settings.lockBar === 'chapter' ? 'chapter' : 'book';
  $('followListenOff').checked = settings.followListen === false;
  $('holdOn').checked = settings.holdOn !== false; $('holdForField').hidden = settings.holdOn === false;
  $('holdFor').value = String([15, 60, 0].includes(settings.holdFor) ? settings.holdFor : 60);
  $('bgQuotes').checked = settings.bgQuotes; $('trimSnap').checked = settings.trimSnap;
  $('trashDays').value = String(settings.trashDays);
  $('speechRuntime').value = settings.speechRuntime;
  $('speechModel').value = settings.speechModel === 'moonshine' ? 'moonshine' : 'whisper';
  $('markPlace').disabled = settings.speechModel === 'moonshine';   // it has no word timings
  $('markPlace').value = settings.markPlace === 'words' && settings.speechModel !== 'moonshine' ? 'words' : 'cut';
  $('citeStyle').value = settings.citeStyle; $('citeTime').checked = settings.citeTime;
  if (document.activeElement !== $('citeTimeText')) $('citeTimeText').value = settings.citeTimeText;
  $('citeTimeField').hidden = !settings.citeTime;
  renderCitePreview();
  $('sounds').checked = settings.sounds; $('figAlert').checked = settings.figAlert; $('figPause').checked = settings.figPause;
  $('figPauseRow').hidden = !settings.figAlert;
  $('markOverAudioField').hidden = !onIOS;
  $('markOverAudio').checked = settings.markOverAudio;
  $('soundOptions').hidden = !settings.sounds;
  for (const id of EVENT_SOUNDS) $(id).value = soundChoice(id);
  $('backwardLabel').textContent = settings.skipBack; $('forwardLabel').textContent = settings.skipFwd;
  $('backward').setAttribute('aria-label', 'Back ' + settings.skipBack + ' seconds');
  $('forward').setAttribute('aria-label', 'Forward ' + settings.skipFwd + ' seconds');
}
// An example in the chosen style: the open book's latest bookmark if there is one.
const CITE_SAMPLE = { author: 'Jack London', title: 'The Call of the Wild', publisher: 'Macmillan', year: '1903', section: 'Into the Primitive', page: '3', time: '4:22' };
function renderCitePreview() {
  const m = cur && cur.book.marks[cur.book.marks.length - 1];
  const wording = $('citeTimeText').value.trim() || DEFAULTS.citeTimeText;
  $('citePreview').textContent = m && cur.book.author
    ? formatCitation({ author: cur.book.author, title: cur.book.title, publisher: cur.book.publisher, year: cur.book.year,
      section: m.section || (chapterAt(cur.book, m.t).count > 1 ? chapterAt(cur.book, m.t).title : ''), page: m.page, time: fmt(m.t) },
    { style: $('citeStyle').value, audioTime: $('citeTime').checked, audioText: wording })
    : formatCitation(CITE_SAMPLE, { style: $('citeStyle').value, audioTime: $('citeTime').checked, audioText: wording });
}
// The settings as one line, for the log and its copies: what was set is half of working out
// what happened.
const settingsLine = () => 'settings: ' + JSON.stringify(settings);
log(settingsLine());
// The settings that differ between two copies, as `name: old -> new`.
function changedSettings(before) {
  const now = JSON.parse(JSON.stringify(settings));
  return Object.keys({ ...before, ...now }).filter((k) => JSON.stringify(before[k]) !== JSON.stringify(now[k]))
    .map((k) => k + ': ' + JSON.stringify(before[k]) + ' -> ' + JSON.stringify(now[k]));
}
function readSettings() {
  const before = JSON.parse(JSON.stringify(settings));
  const was = JSON.stringify(settings.capture), runtime = settings.speechRuntime + settings.speechModel, heard = EVENT_SOUNDS.map(soundChoice), loud = settings.soundVolume;
  for (const [id, obj, key] of SLIDERS) obj[key] = Number($(id).value);
  settings.next.action = $('nextAction').value; settings.prev.action = $('prevAction').value;
  settings.capture.mode = $('capMode').value;
  settings.lockSeek = $('lockSeek').value === 'skip';
  settings.lockBar = $('lockBar').value === 'chapter' ? 'chapter' : 'book';
  settings.holdFor = Number($('holdFor').value);
  settings.holdOn = $('holdOn').checked;
  settings.followListen = !$('followListenOff').checked;
  settings.bgQuotes = $('bgQuotes').checked; settings.trimSnap = $('trimSnap').checked;
  settings.citeStyle = STYLES[$('citeStyle').value] ? $('citeStyle').value : 'simple';
  settings.trashDays = Number($('trashDays').value) || 0;
  settings.speechRuntime = $('speechRuntime').value || 'auto';
  settings.speechModel = $('speechModel').value === 'moonshine' ? 'moonshine' : 'whisper';
  if (!$('markPlace').disabled) settings.markPlace = $('markPlace').value === 'words' ? 'words' : 'cut';
  settings.citeTime = $('citeTime').checked;
  settings.citeTimeText = $('citeTimeText').value.trim() || DEFAULTS.citeTimeText;
  settings.markOverAudio = $('markOverAudio').checked;
  settings.sounds = $('sounds').checked; settings.figAlert = $('figAlert').checked; settings.figPause = $('figPause').checked;
  for (const id of EVENT_SOUNDS) settings[id] = $(id).value;
  // Play the sound that was changed; after a change of loudness, the bookmark's.
  const changed = EVENT_SOUNDS.findIndex((id, k) => settings[id] !== heard[k]);
  if (settings.sounds && (changed >= 0 || settings.soundVolume !== loud)) retuneSounds(['mark', 'fwd', 'figure'][Math.max(0, changed)]);
  save(true);
  const differ = changedSettings(before);
  if (differ.length) log('setting changed: ' + differ.join(', '));
  if (settings.speechRuntime + settings.speechModel !== runtime) toast(restartModel() ? 'Speech model loading again' : 'Applies when the app is next opened');
  renderSettings(); setMediaSession(); runQueue();
  if (JSON.stringify(settings.capture) !== was) requoteAll();
}
$('settingsDlg').addEventListener('change', readSettings);
// Show the number while a slider is being dragged; it is saved on release.
$('settingsDlg').addEventListener('input', (e) => {
  const row = SLIDERS.find((r) => r[0] === e.target.id);
  if (row) $(row[0] + 'Out').textContent = row[3](Number(e.target.value));
  if (e.target.id === 'citeTimeText') renderCitePreview();
});
for (const id of ['settingsBtn', 'settingsBtn2']) $(id).addEventListener('click', () => { renderSettings(); openSheet($('settingsDlg')); $('settingsDlg').scrollTop = 0; });
$('settingsClose').addEventListener('click', () => closeSheet($('settingsDlg')));
// The lines of the last `ms`, or every line. A line carries only its time of day, so its age is
// counted back from now through midnight; the lines are in order, so the first one too old ends it.
function recentLines(ms) {
  if (!ms) return logLines;
  const now = new Date(), day = 86400000, at = ((now.getHours() * 60 + now.getMinutes()) * 60 + now.getSeconds()) * 1000 + now.getMilliseconds();
  let k = logLines.length;
  while (k > 0) {
    const m = /^(\d{1,2}):(\d{2}):(\d{2})\.(\d{3})/.exec(logLines[k - 1]);
    if (m && ((at - (((+m[1] * 60 + +m[2]) * 60 + +m[3]) * 1000 + +m[4])) % day + day) % day > ms) break;
    k--;
  }
  return logLines.slice(k);
}
async function copyLog(ms, said) {
  const text = recentLines(ms).join('\n') + '\n' + settingsLine() + '\n' + navigator.userAgent;
  try { await navigator.clipboard.writeText(text); toast(said); } catch (e) { toast('Copy failed', 'warn'); }
}
$('logCopy').addEventListener('click', () => copyLog(0, 'Log copied'));
$('logCopyRecent').addEventListener('click', () => copyLog(5 * 60 * 1000, 'Last 5 minutes copied'));

// The version, as a chip beside the heading (as under the library's storage line).
document.getElementById('settingsVer').textContent = 'beta · ' + (CHANNEL === 'local' ? 'local' : 'v' + VERSION);
