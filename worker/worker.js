// Bork Mark's helper on Cloudflare Workers: the one part of the app that runs on a server,
// because it holds a secret the app itself cannot (everything the app has is public).
//
//   POST /feedback   { message, app, agent }  ->  { ok, url, number }
//
// It writes the message as an issue on GitHub, signed by the token in GITHUB_TOKEN, so someone
// with no GitHub account can send feedback. Setting it up is in docs/development.md ("The worker").
//
// Anyone can find this address, so every request is checked: it must come from the app's site
// (ORIGINS), be short, and each address sends only a few a minute (LIMITER in wrangler.toml).

const MAX = { message: 4000, app: 200, agent: 400 };
const json = (data, status, cors) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', ...cors } });
const clean = (v, max) => String(v == null ? '' : v).replace(/\r\n?/g, '\n').trim().slice(0, max);
// The words are someone else's and the issue is the token owner's: an @name would notify that
// person in the owner's name, and #12 would link an issue. A zero-width space stops both.
const inert = (s) => s.replace(/@(?=\w)/g, '@​').replace(/#(?=\d)/g, '#​');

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
  const res = await fetch('https://api.github.com/repos/' + env.REPO + '/issues', {
    method: 'POST',
    headers: {
      authorization: 'Bearer ' + env.GITHUB_TOKEN,
      accept: 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28',
      'user-agent': 'bork-mark-worker',
      'content-type': 'application/json',
    },
    body: JSON.stringify({ title: inert(title), body }),
  });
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
    if (path !== '/feedback') return json({ error: 'Not found' }, 404, cors);
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: allowed ? 204 : 403,
        headers: { ...cors, 'access-control-allow-methods': 'POST', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400' } });
    }
    if (request.method !== 'POST') return json({ error: 'POST only' }, 405, cors);
    if (!allowed) return json({ error: 'Not from the app' }, 403, cors);
    if (!env.GITHUB_TOKEN || !env.REPO) return json({ error: 'Not set up' }, 503, cors);
    const [data, status] = await feedback(request, env);
    return json(data, status, cors);
  },
};
