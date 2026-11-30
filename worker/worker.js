// Bork Mark's helper on Cloudflare Workers: the one part of the app that runs on a server,
// because it holds a secret the app itself cannot (everything the app has is public).
//
//   POST /feedback      { message, label, app, agent }  ->  { ok, url, number }
//   GET  /labels                                        ->  { labels: [{ name, color, description }] }
//   GET  /google                                        ->  { keeps }
//   POST /google/code   { code }                        ->  { token, lasts, keep }
//   POST /google/token  { keep }                        ->  { token, lasts }
//   POST /google/out    { keep }                        ->  { ok }
//
// Feedback: it writes the message as an issue on GitHub, signed by the token in GITHUB_TOKEN, so
// someone with no GitHub account can send feedback. The issue may carry one of the repository's
// labels, from those named in LABELS; /labels gives them with GitHub's colours, for the app to show.
//
// Google sign-ins: a sign-in made in the browser alone lasts an hour. Here the app hands over the
// code Google gave it, and the worker, which has the client's secret (GOOGLE_CLIENT_SECRET), gets
// what renews a sign-in. It keeps nothing: that is sent back to the app sealed (`keep`), with a
// key only the worker has, and the app shows it again whenever it needs an hour more. /google
// says whether this is set up, so the app knows which way to sign in.
//
// Setting it up is in docs/development.md ("The worker").
//
// Anyone can find this address, so every request is checked: it must come from the app's site
// (ORIGINS), be short, and each address sends only a few a minute (LIMITER in wrangler.toml).

