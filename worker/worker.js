// Bork Mark's helper on Cloudflare Workers: the one part of the app that runs on a server,
// because it holds a secret the app itself cannot (everything the app has is public).
//
//   POST /feedback   { message, label, app, agent }  ->  { ok, url, number }
//   GET  /labels                                    ->  { labels: [{ name, color, description }] }
//
// It writes the message as an issue on GitHub, signed by the token in GITHUB_TOKEN, so someone
// with no GitHub account can send feedback. The issue may carry one of the repository's labels,
// from those named in LABELS; /labels gives them with GitHub's colours, for the app to show. Setting it up is in docs/development.md ("The worker").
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

async function feedback(request, env) {
  let sent;
  try { sent = await request.json(); } catch (e) { return [{ error: 'Not understood' }, 400]; }
  const message = clean(sent && sent.message, MAX.message + 1);
  if (!message) return [{ error: 'Nothing was written' }, 400];
  if (message.length > MAX.message) return [{ error: 'Too long' }, 413];
  if (env.LIMITER) {
    const { success } = await env.LIMITER.limit({ key: request.headers.get('cf-connecting-ip') || 'unknown' });
    if (!success) return [{ error: 'Too many at once. Try again in a minute.' }, 429];
  }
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

export default {
  async fetch(request, env) {
    const origin = request.headers.get('origin') || '';
    const allowed = String(env.ORIGINS || '').split(',').map((s) => s.trim()).includes(origin);
    const cors = allowed ? { 'access-control-allow-origin': origin, vary: 'origin' } : {};
    const path = new URL(request.url).pathname;
    if (path !== '/feedback' && path !== '/labels') return json({ error: 'Not found' }, 404, cors);
    const want = path === '/labels' ? 'GET' : 'POST';
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: allowed ? 204 : 403,
        headers: { ...cors, 'access-control-allow-methods': want, 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400' } });
    }
    if (request.method !== want) return json({ error: want + ' only' }, 405, cors);
    if (!allowed) return json({ error: 'Not from the app' }, 403, cors);
    if (!env.GITHUB_TOKEN || !env.REPO) return json({ error: 'Not set up' }, 503, cors);
    const [data, status] = await (path === '/labels' ? labels(env) : feedback(request, env));
    return json(data, status, cors);
  },
};
