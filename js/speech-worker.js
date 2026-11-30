// Runs the app's two models off the main thread so the page stays responsive:
// Whisper, which turns audio into words, and a small sentence model, which
// turns a quote into a list of numbers standing for its meaning (an
// "embedding"), for finding bookmarks related by meaning. They share one copy
// of the model runtime, and take turns: each request finishes before the next.

// The library is imported when the first request names the runtime to use
// (Settings → Diagnostics), since Safari has ended the page for memory soon
// after the default one loads:
//   auto    what the library picks for this browser
//   plain   the smallest build of the runtime, whatever the library would pick
//   single  the runtime on one thread
//   older   the library's previous major version, with its older runtime
const LIBRARY = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@', NOW = '4.3.2', OLDER = '3.8.1';
const CDN = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@', ALT = 'https://unpkg.com/onnxruntime-web@';
let library = null, pipeline = null, env = null, using = '';
const file = (url) => String(url).split('/').pop();
function load(rt) {
  if (!library) {
    library = import(LIBRARY + (rt === 'older' ? OLDER : NOW)).then((m) => {
      ({ pipeline, env } = m);
      const wasm = env.backends.onnx.wasm, version = env.backends.onnx.versions && env.backends.onnx.versions.web;
      if (rt === 'plain' && version) {
        const base = CDN + version + '/dist/';
        wasm.wasmPaths = { mjs: base + 'ort-wasm-simd-threaded.mjs', wasm: base + 'ort-wasm-simd-threaded.wasm' };
      }
      if (rt === 'single') wasm.numThreads = 1;
      const paths = wasm.wasmPaths;
      using = 'library ' + (env.version || (rt === 'older' ? OLDER : NOW)) + ', runtime ' + (version || '?')
        + (paths && typeof paths === 'object' && paths.wasm ? ' ' + file(paths.wasm) : '')
        + (rt === 'single' ? ', one thread' : '') + (self.crossOriginIsolated ? '' : ', no shared memory');
    });
  }
  return library;
}

let asr = null;
let loadedKey = '';

// The runtime normally comes from jsDelivr. `alt` switches to a second host,
// for when the first can't be reached (a content blocker, a bad cached copy).
function useAltRuntime() {
  const wasm = env.backends.onnx.wasm, version = env.backends.onnx.versions && env.backends.onnx.versions.web;
  if (!version) return;
  const base = ALT + version + '/dist/';
  const paths = wasm.wasmPaths;
  wasm.wasmPaths = paths && typeof paths === 'object'
    ? { mjs: base + file(paths.mjs), wasm: base + file(paths.wasm) } : base;
  env.useWasmCache = false;
}

// Whether the model's files are already saved on this device (by the library,
// in the browser's cache storage), so loading needs no network.
async function isSaved(model) {
  try {
    const keys = await (await caches.open(env.cacheKey || 'transformers-cache')).keys();
    return keys.some((k) => k.url.includes(model + '/') && k.url.includes('.onnx'));
  } catch (e) { return false; }
}

// Loads Whisper if it isn't loaded. Returns how long that took and whether it
// came from the saved copy, or null when it was already loaded.
async function ensure(model, device, alt) {
  const key = model + '|' + device;
  if (key === loadedKey) return null;
  if (alt) useAltRuntime();
  const saved = await isSaved(model);
  const t0 = performance.now();
  asr = null; loadedKey = '';
  asr = await pipeline('automatic-speech-recognition', model, {
    device,
    dtype: device === 'webgpu'
      ? { encoder_model: 'fp32', decoder_model_merged: 'q4' }
      : 'q8',
    progress_callback: (p) => {
      if (p.status === 'progress') {
        self.postMessage({ type: 'progress', file: p.file, loaded: p.loaded, total: p.total });
      } else if (p.file && p.status === 'done' && !saved) {   // the library reports saved files the same way
        self.postMessage({ type: 'file', file: p.file });
      }
    },
  });
  loadedKey = key;
  return { loadMs: performance.now() - t0, saved };
}

// The sentence model loads the first time it's asked for, not with Whisper.
const EMBED_MODEL = 'Xenova/all-MiniLM-L6-v2';
let embedder = null;
async function embed(texts) {
  const t0 = performance.now();
  if (!embedder) embedder = await pipeline('feature-extraction', EMBED_MODEL, { dtype: 'q8' });
  const loadMs = performance.now() - t0;
  const out = await embedder(texts, { pooling: 'mean', normalize: true });
  return { vectors: out.data, size: out.dims[out.dims.length - 1], loadMs, runMs: performance.now() - t0 - loadMs };
}

// One request at a time, in the order they came.
let turn = Promise.resolve();
self.onmessage = (e) => { turn = turn.then(() => handle(e)); };
async function handle(e) {
  if (e.data.type === 'embed') {
    const { id, texts } = e.data;
    try {
      await load(e.data.rt);
      const r = await embed(texts);
      self.postMessage({ type: 'done', id, ...r }, [r.vectors.buffer]);
    } catch (err) {
      self.postMessage({ type: 'error', id, message: String((err && err.message) || err) });
    }
    return;
  }
  const { id, audio, model, device, alt } = e.data;
  try {
    await load(e.data.rt);
    const loaded = await ensure(model, device, alt), loadMs = loaded ? loaded.loadMs : 0;
    if (!audio) {   // warm-up request: load the model and report back
      self.postMessage({ type: 'done', id, loadMs, saved: !loaded || loaded.saved, using });
      return;
    }
    self.postMessage({ type: 'stage', stage: 'transcribing' });
    const t1 = performance.now();
    const out = await asr(audio, {
      chunk_length_s: 30,
      stride_length_s: 5,
      return_timestamps: 'word',
    });
    self.postMessage({ type: 'done', id, text: out.text, chunks: out.chunks || [], loadMs, runMs: performance.now() - t1 });
  } catch (err) {
    self.postMessage({ type: 'error', id, message: String((err && err.message) || err) });
  }
}
