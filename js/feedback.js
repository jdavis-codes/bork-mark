// Feedback, in Settings: a message sent as an issue on GitHub, through the app's worker or by hand.

import { log } from './log.js';
import { $, toast } from './ui/dom.js';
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
// The link opens a new issue on GitHub with the details already under the space for the message.
function render() {
  $('feedbackLink').href = SOURCE + '/issues/new?body=' + encodeURIComponent('\n\n\n---\n' + about() + '\n' + navigator.userAgent);
  $('feedbackForm').hidden = !WORKER;
  $('feedbackNote').textContent = WORKER
    ? 'Something broken, or something you wish it did? What you send becomes an issue on GitHub, where anyone can read it, without your name. The app’s version and your browser go with it.'
    : 'Something broken, or something you wish it did? Feedback is written as an issue on GitHub, where anyone can read it; a GitHub account is needed. The app’s version and your browser are filled in.';
  $('feedbackLink').textContent = WORKER ? 'Write it on GitHub' : 'Send feedback';
  send.disabled = !text.value.trim();
}
for (const id of ['settingsBtn', 'settingsBtn2']) $(id).addEventListener('click', render);
render();

text.maxLength = MAX;
text.addEventListener('input', () => { send.disabled = !text.value.trim(); done.replaceChildren(); });
// Settings saves itself on every change in the sheet; this field is not a setting.
text.addEventListener('change', (e) => e.stopPropagation());
send.addEventListener('click', async () => {
  const message = text.value.trim();
  if (!message) return;
  send.disabled = true; done.textContent = 'Sending…';
  try {
    const res = await fetch(WORKER + '/feedback', { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ message, app: about(), agent: navigator.userAgent }) });
    const got = await res.json().catch(() => ({}));
    if (!res.ok || !got.ok) throw new Error(got.error || 'Could not send');
    log('feedback sent' + (got.number ? ': issue ' + got.number : ''));
    text.value = '';
    done.replaceChildren('Sent, thank you. ');
    if (got.url) {
      const a = document.createElement('a');
      a.href = got.url; a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'See it on GitHub';
      done.append(a);
    }
  } catch (e) {
    // What was written stays in the field, to send again.
    log('feedback not sent: ' + e.message);
    done.replaceChildren();
    toast(e instanceof TypeError ? 'Could not send (offline?)' : e.message, 'warn');
    send.disabled = false;
  }
});
