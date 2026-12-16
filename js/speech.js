// Speech to text: the Whisper worker, loading its model (with retries), letting go of it
// while the app is in the background, and the status line that reports on it.

import { busy } from './ui/busy.js';
import { crumb, detail, log } from './log.js';
import { runQueue } from './queue.js';
import { settings, state } from './state.js';
import { $ } from './ui/dom.js';

// The models that can hear quotes; Settings → Diagnostics chooses (`speechModel`).
// Moonshine gives no word timings, so with it a bookmark is always placed by
// cutting the clip at the tap (`byWords` in state.js).
const MODELS = { whisper: 'onnx-community/whisper-tiny.en_timestamped', moonshine: 'onnx-community/moonshine-tiny-ONNX' };
const modelName = () => MODELS[settings.speechModel] || MODELS.whisper;

// ---------- speech-to-text worker ----------
let altRuntime = false;   // fetch the model's runtime from the second host
export let asrWorker = null, asrSeq = 0, modelState = 'idle';   // idle | loading | ready | failed
const asrJobs = new Map();
function asrRequest(pcm, words) {
  return ask({ audio: pcm || null, words, model: modelName(), device: 'wasm', alt: altRuntime }, pcm ? [pcm.buffer] : []);
}
// Sends one request to the worker; the reply resolves it.
function ask(message, transfer = []) {
  if (!asrWorker) {
    asrWorker = new Worker(new URL('./speech-worker.js', import.meta.url), { type: 'module' });
    asrWorker.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'progress' && m.total) {
        if (modelNotice) modelNotice.say('Model ' + Math.round(100 * m.loaded / m.total) + '%');   // the one-time download
        return;
      }
      if (m.type === 'file') { detail('model file downloaded: ' + m.file); return; }
      const job = asrJobs.get(m.id);
      if (!job) return;
      asrJobs.delete(m.id);
      if (document.visibilityState === 'hidden') letGoLater(LET_GO_AFTER);
      if (m.type === 'done') job.resolve(m); else job.reject(new Error(m.message));
    };
    asrWorker.onerror = (e) => {
      for (const job of asrJobs.values()) job.reject(new Error(e.message || 'speech model failed to start'));
      asrJobs.clear();
      asrWorker = null; modelState = 'idle';
    };
  }
  return new Promise((resolve, reject) => {
    const id = ++asrSeq;
    asrJobs.set(id, { resolve, reject });
    asrWorker.postMessage({ id, rt: settings.speechRuntime, ...message }, transfer);
  });
}
// Embeddings for some texts: one Float32Array of `size` numbers per text,
// each a direction standing for the text's meaning (unit length, so the dot
// product of two is how alike they are, from -1 to 1).
//
// The sentence model shares Whisper's worker. A worker of its own, ended after
// each search, was tried: two copies of the model runtime pushed the peak
// higher (about 820 MB against 740 in Chromium) and ending it gave little
// back. Sharing also means the two never run at the same time.
export async function embed(texts) {
  const r = await ask({ type: 'embed', texts });
  detail('meaning of ' + texts.length + (texts.length === 1 ? ' text' : ' texts') + ' in ' + Math.round(r.runMs) + ' ms' + (r.loadMs > 50 ? ', model loaded in ' + Math.round(r.loadMs) + ' ms' : ''));
  return texts.map((_, i) => r.vectors.subarray(i * r.size, (i + 1) * r.size));
}
// Each transcription logs how long after the model's load and the launch it
// began, so a crash log shows whether that matters. It once did: with the
// library's large build of the runtime, every crash on an iPhone (four) came
// in a transcription begun within 10 s of a load, and the first one after a
// load was made to wait 30 s. That build is no longer used (speech-worker.js)
// and the wait is gone; if such crashes return, it was `SETTLE` here.
const launchedAt = Date.now();
let readyAt = 0;
// `words`: also ask when each word was said (the earlier way of placing a bookmark, see listen.js).
export async function transcribe(pcm, words = false) {
  if (modelState !== 'ready') await warmModel();   // let go in the background, or never loaded
  const ago = (t) => Math.round((Date.now() - t) / 1000) + ' s';
  detail('transcribing ' + Math.round(pcm.length / 16000) + ' s of audio, ' + ago(readyAt) + ' after the model loaded, ' + ago(launchedAt) + ' after the app opened');
  const secs = Math.round(pcm.length / 16000);   // read now: sending the audio to the worker empties it here
  const r = await asrRequest(pcm, words);
  log('transcribed ' + secs + ' s of audio in ' + (r.runMs / 1000).toFixed(1) + ' s');
  return r;
}