const MAX = { message: 4000, app: 200, agent: 400 };
const json = (data, status, cors) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', ...cors } });
const clean = (v, max) => String(v == null ? '' : v).replace(/\r\n?/g, '\n').trim().slice(0, max);
// The words are someone else's and the issue is the token owner's: an @name would notify that
// person in the owner's name, and #12 would link an issue. A zero-width space stops both.
const inert = (s) => s.replace(/@(?=\w)/g, '@​').replace(/#(?=\d)/g, '#​');

const github = (env, path, init = {}) => fetch('https://api.github.com/repos/' + env.REPO + path, { ...init,
  headers: {
    authorization: 'Bearer ' + env.GITHUB_TOKEN,
    accept: 'application/vnd.github+json',
    'x-github-api-version': '2022-11-28',
    'user-agent': 'bork-mark-worker',
    ...(init.body ? { 'content-type': 'application/json' } : {}),
  } });

// The labels on offer: those LABELS names, in its order, as the repository has them. Asked of
// GitHub at most every ten minutes by each running copy of the worker.
const offered = (env) => String(env.LABELS || '').split(',').map((s) => s.trim()).filter(Boolean);
let kept = { at: 0, labels: [] };
async function labels(env) {
  const names = offered(env);
  if (!names.length) return [{ labels: [] }, 200];
  if (Date.now() - kept.at > 600000) {
    const res = await github(env, '/labels?per_page=100');
    if (res.status !== 200) {
      console.log('GitHub answered ' + res.status + ' for the labels');
      return [{ error: 'Could not be read' }, 502];
    }
    const all = await res.json();
    kept = { at: Date.now(), labels: names.map((n) => all.find((l) => l.name === n)).filter(Boolean)
      .map((l) => ({ name: l.name, color: l.color, description: l.description || '' })) };
  }
  return [{ labels: kept.labels }, 200];
}

// Whether this address has sent too many just now.
async function tooMany(request, env) {
  if (!env.LIMITER) return false;
  return !(await env.LIMITER.limit({ key: request.headers.get('cf-connecting-ip') || 'unknown' })).success;
}
const BUSY = [{ error: 'Too many at once. Try again in a minute.' }, 429];
const sentTo = async (request) => { try { return (await request.json()) || {}; } catch (e) { return null; } };

async function feedback(request, env) {
  const sent = await sentTo(request);
  if (!sent) return [{ error: 'Not understood' }, 400];
  const message = clean(sent.message, MAX.message + 1);
  if (!message) return [{ error: 'Nothing was written' }, 400];
  if (message.length > MAX.message) return [{ error: 'Too long' }, 413];
  if (await tooMany(request, env)) return BUSY;
  const first = message.split('\n')[0];
  const title = 'Feedback: ' + (first.length > 70 ? first.slice(0, 69).trimEnd() + '…' : first);
  // The details sit in a code block, so nothing in them is read as Markdown.
  const about = [clean(sent.app, MAX.app), clean(sent.agent, MAX.agent)].filter(Boolean).join('\n').replace(/`/g, "'");
  const body = inert(message) + '\n\n---\nSent from the app, without a GitHub account.' + (about ? '\n```\n' + about + '\n```' : '');
  // Only a label on offer is passed on; anything else is left off without a word.
  const label = clean(sent.label, 60);
  const res = await github(env, '/issues', { method: 'POST',
    body: JSON.stringify({ title: inert(title), body, ...(offered(env).includes(label) ? { labels: [label] } : {}) }) });
  if (res.status !== 201) {
    console.log('GitHub answered ' + res.status + ': ' + (await res.text()).slice(0, 300));
    return [{ error: 'Could not be passed on' }, 502];
  }
  const issue = await res.json();
  return [{ ok: true, url: issue.html_url, number: issue.number }, 200];
}

// ---------- Google sign-ins ----------
// What renews a sign-in (Google's refresh token) is sealed with AES-GCM under a key made from the
// client's secret, so only this worker can open it; a new secret makes the sealed ones useless.
const words = new TextEncoder();
const b64 = {
  to: (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''),
  from: (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)),
};
async function sealKey(env) {
  const from = await crypto.subtle.importKey('raw', words.encode(env.GOOGLE_CLIENT_SECRET), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: words.encode('bork-mark kept sign-in v1') },
    from, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function seal(env, refresh) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await sealKey(env), words.encode(refresh)));
  const all = new Uint8Array(iv.length + sealed.length);
  all.set(iv); all.set(sealed, iv.length);
  return b64.to(all);
}
// '' when it is not one of ours, or was sealed under another secret.
async function unseal(env, keep) {
  try {
    const all = b64.from(String(keep || '').slice(0, 2000));
    const open = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.slice(0, 12) }, await sealKey(env), all.slice(12));
    return new TextDecoder().decode(open);
  } catch (e) { return ''; }
}
const askGoogle = (env, params) => fetch('https://oauth2.googleapis.com/token', { method: 'POST',
  headers: { 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, ...params }) });
// Google's answer to either question, as the app wants it. `refused` is what to say when Google
// says no for a reason of the reader's (a code used twice, a sign-in taken back), with its status.
async function signedIn(env, res, refused) {
  const got = await res.json().catch(() => ({}));
  if (!res.ok || !got.access_token) {
    console.log('Google answered ' + res.status + ': ' + String(got.error || '') + ' ' + String(got.error_description || '').slice(0, 200));
    return res.status === 400 || res.status === 401 ? refused : [{ error: 'Google could not be asked' }, 502];
  }
  return [{ token: got.access_token, lasts: Number(got.expires_in) || 3600, ...(got.refresh_token ? { keep: await seal(env, got.refresh_token) } : {}) }, 200];
}
async function google(path, request, env) {
  const sent = await sentTo(request);
  if (!sent) return [{ error: 'Not understood' }, 400];
  if (await tooMany(request, env)) return BUSY;
  if (path === '/google/code') {
    const code = clean(sent.code, 600);
    if (!code) return [{ error: 'No code' }, 400];
    // 'postmessage' is the address Google expects for a code given to a page's own window.
    return signedIn(env, await askGoogle(env, { grant_type: 'authorization_code', code, redirect_uri: 'postmessage' }), [{ error: 'Sign-in was not finished' }, 400]);
  }
  const refresh = await unseal(env, sent.keep);
  if (!refresh) return [{ error: 'Signed out' }, 401];
  if (path === '/google/token') {
    return signedIn(env, await askGoogle(env, { grant_type: 'refresh_token', refresh_token: refresh }), [{ error: 'Signed out' }, 401]);
  }
  // /google/out: Google forgets the sign-in, so the sealed copy is good for nothing.
  await fetch('https://oauth2.googleapis.com/revoke', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: refresh }) });
  return [{ ok: true }, 200];
}

const ROUTES = { '/feedback': 'POST', '/labels': 'GET', '/google': 'GET', '/google/code': 'POST', '/google/token': 'POST', '/google/out': 'POST' };
export default {
  async fetch(request, env) {
    const origin = request.headers.get('origin') || '';
    const allowed = String(env.ORIGINS || '').split(',').map((s) => s.trim()).includes(origin);
    const cors = allowed ? { 'access-control-allow-origin': origin, vary: 'origin' } : {};
    const path = new URL(request.url).pathname;
    const want = ROUTES[path];
    if (!want) return json({ error: 'Not found' }, 404, cors);
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: allowed ? 204 : 403,
        headers: { ...cors, 'access-control-allow-methods': want, 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400' } });
    }
    if (request.method !== want) return json({ error: want + ' only' }, 405, cors);
    if (!allowed) return json({ error: 'Not from the app' }, 403, cors);
    const keeps = !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
    if (path === '/google') return json({ keeps }, 200, cors);
    if (path.startsWith('/google/')) {
      if (!keeps) return json({ error: 'Not set up' }, 503, cors);
      const [data, status] = await google(path, request, env);
      return json(data, status, { ...cors, 'cache-control': 'no-store' });
    }
    if (!env.GITHUB_TOKEN || !env.REPO) return json({ error: 'Not set up' }, 503, cors);
    const [data, status] = await (path === '/labels' ? labels(env) : feedback(request, env));
    return json(data, status, cors);
  },
};
