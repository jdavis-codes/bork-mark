// The app's worker: its address, and asking it something.

import { CHANNEL } from './version.js';

// The worker (worker/, and "The worker" in docs/development.md) holds the secrets the app cannot:
// the GitHub token feedback is written with, and the Google client's secret that keeps a sign-in.
// The development copy uses the worker built from develop, and the copy run from the source
// files a stand-in its tests answer. Empty would mean there is none.
export const WORKER = CHANNEL === 'local' ? 'https://worker.test'
  : 'https://' + (CHANNEL === 'dev' ? 'develop-' : '') + 'bork-mark.jdavis-codes.workers.dev';

// Asks the worker: a GET, or with `body` a POST. Resolves to { res, got }, got being what it
// answered ({} when that was not JSON). Rejects only when it could not be reached.
export async function ask(path, body) {
  const res = await fetch(WORKER + path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : undefined);
  return { res, got: await res.json().catch(() => ({})) };
}