// The model's runtime is a large download from a CDN, and on a phone that
// sometimes fails part-way. A failed start can't be resumed, so each retry
// begins again with a new worker and without any saved copy of the runtime,
// in case the saved copy is what is broken.
const MODEL_RETRIES = [1500, 6000];
async function forgetRuntime() {
  try {
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      for (const req of await cache.keys()) if (/onnxruntime-web|\.wasm(\?|$)/.test(req.url)) await cache.delete(req);
    }
  } catch (e) { /* no cache storage here */ }
}
async function loadModel() {
  for (let attempt = 0; ; attempt++) {
    try {
      const r = await asrRequest(null);
      log('speech model ready in ' + (r.loadMs / 1000).toFixed(1) + ' s' + (r.saved ? ', from the copy on this device' : ', downloaded') + (attempt ? ', on try ' + (attempt + 1) : '') + (altRuntime ? ', from the second host' : ''));
      if (r.using) log('speech model: ' + modelName().split('/').pop() + ', ' + r.using);
      return;
    } catch (err) {
      log('speech model failed, try ' + (attempt + 1) + ': ' + err.message + ' | online ' + navigator.onLine
        + ' | service worker ' + !!(navigator.serviceWorker && navigator.serviceWorker.controller));
      if (asrWorker) { asrWorker.terminate(); asrWorker = null; }
      for (const job of asrJobs.values()) job.reject(err);
      asrJobs.clear();
      await forgetRuntime();
      if (attempt >= MODEL_RETRIES.length) { altRuntime = false; throw err; }
      altRuntime = attempt >= 1;   // third try: the other host
      await new Promise((r) => setTimeout(r, MODEL_RETRIES[attempt]));
    }
  }
}
// After giving up, try once more whenever the connection or the app comes back.
export function retryModel() { if (modelState === 'failed' && state.books.length) warmModel().then(runQueue, () => {}); }
window.addEventListener('online', retryModel);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') retryModel(); });

// Loads the speech model ahead of time, so the first bookmark doesn't have
// to do it in the middle of playback.
// While it loads, the notice at the top says so; nothing is said when it is
// ready. Only a failure gets words: a card from the bottom with a Try again
// button, and the same line in the Bookmarks sheet.
let warming = null, modelNotice = null, failText = '', failures = 0, setAside = -1;   // setAside: the failure Not now was tapped for
export function warmModel() {
  if (modelState === 'ready') return Promise.resolve();
  if (warming) return warming;
  modelState = 'loading'; letGone = false;
  failText = '';
  crumb('loading the speech model');
  setQueueStatus('');
  modelNotice = busy('Loading model');
  warming = loadModel().then(() => {
    modelState = 'ready'; readyAt = Date.now();
  }, (err) => {
    modelState = 'failed'; failures++;
    failText = 'Speech model didn’t load';   // the log has the reason
    throw err;
  }).finally(() => {
    warming = null; crumb(null);
    modelNotice(); modelNotice = null;
    setQueueStatus(failText);
  });
  return warming;
}

// ---------- letting go of the model in the background ----------
// The model is most of the app's memory, and iOS ends the background apps that
// hold the most first: with it loaded, the app was gone within seconds of
// leaving the screen, and every return was a fresh start. So when the app is
// hidden and the worker has nothing to do, the worker is ended, which gives
// the memory back. The model is read again from the copy on the device (about
// a second) shortly after the app is back on screen, so that it is there by
// the time a bookmark is made.
//
// With "Find quotes while locked" on, work can carry on while hidden, so the
// worker is given a moment after each job in case another follows.
const LET_GO_AFTER = 4000, BACK_AFTER = 1500;   // BACK_AFTER: a glance at the app doesn't load it
let letGoTimer = null, letGone = false;
function letGo() {
  if (document.visibilityState !== 'hidden' || !asrWorker || asrJobs.size || warming) return;
  asrWorker.terminate(); asrWorker = null; letGone = modelState === 'ready'; modelState = 'idle';
  detail('speech model let go while in the background');
}
function letGoLater(ms) {
  clearTimeout(letGoTimer);
  letGoTimer = setTimeout(letGo, ms);
}
document.addEventListener('visibilitychange', () => {
  clearTimeout(letGoTimer);
  if (document.visibilityState !== 'hidden') {
    if (letGone) letGoTimer = setTimeout(() => { if (letGone && modelState === 'idle') warmModel().catch(() => {}); }, BACK_AFTER);
    return;
  }
  if (settings.bgQuotes) letGoLater(LET_GO_AFTER); else letGo();
});

// A different runtime was chosen in Settings: the worker is ended and the model
// loaded again with it. False when the worker is busy, and the choice then
// applies the next time the app opens.
export function restartModel() {
  if (asrJobs.size || warming) return false;
  if (asrWorker) { asrWorker.terminate(); asrWorker = null; }
  modelState = 'idle'; letGone = false;
  if (state.books.length) warmModel().catch(() => {});
  return true;
}

// Not now puts the card away until the model fails again.
$('modelLater').addEventListener('click', () => { setAside = failures; $('modelFail').hidden = true; });
export function setQueueStatus(msg) {
  $('queueStatus').textContent = msg;
  $('modelFail').hidden = modelState !== 'failed' || setAside === failures;
  $('modelNote').textContent = failText;
}
