// Feedback, in Settings: a message sent as an issue on GitHub, through the app's worker or by hand.

import { log } from './log.js';
import { $, el, icon, toast } from './ui/dom.js';
import { showMenu, TICK } from './ui/menu.js';
import { CHANNEL, COMMIT, SOURCE, VERSION } from './version.js';

// The worker's address (worker/, and "The worker" in docs/development.md). It holds the GitHub
// token and writes the issue, so no GitHub account is needed. The development copy sends to the
// worker built from develop, and the copy run from the source files to a stand-in its tests
// answer. Empty would leave only the link to GitHub.
const WORKER = CHANNEL === 'local' ? 'https://worker.test'
  : 'https://' + (CHANNEL === 'dev' ? 'develop-' : '') + 'bork-mark.jdavis-codes.workers.dev';
const MAX = 4000;   // the worker's limit too

// What a report needs besides the message: which copy this is, and where it runs. The log is
// left out, because issues are public and it names the books.
const home = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const about = () => 'Bork Mark ' + (CHANNEL === 'local' ? 'local copy' : VERSION + (COMMIT ? ' (' + COMMIT.slice(0, 7) + ')' : ''))
  + ', ' + (home() ? 'Home Screen app' : 'in the browser');

const text = $('feedbackText'), send = $('feedbackSend'), done = $('feedbackDone');

// A label for the issue, chosen from those the worker offers (the repository's own, with GitHub's
// colours). They are asked for at the first tap, so nothing is fetched until someone wants one.
const labelBtn = $('feedbackLabel');
let labels = null, label = null;   // [{ name, color, description }]; the one chosen
// Gives n a label's colours: its own as the background, and dark or light words by how bright that is.
function paint(n, l) {
  const hex = /^[0-9a-f]{6}$/i.test(l.color) ? l.color : 'cccccc';
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const bright = (r * 299 + g * 587 + b * 114) / 1000;
  n.style.setProperty('--c', '#' + hex);
  n.classList.add('ghlabel');
  n.classList.toggle('deep', bright < 150);
  n.classList.toggle('pale', bright > 235);
  return n;
}
const pill = (l) => paint(el('span', '', l.name), l);
// The button is itself the chosen label's pill, or says Label.
function showLabel() {
  labelBtn.textContent = label ? label.name : 'Label';
  labelBtn.classList.remove('ghlabel', 'deep', 'pale');
  if (label) paint(labelBtn, label);
}
labelBtn.addEventListener('click', async () => {
  if (!labels) {
    labelBtn.disabled = true;
    try {
      const res = await fetch(WORKER + '/labels');
      const got = await res.json().catch(() => ({}));
      if (!res.ok || !Array.isArray(got.labels)) throw new Error(got.error || 'Could not read the labels');
      labels = got.labels;
    } catch (e) {
      log('labels not read: ' + e.message);
      toast(e instanceof TypeError ? 'Could not read the labels (offline?)' : e.message, 'warn');
    }
    labelBtn.disabled = false;
    if (!labels) return;
  }
  const choose = (l) => () => { label = l; showLabel(); };
  showMenu(labelBtn.getBoundingClientRect(), [
    { label: 'No label', on: !label, run: choose(null) },
    ...labels.map((l) => {
      const row = el('span');
      row.append(pill(l));
      if (l.description) row.append(el('span', 'labelwhat', l.description));
      return { label: row, on: !!label && label.name === l.name, run: choose(l) };
    }),
  ], { inside: $('settingsDlg') });
});
// The link opens a new issue on GitHub with the details already under the space for the message.
function render() {
  $('feedbackLink').href = SOURCE + '/issues/new?body=' + encodeURIComponent('\n\n\n---\n' + about() + '\n' + navigator.userAgent);
  $('feedbackForm').hidden = !WORKER;
  $('feedbackNote').textContent = WORKER
    ? 'Something broken, or something you wish it did? What you send becomes an issue on GitHub, where anyone can read it, without your name. The app’s version and your browser go with it.'
    : 'Something broken, or something you wish it did? Feedback is written as an issue on GitHub, where anyone can read it; a GitHub account is needed. The app’s version and your browser are filled in.';
  // With no worker there is no form to hold the link: it stands by itself, as a button.
  if (!WORKER && !$('feedbackLink').classList.contains('filebtn')) {
    $('feedbackLink').className = 'filebtn'; $('feedbackLink').textContent = 'Send feedback';
    $('feedbackForm').after($('feedbackLink'));
  }
  send.disabled = !text.value.trim();
}
for (const id of ['settingsBtn', 'settingsBtn2']) $(id).addEventListener('click', render);
render();

text.maxLength = MAX;
const quiet = (words = '') => { done.classList.remove('sent'); done.replaceChildren(words); };
text.addEventListener('input', () => { send.disabled = !text.value.trim(); quiet(); });
// Settings saves itself on every change in the sheet; this field is not a setting.
text.addEventListener('change', (e) => e.stopPropagation());
send.addEventListener('click', async () => {
  const message = text.value.trim();
  if (!message) return;
  send.disabled = true; quiet('Sending…');
  try {
    const res = await fetch(WORKER + '/feedback', { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ message, label: label ? label.name : undefined, app: about(), agent: navigator.userAgent }) });
    const got = await res.json().catch(() => ({}));
    if (!res.ok || !got.ok) throw new Error(got.error || 'Could not send');
    log('feedback sent' + (got.number ? ': issue ' + got.number : ''));
    text.value = ''; label = null; showLabel();
    // Said in a panel of its own: a tick, thanks, and the way to the issue.
    done.replaceChildren(icon(TICK), el('span', '', 'Sent, thank you.'));
    if (got.url) {
      const a = el('a', '', 'Follow the issue on GitHub');
      a.href = got.url; a.target = '_blank'; a.rel = 'noopener';
      done.append(a);
    }
    done.classList.add('sent');
  } catch (e) {
    // What was written stays in the field, to send again.
    log('feedback not sent: ' + e.message);
    quiet();
    toast(e instanceof TypeError ? 'Could not send (offline?)' : e.message, 'warn');
    send.disabled = false;
  }
});
