// Runs the app's two models off the main thread so the page stays responsive:
// Whisper, which turns audio into words, and a small sentence model, which
// turns a quote into a list of numbers standing for its meaning (an
// "embedding"), for finding bookmarks related by meaning. They share one copy
// of the model runtime, and take turns: each request finishes before the next.

// The model runtime comes in several builds, and the library picks a large one
// (27 MB, able to use the GPU) where it thinks the browser can take it. The app
// only ever runs the models on the processor, and in Safari 18 on a Mac that
// large build cost 8 to 23 GB of memory soon after loading (Safari ends a page
// at 8 GB), against 0.6 GB for the plain build. So the plain build is used
// everywhere. The first request says which to use: Settings → Diagnostics can
// ask for the library's own choice ('library'), for comparing.
const LIBRARY = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2';
const CDN = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@', ALT = 'https://unpkg.com/onnxruntime-web@';
const PLAIN = 'ort-wasm-simd-threaded';
let library = null, pipeline = null, env = null, using = '';
const file = (url) => String(url).split('/').pop();
function load(rt) {
  if (!library) {
    library = import(LIBRARY).then((m) => {
      ({ pipeline, env } = m);
      const wasm = env.backends.onnx.wasm, version = env.backends.onnx.versions && env.backends.onnx.versions.web;
      if (rt !== 'library' && version) {
        const base = CDN + version + '/dist/';
        wasm.wasmPaths = { mjs: base + PLAIN + '.mjs', wasm: base + PLAIN + '.wasm' };
      }
      const paths = wasm.wasmPaths;
      using = 'library ' + (env.version || '?') + ', runtime ' + (version || '?')
        + (paths && typeof paths === 'object' && paths.wasm ? ' ' + file(paths.wasm) : '')
        + (rt === 'library' ? ' (the library’s choice, from Settings)' : '') + (self.crossOriginIsolated ? '' : ', no shared memory');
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
  const { id, audio, words, model, device, alt } = e.data;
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
      return_timestamps: words ? 'word' : false,   // word timings cost more than the rest of the work together
    });
    self.postMessage({ type: 'done', id, text: out.text, chunks: out.chunks || [], loadMs, runMs: performance.now() - t1 });
  } catch (err) {
    self.postMessage({ type: 'error', id, message: String((err && err.message) || err) });
  }
}
