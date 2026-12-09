// Google Drive: reading a folder that is shared by link (an API key, no sign-in), and, signed in,
// making a folder and writing files to it. What a shared book is made of is in shared.js.

import { ask, WORKER } from './helper.js';
import { detail, leavingNow, log } from './log.js';
import { NS } from './state.js';
import { CHANNEL } from './version.js';

// Both come from one Google Cloud project (see the README, "Sharing"). The key only reads what is
// already public and is tied to this site's address, so it can sit here. The copy run from the
// source files has stand-ins: its tests answer Google's addresses themselves.
const API_KEY = 'AIzaSyCCJ-ZEmAvIuApN4-K0G8NzmyVXJFp98W8' || (CHANNEL === 'local' ? 'local-key' : '');
const CLIENT_ID = '164474161103-g9og9dvss8cjc7m4v8gllm6pqeojcf42.apps.googleusercontent.com' || (CHANNEL === 'local' ? 'local-client' : '');
// The narrowest permission: only files this app made, or that were opened with it.
const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const API = 'https://www.googleapis.com/drive/v3/', UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
const FOLDER = 'application/vnd.google-apps.folder';

export const canRead = !!API_KEY, canWrite = !!CLIENT_ID;

// The folder a link points at: this app's own link (…#drive=ID), any of Drive's folder links,
// or the bare ID. '' when it is none of those.
export function folderOf(link) {
  const s = String(link || '').trim();
  const m = /[#&?]drive=([\w-]{10,})/.exec(s) || /\/folders\/([\w-]{10,})/.exec(s) || /[?&]id=([\w-]{10,})/.exec(s) || /^([\w-]{20,})$/.exec(s);
  return m ? m[1] : '';
}
// The link to send: to shared.html, whose preview says a book is being shared, and which passes it on to the app.
export const linkTo = (folder) => new URL('shared.html#drive=' + folder, location.href).href;

// ---------- signing in ----------
// Google's sign-in opens a window, which browsers allow only straight from a tap. So its script is
// fetched ahead of time (readyGoogle, when a sheet that may need it opens), and signIn is called
// from the tap itself.
//
// A sign-in made in the browser alone lasts about an hour. With the app's worker set up for it
// (it says so at /google), the window gives a code instead, the worker turns that into a sign-in
// and into what renews one, and hands the second back sealed, to be kept on this device (`kept`).
// Shown to the worker again, that gives another hour without a window: `renew`, which runs when
// the app opens, when it comes back on screen and as the hour ends.
let token = null, expires = 0, script = null;
export const signedIn = () => !!token && Date.now() < expires;
const KEPT = 'borkmark.' + NS + 'google';
const kept = () => { try { return localStorage.getItem(KEPT) || ''; } catch (e) { return ''; } };
// Whether this device has a sign-in that renews itself.
export const staysIn = () => !!kept();
function keepIt(keep) { try { if (keep) localStorage.setItem(KEPT, keep); else localStorage.removeItem(KEPT); } catch (e) { /* private browsing: an hour at a time */ } }

// Those to tell when a sign-in begins, by a window or by itself (shared.js sends what is waiting).
const heard = new Set();
export const onSignIn = (fn) => heard.add(fn);
let timer = 0;
function have(access, lasts) {
  token = access; expires = Date.now() + (Number(lasts) || 3600) * 1000 - 60000;
  clearTimeout(timer);
  if (kept()) timer = setTimeout(() => { if (!document.hidden) renew(); }, Math.max(1000, expires - Date.now()));
  for (const fn of heard) fn();
}

// Whether the worker keeps sign-ins: asked once it is needed, and again if it could not be reached.
// The copy run from the source files asks only when a test says it answers (window.workerAnswers).
let keeps = null;
function asksWorker() {
  if (!WORKER || (CHANNEL === 'local' && !window.workerAnswers)) return Promise.resolve(false);
  if (!keeps) keeps = ask('/google').then(({ got }) => !!got.keeps, () => { keeps = null; return false; });
  return keeps;
}
export function readyGoogle() {
  if (!canWrite) return Promise.reject(new Error('Sharing is not set up in this copy'));
  if (!script) {
    script = new Promise((ok, fail) => {
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.onload = ok; s.onerror = () => { script = null; s.remove(); fail(new Error('Could not reach Google')); };
      document.head.append(s);
    });
  }
  return Promise.all([script, asksWorker()]);
}
// Another hour from the kept sign-in, without a window. Resolves to whether there is a sign-in now.
let renewing = null;
export function renew() {
  if (signedIn()) return Promise.resolve(true);
  const keep = kept();
  if (!keep || !WORKER) return Promise.resolve(false);
  if (!renewing) {
    renewing = (async () => {
      try {
        const { res, got } = await ask('/google/token', { keep });
        if (res.ok && got.token) { have(got.token, got.lasts); detail('Google sign-in renewed'); return true; }
        // Taken back at Google, or sealed for a worker that has changed: there is nothing to keep.
        if (res.status === 401) { keepIt(''); log('the kept Google sign-in has ended'); }
      } catch (e) { /* not reached: tried again when the app is next on screen */ }
      return false;
    })().finally(() => { renewing = null; });
  }
  return renewing;
}
const failed = (e) => new Error(e && e.type === 'popup_closed' ? 'Sign-in was closed' : e && e.type === 'popup_failed_to_open' ? 'The sign-in window was blocked' : 'Sign-in failed');
export async function signIn() {
  if (signedIn() || await renew()) return;
  const [, viaWorker] = await readyGoogle();
  const oauth = window.google.accounts.oauth2;
  if (viaWorker) {
    const code = await new Promise((ok, fail) => {
      oauth.initCodeClient({
        client_id: CLIENT_ID, scope: SCOPE, ux_mode: 'popup',
        callback: (r) => { if (r && r.code) ok(r.code); else fail(new Error((r && r.error_description) || 'Sign-in was not finished')); },
        error_callback: (e) => fail(failed(e)),
      }).requestCode();
    });
    const { res, got } = await ask('/google/code', { code });
    if (!res.ok || !got.token) throw new Error(got.error || 'Sign-in was not finished');
    if (got.keep) keepIt(got.keep);
    have(got.token, got.lasts);
  } else {
    await new Promise((ok, fail) => {
      oauth.initTokenClient({
        client_id: CLIENT_ID, scope: SCOPE,
        callback: (r) => {
          if (!r || !r.access_token) { fail(new Error((r && r.error_description) || 'Sign-in was not finished')); return; }
          have(r.access_token, r.expires_in);
          ok();
        },
        error_callback: (e) => fail(failed(e)),
      }).requestAccessToken();
    });
  }
  detail('signed in to Google Drive' + (kept() ? ', kept' : ''));
}
// Forgets the sign-in, here and at Google.
export function signOut() {
  const keep = kept();
  keepIt(''); token = null; expires = 0; clearTimeout(timer);
  if (keep && WORKER) ask('/google/out', { keep }).catch(() => {});
}
if (kept() && navigator.onLine) renew();
document.addEventListener('visibilitychange', () => { if (!document.hidden) renew(); });

// ---------- requests ----------
const problem = async (res) => {
  let said = '';
  try { said = (await res.json()).error.message; } catch (e) { /* no explanation given */ }
  return Object.assign(new Error(res.status === 404 ? 'That folder can’t be opened: check that it is shared with “Anyone with the link”' : said || 'Google Drive answered ' + res.status), { status: res.status });
};
// Every request to Drive goes through here, so that one that gets no answer at all is logged:
// Safari says only "Load failed", and on an iPhone (2026-12-08) every read failed so for 12
// minutes, both folders, while an upload and the sign-in's renewal worked, until the app
// restarted. `failing` says whether the last request went unanswered (shared.js then asks again soon).
let unanswered = 0, unansweredSince = 0;
export const failing = () => unanswered > 0;
const what = (url, init) => (init && init.method || 'GET') + ' ' + url.replace(/^https:\/\/[^/]+\/(upload\/)?drive\/v3\//, '$1').replace(/[?&]key=[^&]*/, '').slice(0, 90);
async function call(url, init) {
  const t0 = Date.now();
  try {
    const res = await fetch(url, init);
    if (unanswered) log('Google Drive answers again, after ' + unanswered + (unanswered === 1 ? ' request' : ' requests') + ' unanswered over ' + Math.round((t0 - unansweredSince) / 1000) + ' s');
    unanswered = 0;
    return res;
  } catch (err) {
    if (leavingNow()) throw err;   // cut off by the app reloading itself: not Drive's doing
    if (!unanswered) unansweredSince = t0;
    unanswered++;
    log('Google Drive did not answer (' + unanswered + ' in a row): ' + what(url, init)
      + ' failed after ' + (Date.now() - t0) + ' ms, ' + err.name + ': ' + err.message + ', ' + (navigator.onLine ? 'online' : 'offline') + (document.hidden ? ', hidden' : ''));
    throw err;
  }
}
// A read: with the key, and with the sign-in instead when the key is refused (a folder of one's own that is not public).
async function get(path, params) {
  if (!canRead) throw new Error('Shared books are not set up in this copy');
  const q = new URLSearchParams(params);
  let res = await call(API + path + '?' + q + '&key=' + API_KEY);
  if (!res.ok && (res.status === 404 || res.status === 403) && signedIn()) res = await call(API + path + '?' + q, { headers: { Authorization: 'Bearer ' + token } });
  if (!res.ok) throw await problem(res);
  return res;
}
// A write: always signed in.
async function send(method, url, body, headers) {
  if (!signedIn()) throw new Error('Sign in to Google first');
  const res = await call(url, { method, body, headers: { Authorization: 'Bearer ' + token, ...headers } });
  if (!res.ok && res.status !== 308) throw await problem(res);
  return res;
}
const json = (o) => [JSON.stringify(o), { 'Content-Type': 'application/json' }];

// ---------- reading ----------
// A folder's name and its files: [{ id, name, type, size, modified, dir }], and its folders as
// { name: id }. Files one folder down are listed too, `dir` naming the folder each is in ('' at the top).
export async function folder(id) {
  const info = await (await get('files/' + id, { fields: 'id,name,mimeType,trashed', supportsAllDrives: 'true' })).json();
  if (info.trashed) throw Object.assign(new Error('That folder has been deleted'), { status: 404 });   // in the bin: as good as gone
  if (info.mimeType !== FOLDER) throw new Error('That link is to a file, not a folder');
  const list = async (where) => {
    const all = [];
    for (let page = ''; page != null;) {
      const r = await (await get('files', { q: where + ' and trashed = false', fields: 'nextPageToken,files(id,name,mimeType,size,modifiedTime,parents)',
        pageSize: '200', orderBy: 'name', supportsAllDrives: 'true', includeItemsFromAllDrives: 'true', ...(page ? { pageToken: page } : {}) })).json();
      all.push(...(r.files || []));
      page = r.nextPageToken || null;
    }
    return all;
  };
  const files = [], dirs = {};
  const keep = (f, dir) => files.push({ id: f.id, name: f.name, type: f.mimeType || '', size: Number(f.size) || 0, modified: f.modifiedTime || '', dir });
  for (const f of await list("'" + id + "' in parents")) if (f.mimeType === FOLDER) dirs[f.name] = f.id; else keep(f, '');
  // What is inside those folders: a request for each, side by side. (One request naming several
  // folders, "a in parents or b in parents", is refused without a sign-in: 403, "The user does not
  // have sufficient permissions for this file", though each folder alone is public.)
  await Promise.all(Object.entries(dirs).slice(0, 8).map(async ([name, dir]) => {
    for (const f of await list("'" + dir + "' in parents")) if (f.mimeType !== FOLDER) keep(f, name);
  }));
  return { id, name: info.name, files, dirs };
}
// A small file, in memory.
export async function fetchFile(f) {
  const blob = await (await get('files/' + f.id, { alt: 'media', supportsAllDrives: 'true' })).blob();
  return new File([blob], f.name, { type: f.type || blob.type });
}
// Where a large file is fetched from, for the storage worker to write straight onto the device (see `download` in storage.js).
export function source(f) {
  return { url: API + 'files/' + f.id + '?alt=media&supportsAllDrives=true&key=' + API_KEY, headers: {}, size: f.size };
}

// ---------- writing ----------
// The signed-in reader, as Google has them: { name, email, photo }.
export async function me() {
  const u = (await (await send('GET', API + 'about?fields=user(displayName,emailAddress,photoLink)')).json()).user || {};
  return { name: u.displayName || '', email: u.emailAddress || '', photo: u.photoLink || '' };
}
// A new folder, at the top of the reader's Drive or inside `parent`. `open` lets anyone with
// the link read it; otherwise it is the reader's alone. Resolves to its ID.
export async function makeFolder(name, parent, open) {
  const made = await (await send('POST', API + 'files?fields=id', ...json({ name, mimeType: FOLDER, ...(parent ? { parents: [parent] } : {}) }))).json();
  if (open) await send('POST', API + 'files/' + made.id + '/permissions', ...json({ role: 'reader', type: 'anyone' }));
  return made.id;
}
// A folder of that name at the top of the reader's Drive that this app made earlier (the sign-in
// only shows the app its own): its ID, or '' when there is none.
export async function findFolder(name) {
  const q = "name = '" + name.replace(/['\\]/g, '\\$&') + "' and mimeType = '" + FOLDER + "' and 'root' in parents and trashed = false";
  const r = await (await send('GET', API + 'files?' + new URLSearchParams({ q, fields: 'files(id)', pageSize: '1' }))).json();
  return (r.files && r.files[0] && r.files[0].id) || '';
}
// Moves a file the app made from one folder to another.
export async function move(id, to, from) {
  await send('PATCH', API + 'files/' + id + '?' + new URLSearchParams({ addParents: to, removeParents: from, supportsAllDrives: 'true' }), ...json({}));
}
// Moves a file or folder the app made to the bin of whoever owns it, where it stays for 30 days.
// One that is already gone counts as done.
export async function trash(id) {
  try { await send('PATCH', API + 'files/' + id + '?supportsAllDrives=true', ...json({ trashed: true })); } catch (err) { if (err.status !== 404) throw err; }
}
// What anyone with the link may do with a folder or file the app made: 'writer', 'reader', or '' when it isn't shared by link.
export async function linkRole(id) {
  const r = await (await send('GET', API + 'files/' + id + '/permissions?fields=permissions(type,role)&supportsAllDrives=true')).json();
  const anyone = (r.permissions || []).filter((p) => p.type === 'anyone').map((p) => p.role);
  return anyone.includes('writer') ? 'writer' : anyone.length ? 'reader' : '';
}
// Whether a folder or file the app made is still there, and not in the bin.
export async function exists(id) {
  try { return !(await (await send('GET', API + 'files/' + id + '?fields=id,trashed')).json()).trashed; } catch (err) { if (err.status === 404) return false; throw err; }
}
// Writes a file into a folder, or over the file with the ID given. It goes up in pieces, so a
// large one shows how far along it is and a dropped piece is sent again. Resolves to its ID.
const PIECE = 8 << 20;   // Drive wants pieces in multiples of 256 KB
export async function upload({ name, blob, parent, id, type }, onProgress) {
  const kind = type || blob.type || 'application/octet-stream';
  const start = await send(id ? 'PATCH' : 'POST', UPLOAD + (id ? '/' + id : '') + '?uploadType=resumable&supportsAllDrives=true&fields=id',
    JSON.stringify(id ? {} : { name, parents: [parent], mimeType: kind }), { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': kind });
  const session = start.headers.get('Location');
  if (!session) throw new Error('Google Drive did not start the upload');
  if (!blob.size) return (await (await call(session, { method: 'PUT', headers: { 'Content-Range': 'bytes */0' } })).json()).id;
  for (let off = 0, tries = 0; off < blob.size;) {
    const end = Math.min(off + PIECE, blob.size);
    let res;
    try {
      res = await call(session, { method: 'PUT', body: blob.slice(off, end), headers: { 'Content-Range': 'bytes ' + off + '-' + (end - 1) + '/' + blob.size } });
      if (res.status >= 500) throw new Error('Google Drive answered ' + res.status);
    } catch (err) {
      if (++tries > 4) throw err;
      await new Promise((r) => setTimeout(r, 1500 * tries));
      continue;
    }
    tries = 0;
    if (res.status === 308) {   // "more, please": the header says how much has arrived
      const got = /-(\d+)$/.exec(res.headers.get('Range') || '');
      off = got ? Number(got[1]) + 1 : end;
    } else if (res.ok) {
      if (onProgress) onProgress(1);
      return (await res.json()).id;
    } else throw await problem(res);
    if (onProgress) onProgress(off / blob.size);
  }
  throw new Error('The upload did not finish');
}
