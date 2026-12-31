// Shared books, about 30 s. Google Drive and Google's sign-in are answered here (drive() below),
// so nothing leaves the machine: a folder made by hand is opened from its link and added, another
// reader's bookmarks and note show among one's own, a note is written and one's bookmarks are
// published; then a book is shared from the app and added again from its link by someone else.
const fs = require('fs');
const { ENGINE, BASE, FIX, OUT, open, addBook, saved, logLines, check, done } = require('./lib');
// Playwright's WebKit hands over an uploaded file's size but not its bytes, so there uploads are
// checked by name and size, and adding a book from a folder the app made is left to Chromium.
const BYTES = ENGINE !== 'webkit';

async function agree(page) {
  await page.waitForSelector('#consentDlg[open]');
  check('sharing needs a fresh opt-in covering Google email and link recipients', await page.isDisabled('#consentGo') && !await page.isChecked('#consentCheck') && /Anyone with the link.*email address/s.test(await page.textContent('#consentDlg')));
  await page.check('#consentCheck');
  await page.click('#consentGo');
}

// A stand-in for Drive: folders of files in memory, answering the calls js/drive.js makes.
function drive() {
  const worker = { keeps: false, takenBack: false, asked: [] };
  const files = new Map(), sessions = new Map(), seen = { range: 0 }, refuses = new Set();   // refuses: folders that take no new files, as Google does for a folder the app didn't make   // files: id -> { id, name, mimeType, parent, body, modifiedTime }
  let seq = 0;
  const id = () => 'file' + String(++seq).padStart(4, '0') + 'abcdefghijklmnop';
  const binned = (f) => !!f && (!!f.trashed || binned(files.get(f.parent)));   // in the bin, or inside something that is
  const put = (name, body, parent, mimeType = 'application/octet-stream') => { const f = { id: id(), name, mimeType, parent, body: Buffer.from(body), modifiedTime: new Date(Date.now() + seq * 1000).toISOString() }; files.set(f.id, f); return f; };
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*', 'Access-Control-Expose-Headers': 'Location, Range, Content-Length' };
  const json = (route, o, status = 200, headers = {}) => route.fulfill({ status, headers: { ...cors, 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(o) });
  async function answer(route) {
    const req = route.request(), url = new URL(req.url()), method = req.method(), q = url.searchParams;
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (url.hostname === 'accounts.google.com') {   // Google's sign-in: hands over a token at once, or a code for the worker
      return route.fulfill({ contentType: 'text/javascript', body: 'window.google = { accounts: { oauth2: { initTokenClient: (o) => ({ requestAccessToken: () => setTimeout(() => o.callback({ access_token: "tok", expires_in: window.signInLasts || 3600 }), 20) }), initCodeClient: (o) => ({ requestCode: () => setTimeout(() => o.callback({ code: "code-1" }), 20) }) } } };' });
    }
    if (url.hostname === 'worker.test') {   // the app's worker, for the sign-ins it keeps (worker.keeps: whether it is set up to)
      worker.asked.push(url.pathname);
      const sent = method === 'POST' ? JSON.parse(req.postData()) : {};
      if (url.pathname === '/google') return json(route, { keeps: worker.keeps });
      if (url.pathname === '/google/code') return sent.code === 'code-1' ? json(route, { token: 'tok', lasts: 3600, keep: 'sealed-1' }) : json(route, { error: 'Sign-in was not finished' }, 400);
      if (url.pathname === '/google/token') return sent.keep === 'sealed-1' && !worker.takenBack ? json(route, { token: 'tok', lasts: 3600 }) : json(route, { error: 'Signed out' }, 401);
      if (url.pathname === '/google/out') return json(route, { ok: true });
    }
    const signedIn = req.headers().authorization === 'Bearer tok';
    let m;
    if (/googleusercontent\.com$/.test(url.hostname)) return route.fulfill({ contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64') });
    if (url.pathname === '/drive/v3/about') return json(route, { user: { displayName: 'Jo Reader', emailAddress: 'jo@example.com', photoLink: 'https://lh3.googleusercontent.com/a/jo' } });
    if (url.pathname === '/drive/v3/files' && method === 'GET') {
      const parents = [...q.get('q').matchAll(/'([^']+)' in parents/g)].map((x) => x[1]), named = /name = '([^']+)'/.exec(q.get('q'));
      // as Google does: several folders in one question are refused, though each alone is answered
      if (parents.length > 1) return json(route, { error: { message: 'The user does not have sufficient permissions for this file.' } }, 403);
      return json(route, { files: [...files.values()].filter((f) => parents.includes(f.parent) && !binned(f) && (!named || f.name === named[1])).map((f) => ({ id: f.id, name: f.name, mimeType: f.mimeType, size: String(f.body.length), modifiedTime: f.modifiedTime, parents: [f.parent] })) });
    }
    if (url.pathname === '/drive/v3/files' && method === 'POST') {
      if (!signedIn) return json(route, { error: { message: 'not signed in' } }, 401);
      const meta = JSON.parse(req.postData());
      return json(route, { id: put(meta.name, '', (meta.parents || ['root'])[0], meta.mimeType).id });
    }
    if ((m = /^\/drive\/v3\/files\/([^/]+)\/permissions$/.exec(url.pathname))) {
      const f = files.get(m[1]), shared = (x) => !!x && (x.open || shared(files.get(x.parent)));   // a folder inside a shared one is shared too
      if (method === 'GET') return json(route, { permissions: [{ type: 'user', role: 'owner' }, ...(shared(f) ? [{ type: 'anyone', role: f.linkRole || 'reader' }] : [])] });
      f.open = true; return json(route, {});
    }
    if ((m = /^\/drive\/v3\/files\/([^/]+)$/.exec(url.pathname))) {
      const f = files.get(m[1]);
      if (!f) return json(route, { error: { message: 'File not found' } }, 404);
      if (method === 'PATCH') { if (!signedIn) return json(route, { error: { message: 'not signed in' } }, 401); Object.assign(f, JSON.parse(req.postData())); if (q.get('addParents')) f.parent = q.get('addParents'); return json(route, { id: f.id }); }
      if (q.get('alt') !== 'media') return json(route, { id: f.id, name: f.name, mimeType: f.mimeType, trashed: binned(f) });
      if (q.get('alt') !== 'media') return json(route, { id: f.id, name: f.name, mimeType: f.mimeType });
      const from = Number((/bytes=(\d+)-/.exec(req.headers().range || '') || [0, 0])[1]);
      if (from) seen.range++;
      return route.fulfill({ status: from ? 206 : 200, headers: { ...cors, 'Content-Type': f.mimeType }, body: f.body.subarray(from) });
    }
    if ((m = /^\/upload\/drive\/v3\/files(?:\/([^/]+))?$/.exec(url.pathname))) {   // an upload starts: where to send the pieces
      if (!signedIn) return json(route, { error: { message: 'not signed in' } }, 401);
      if (m[1] && !files.get(m[1])) return json(route, { error: { message: 'File not found' } }, 404);
      if (!m[1] && refuses.has((JSON.parse(req.postData() || '{}').parents || [])[0])) return json(route, { error: { message: 'Insufficient permissions for the specified parent.' } }, 403);
      const s = 's' + (++seq);
      sessions.set(s, { id: m[1], meta: JSON.parse(req.postData() || '{}'), parts: [] });
      return json(route, {}, 200, { Location: 'https://www.googleapis.com/upload/session/' + s });
    }
    if ((m = /^\/upload\/session\/(.+)$/.exec(url.pathname))) {
      const s = sessions.get(m[1]), range = /bytes (\d+)-(\d+)\/(\d+)/.exec(req.headers()['content-range'] || '');
      s.parts.push(req.postDataBuffer() || Buffer.alloc(0));
      if (range && Number(range[2]) + 1 < Number(range[3])) return route.fulfill({ status: 308, headers: { ...cors, Range: 'bytes=0-' + range[2] } });
      const body = Buffer.concat(s.parts);
      let f = s.id && files.get(s.id);
      const sent = range ? Number(range[3]) : 0;
      if (f) { f.body = body; f.sent = sent; f.modifiedTime = new Date(Date.now() + (++seq) * 1000).toISOString(); } else { f = put(s.meta.name, body, s.meta.parents[0], s.meta.mimeType); f.sent = sent; }
      return json(route, { id: f.id });
    }
    return json(route, { error: { message: 'not answered by the test: ' + method + ' ' + url.pathname } }, 500);
  }
  return { files, seen, refuses, worker, put, inFolder: (parent) => { const out = [], walk = (p) => { for (const f of files.values()) if (f.parent === p) { if (/folder$/.test(f.mimeType)) walk(f.id); else out.push(f); } }; walk(parent); return out; },   // its files, and those in folders inside it
    layout: (parent) => { const at = {}, walk = (p) => { for (const f of files.values()) if (f.parent === p && !binned(f)) { if (/folder$/.test(f.mimeType)) walk(f.id); else at[f.name.replace(/^Jo-[0-9a-f]{4}/, 'Jo').replace(/^(figure-\d+)\.\w+$/, '$1')] = files.get(p).name; } }; walk(parent); return at; },   // which folder each file is in
    attach: (ctx) => ctx.route(/googleapis\.com|accounts\.google\.com|googleusercontent\.com|worker\.test/, answer) };
}

(async () => {
  const d = drive();
  // A folder made by hand: the audio, the EPUB and one reader's bookmarks.
  const folder = d.put('Dog Training for Dummies', '', null, 'application/vnd.google-apps.folder');
  d.put('book.m4b', fs.readFileSync(FIX + '/book.m4b'), folder.id, 'audio/mp4');
  d.put('book.epub', fs.readFileSync(FIX + '/book.epub'), folder.id, 'application/epub+zip');
  d.put('cover.png', Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64'), folder.id, 'image/png');
  d.put('Ana-1a2b.bork.md', '---\ntitle: "Test Book"\nby: "Ana"\n---\n\n> q\n\n<!-- bork {"t":12,"created":1700000000000,"status":"done","before":"Yesterday I was a dog. Today I’m a dog. ","after":"Tomorrow I’ll probably still be a dog. Sigh! There’s so little hope for advancement.","note":"Ana liked this"} -->\n', folder.id, 'text/markdown');

  const { browser, ctx, page } = await open();
  await d.attach(ctx);
  await page.goto(BASE + 'shared.html#drive=' + folder.id);   // the link as it is sent: a page for the preview, which passes it on to the app
  await page.waitForSelector('#introDlg[open]');
  check('the link’s own page hands over to the app', page.url() === BASE);
  const guide = await page.evaluate(() => ({ note: !document.getElementById('introShared').hidden && document.getElementById('introShared').textContent, add: document.getElementById('addDlg').open }));
  check('someone new arriving by a link gets the guide, with a note that a book was shared', /shared a book with you/.test(guide.note) && !guide.add, JSON.stringify(guide));
  await page.waitForSelector('dialog.welcome', { state: 'detached' }); await page.screenshot({ path: OUT + '/shared-guide.png' });
  await page.click('#introNext');
  check('the note is only on the first step', await page.$eval('#introShared', (n) => n.hidden));
  // The step on adding a book gives way to one on what a book is made of, just before the steps about the Home Screen.
  const seen = [];
  for (;;) {
    const at = await page.evaluate(() => ({ title: document.getElementById('introTitle').textContent, body: document.getElementById('introBody').textContent, kinds: !document.getElementById('introKinds').hidden, rows: [...document.querySelectorAll('#introKinds b')].map((n) => n.textContent).join(','), fits: document.getElementById('introDlg').scrollHeight <= document.getElementById('introDlg').clientHeight + 1 }));
    seen.push(at);
    if (at.kinds) { await page.waitForTimeout(400); await page.screenshot({ path: OUT + '/shared-kinds.png' }); }
    if (await page.textContent('#introNext') !== 'Next') break;
    await page.click('#introNext');
  }
  const titles = seen.map((x) => x.title), k = seen.findIndex((x) => x.kinds), kinds = seen[k] || {};
  check('the guide says what a book is made of, in place of the step on adding one, and it fits without scrolling', !titles.includes('Add a book') && kinds.title === 'BorkMark merges multiple formats' && kinds.body === 'Just an audio file is required.' && kinds.rows === 'Audiobook,Book text,Page scan,Extras' && kinds.fits, JSON.stringify({ titles, kinds }));
  check('…just before the two steps about the app: what it is to have it as one, then how to add it',
    /^It works best as an app/.test(titles[k + 1] || '') && k + 2 === titles.length - 1 && (ENGINE !== 'webkit' || titles[k + 2] === 'Add it to your Home Screen'), JSON.stringify(titles));
  check('…its last button says so', await page.textContent('#introNext') === 'See the book');
  await page.click('#introNext');
  await page.waitForFunction(() => document.getElementById('gotTitle').textContent === 'Dog Training for Dummies' && !document.getElementById('gotGo').disabled && !!document.getElementById('gotCover').getAttribute('src'));
  const first = await page.evaluate(() => ({ sheet: document.getElementById('gotDlg').open, add: document.getElementById('addDlg').open, intro: document.getElementById('introDlg').open, holds: document.getElementById('gotHolds').textContent, link: document.getElementById('gotLink').href, hash: location.hash }));
  check('after the guide the book has a sheet of its own: its cover, title, what the folder holds and the folder’s link', first.sheet && !first.add && !first.intro && !first.hash && /^[\d.]+ MB · bookmarks from 1 reader$/.test(first.holds) && first.link === 'https://drive.google.com/drive/folders/' + folder.id, JSON.stringify(first));
  const card = await page.evaluate(() => ({ chips: [...document.querySelectorAll('#gotKinds .chip')].map((n) => n.textContent + (n.querySelector('svg') ? '' : ' (no picture)')).join(', '), link: document.getElementById('gotLink').textContent, go: document.getElementById('gotGo').textContent }));
  const handoff = await page.evaluate(() => ({ shown: !document.getElementById('gotHome').hidden, link: document.getElementById('gotCopy').dataset.link }));
  check(ENGINE === 'webkit' ? 'on an iPhone in Safari the sheet says to take the link to the Home Screen app, with a button to copy it' : 'the note about the Home Screen app is only for an iPhone in Safari',
    handoff.shown === (ENGINE === 'webkit') && handoff.link === BASE + 'shared.html#drive=' + folder.id, JSON.stringify(handoff));
  if (ENGINE === 'webkit') {
    // Someone without the app on their Home Screen: the sheet leads to how to add it, and how to bring the book along.
    await page.click('#gotHomeHow'); await page.waitForSelector('#introDlg[open]'); await page.waitForTimeout(400);
    const take = await page.evaluate(() => ({ title: document.getElementById('introTitle').textContent, copy: !document.getElementById('introCopy').hidden, label: document.getElementById('introCopy').textContent, how: document.getElementById('introHow').hidden, next: document.getElementById('introNext').textContent, back: document.getElementById('introSkip').textContent, dots: document.querySelectorAll('#introDots span').length, top: document.getElementById('introDlg').scrollTop }));
    await page.screenshot({ path: OUT + '/shared-take.png' });
    check('the sheet of a shared book leads to two steps: first the link is copied', take.title === 'It works best as an app' && take.label === 'Copy your shared book link' && take.copy && take.how && take.next === 'Next' && take.back === 'Back' && take.dots === 2 && take.top === 0, JSON.stringify(take));
    await page.click('#introNext'); await page.waitForTimeout(400);
    const home = await page.evaluate(() => ({ title: document.getElementById('introTitle').textContent, copy: document.getElementById('introCopy').hidden, colors: !document.getElementById('introIcon').hidden, steps: [...document.querySelectorAll('#introHow > li')].filter((n) => !n.hidden).map((n) => n.innerText.replace(/\s+/g, ' ').trim().slice(0, 28)), next: document.getElementById('introNext').textContent, top: document.getElementById('introDlg').scrollTop }));
    await page.screenshot({ path: OUT + '/shared-home.png' });
    check('…then the Home Screen step as it always is, its icon and colours too, ending with where the link goes', home.title === 'Add it to your Home Screen' && home.copy && home.colors && home.steps.length === 3 && /^Open BorkMark from your Hom/.test(home.steps[2]) && home.next === 'Done' && home.top === 0, JSON.stringify(home));
    await page.click('#introNext'); await page.waitForTimeout(500);
    check('…and back to the book’s sheet, not to Add a book', await page.evaluate(() => document.getElementById('gotDlg').open && !document.getElementById('introDlg').open && !document.getElementById('addDlg').open));
  }
  check('what the folder holds shows as chips; the link and the button say what they are', card.chips === 'Audiobook, Book text' && card.link === 'Google Drive folder' && card.go === 'Download to library', JSON.stringify(card));
  await page.waitForTimeout(400); await page.screenshot({ path: OUT + '/shared-add.png' });
  await page.click('#gotGo'); await page.waitForSelector('#player:not([hidden])'); await page.waitForTimeout(1500);
  const offer = await page.evaluate(() => { const c = document.querySelector('#gotDlg .joincard'); return { open: document.getElementById('gotDlg').open, head: c && c.querySelector('b').textContent, buttons: c && [...c.querySelectorAll('button')].map((n) => n.textContent).join(', '), go: getComputedStyle(document.getElementById('gotGo')).display, said: document.getElementById('gotStatus').textContent }; });
  check('once the book is in, the sheet offers a sign-in so one’s own bookmarks are shared too', offer.open && offer.head === 'Share your bookmarks too' && offer.buttons === 'Sign in with Google, Not now' && offer.go === 'none' && offer.said === 'Downloaded to your library.', JSON.stringify(offer));
  await page.screenshot({ path: OUT + '/shared-join.png' });
  await page.click('#gotDlg .joincard button.plain'); await page.waitForTimeout(400);
  check('“Not now” closes the sheet, and nothing of the offer is left in it', !(await page.$eval('#gotDlg', (n) => n.open || n.classList.contains('joined') || !!n.querySelector('.joincard'))));
  let b = (await saved(page)).books[0];
  check('the shared book is added with its audio and text', b.drive && b.drive.folder === folder.id && b.hasText && b.hasCover && b.audioName === 'book.m4b' && b.duration > 100, JSON.stringify({ drive: b.drive, text: b.hasText, name: b.audioName, duration: b.duration }));
  const played = await page.evaluate(async () => {
    const a = document.getElementById('audio'), began = performance.now();
    let refused = '';
    const player = await import('./js/player.js');
    a.addEventListener('error', () => { refused = 'error'; }, { once: true });
    player.play();   // the app's own play: a start it did not ask for is paused again
    while (!refused && a.currentTime === 0 && performance.now() - began < 6000) await new Promise((r) => setTimeout(r, 100));
    player.pause();
    return { at: a.currentTime, after: Math.round(performance.now() - began), ready: a.readyState, refused, error: a.error ? a.error.code : 0, local: a.src.startsWith('blob:') };
  });
  check('it plays from the device', played.at > 0 && played.local, JSON.stringify(played));

  // The other reader's bookmark, among one's own.
  await page.click('#markBtn'); await page.waitForTimeout(200);
  await page.evaluate(async () => { const { state } = await import('./js/state.js'); Object.assign(state.books[0].marks[0], { status: 'transcribed', transcript: 'heard words' }); });
  await page.click('#marksBtn'); await page.waitForTimeout(400);
  const cards = await page.evaluate(() => ({ theirs: [...document.querySelectorAll('#marks .mark.theirs')].map((n) => n.innerText.replace(/\s+/g, ' ')), mine: document.querySelectorAll('#marks .mark:not(.theirs)').length, count: document.getElementById('marksLabel').textContent }));
  check('another reader’s bookmark shows with their name, quote and note', cards.theirs.length === 1 && /Ana/.test(cards.theirs[0]) && /Tomorrow I’ll probably still be a dog/.test(cards.theirs[0]) && /Ana liked this/.test(cards.theirs[0]) && cards.mine === 1 && cards.count === '1', JSON.stringify(cards));
  check('their bookmark can’t be trimmed or deleted', await page.$$eval('#marks .mark.theirs .acts button', (l) => l.map((x) => x.getAttribute('aria-label')).join(',')) === 'Copy quote');
  // The order menu has a row of readers in a shared book: each can be hidden and shown again.
  await page.click('#markSort'); await page.waitForSelector('#menu .menupeople');
  check('the Bookmarks menu lists the readers, all shown', (await page.$$eval('#menu .menupeople button', (l) => l.map((n) => n.textContent + ':' + n.getAttribute('aria-pressed')).join(' '))) === 'Mine:true Ana:true');
  await page.waitForTimeout(350); await page.screenshot({ path: OUT + '/shared-filter.png' });
  // Measure at the final scale even if WebKit has only just started the menu animation.
  await page.$eval('#menu', (n) => Promise.all(n.getAnimations().map((a) => a.finished)));
  const chipWas = await page.$eval('#menu .menupeople button:has-text("Ana")', (n) => ({ w: n.getBoundingClientRect().width, tick: getComputedStyle(n.querySelector('.yes')).display !== 'none', cross: getComputedStyle(n.querySelector('.no')).display !== 'none', picture: !!n.querySelector('.avatar') }));
  await page.click('#menu .menupeople button:has-text("Ana")'); await page.waitForTimeout(200);
  const chipNow = await page.$eval('#menu .menupeople button:has-text("Ana")', (n) => ({ w: n.getBoundingClientRect().width, tick: getComputedStyle(n.querySelector('.yes')).display !== 'none', cross: getComputedStyle(n.querySelector('.no')).display !== 'none' }));
  check('a reader’s chip has their picture or initial, a tick when shown and a cross when hidden, and keeps its width', chipWas.picture && chipWas.tick && !chipWas.cross && !chipNow.tick && chipNow.cross && Math.abs(chipWas.w - chipNow.w) < 0.5, JSON.stringify({ chipWas, chipNow }));
  check('unticking a reader hides their bookmarks, and the menu stays open', (await page.$$('#marks .mark.theirs')).length === 0 && (await page.$$('#marks .mark')).length === 1 && !!(await page.$('#menu')) && await page.$eval('#markSort', (n) => n.classList.contains('on')));
  await page.click('#menu .menupeople button:has-text("Mine")'); await page.waitForTimeout(200);
  check('with everyone hidden the list says so', /hidden/.test(await page.textContent('#marks')) && (await saved(page)).books[0].drive.hide.length === 2);
  await page.click('#menu .menupeople button:has-text("Ana")'); await page.click('#menu .menupeople button:has-text("Mine")'); await page.keyboard.press('Escape'); await page.waitForTimeout(200);
  check('ticking them again brings the bookmarks back', (await page.$$('#marks .mark')).length === 2 && !(await page.$('#menu')) && await page.$eval('#marksDlg', (n) => n.open));
  const told = await page.evaluate(async () => { const { nameLabels } = await import('./js/shared.js'); return [...nameLabels(['Ana Lopez', 'James Davis', 'James Smith', 'Kim Lee', 'Kim Lowe', 'Cher'].map((name, key) => ({ key, name }))).values()].join(', '); });
  check('readers are told apart: the first name, the last initial when two share it, the whole last name when they share that too', told === 'Ana, James D., James S., Kim Lee, Kim Lowe, Cher', told);
  // A note of one's own.
  await page.click('#marks .mark:not(.theirs) button[aria-label="Add a note"]'); await page.waitForSelector('#marks .noteedit textarea');
  await page.fill('#marks .noteedit textarea', 'My own thought'); await page.click('#marks .noteedit button.primary'); await page.waitForTimeout(400);
  b = (await saved(page)).books[0];
  check('a note is saved with the bookmark and shown under it', b.marks[0].note === 'My own thought' && await page.$eval('#marks .mark:not(.theirs) .marknote', (n) => n.textContent) === 'My own thought');
  await page.screenshot({ path: OUT + '/shared-marks.png' });
  await page.click('#marksSearchBtn'); await page.fill('#marksSearchInput', 'liked'); await page.waitForTimeout(300);
  check('searching bookmarks looks in notes and the others’ bookmarks', await page.$$eval('#marks .mark', (l) => l.length === 1 && l[0].classList.contains('theirs')));
  await page.click('#marksSearchCancel'); await page.click('#marksClose'); await page.waitForTimeout(300);

  // Sending one's own: not signed in yet, so the Bookmarks heading has a button to tap.
  await page.click('#marksBtn'); await page.waitForSelector('#marksSync:not([hidden])');
  check('with bookmarks not yet sent, the heading says “Not synced” and offers to send them', await page.$eval('#marksSync', (n) => !n.classList.contains('going') && n.textContent.trim() === 'Not synced' && /tap to send/.test(n.getAttribute('aria-label')))
    && await page.$eval('#marksExport', (n) => getComputedStyle(n).display === 'none'));
  // the picture is of the fullest heading there is: the order button too, as with two bookmarks or more
  await page.$eval('#markSort', (n) => { n.hidden = false; }); await page.waitForTimeout(500); await page.screenshot({ path: OUT + '/shared-sync.png' });
  const head = await page.evaluate(() => { const r = (id) => document.getElementById(id).getBoundingClientRect(), h = document.querySelector('#marksDlg .markshead').getBoundingClientRect(); return { pill: Math.round(r('marksSync').width), right: r('marksClose').right <= h.right + 1, title: Math.round(document.querySelector('#marksDlg h2').getBoundingClientRect().width) }; });
  check('the pill and the other buttons fit in the heading', head.right && head.pill > 80 && head.title > 60, JSON.stringify(head));
  await page.$eval('#markSort', (n) => { n.hidden = true; });
  await page.click('#marksSync');
  await page.check('#consentCheck'); await page.click('#consentCancel');
  check('cancelling leaves bookmarks local', !(await saved(page)).books[0].drive.consentFor && !await page.evaluate(async () => (await import('./js/drive.js')).signedIn()));
  await page.click('#marksSync'); await agree(page); await page.waitForSelector('#marksSync', { state: 'hidden' });
  await page.click('#marksClose'); await page.waitForTimeout(300);
  await page.click('#shareBtn'); await page.waitForTimeout(400);
  const box = await page.evaluate(() => ({ shown: !document.getElementById('shareBtn').hidden && document.getElementById('shareDlg').open && document.getElementById('shareBtn').classList.contains('on'), who: document.getElementById('shareWho').innerText.replace(/\s+/g, ' '), go: document.getElementById('shareGo').hidden, sync: !document.getElementById('shareSync').hidden && document.getElementById('shareSync').dataset.state }));
  check('the link to send is to the page with the shared-book preview', await page.evaluate(async () => (await import('./js/drive.js')).linkTo('abc')) === BASE + 'shared.html#drive=abc');
  check('the Sharing sheet shows whose bookmarks are here, and that one’s own are synced', box.shown && box.go && /You 1/.test(box.who) && /A Ana 1/.test(box.who) && box.sync === 'synced', JSON.stringify(box));
  await page.screenshot({ path: OUT + '/shared-info.png' });
  check('a reader sees the map under its heading, without the sharer’s box', await page.evaluate(() => !document.getElementById('shareMap').hidden && !document.getElementById('shareMapOn').hidden && document.getElementById('shareMapCheck').hidden));
  const mine = d.inFolder(folder.id).find((f) => /^Jo-[0-9a-f]{4}\.bork\.md$/.test(f.name));
  const data = d.inFolder(folder.id).find((f) => /^Jo-[0-9a-f]{4}\.bork\.json$/.test(f.name)), read = mine ? mine.body.toString() : '', sentData = BYTES && data ? JSON.parse(data.body.toString()) : null;
  check('one’s bookmarks are published as two files of one’s own: one for the app, one for reading', !!mine && !!data && mine.name.replace('.md', '') === data.name.replace('.json', '')
    && (BYTES ? sentData.by === 'Jo' && sentData.marks.length === 1 && sentData.marks[0].note === 'My own thought' && sentData.marks[0].transcript === 'heard words' : data.sent > 100 && mine.sent > 100), d.inFolder(folder.id).map((f) => f.name).join(', '));
  if (BYTES) check('one’s name, email address and picture go up with the bookmarks', sentData.name === 'Jo Reader' && sentData.email === 'jo@example.com' && /googleusercontent/.test(sentData.photo), JSON.stringify({ name: sentData.name, email: sentData.email, photo: sentData.photo }));
  if (BYTES) check('the one for reading has only what a reader wants: no details block, no data', /^# /.test(read) && /\*\*Jo:\*\* My own thought/.test(read) && /heard words/.test(read) && !/<!--/.test(read) && !/duration:/.test(read), read.slice(0, 200).replace(/\n+/g, ' / '));
  await page.click('#consentToggle');
  await page.evaluate(async () => { const { state, save } = await import('./js/state.js'); state.books[0].marks[0].note = 'Paused'; save(true); });
  const previous = data.modifiedTime;
  await page.waitForTimeout(3500);
  check('pausing blocks automatic uploads while signed in', data.modifiedTime === previous && !(await saved(page)).books[0].drive.consentFor);
  await page.click('#consentToggle'); await agree(page);
  await page.waitForFunction(() => document.getElementById('shareSync').dataset.state === 'synced');
  // Signed in, a change goes up by itself a moment later.
  const before = d.inFolder(folder.id).find((f) => /^Jo-.*\.bork\.json$/.test(f.name)).modifiedTime;
  await page.evaluate(async () => { const { state, save } = await import('./js/state.js'); state.books[0].marks[0].note = 'Changed my mind'; save(true); });
  await page.waitForTimeout(4500);
  const sent = d.inFolder(folder.id).find((f) => /^Jo-.*\.bork\.json$/.test(f.name));
  check('a change is sent by itself while signed in', sent.modifiedTime !== before && (!BYTES || /Changed my mind/.test(sent.body.toString())) && await page.$eval('#marksSync', (n) => n.hidden) && d.inFolder(folder.id).filter((f) => /\.bork\.md$/.test(f.name)).length === 2);
  check('one’s own file is not listed as another reader’s', await page.evaluate(async () => { const { cur } = await import('./js/player.js'); return cur.shared.length === 1 && cur.shared[0].who === 'Ana'; }));
  if (BYTES) {
    // The same account on another device: a file carrying one's email address is one's own. Its
    // bookmarks are taken in, everything is sent to the one file, and the other goes to the bin.
    const again = async () => page.evaluate(async () => { const { cur } = await import('./js/player.js'), { refreshShared } = await import('./js/shared.js'); cur.sharedAt = 0; await refreshShared(cur); return { marks: cur.book.marks.map((m) => ({ t: m.t, note: m.note || '' })), others: cur.shared.map((s) => s.who) }; });
    const main = d.inFolder(folder.id).find((f) => /^Jo-.*\.bork\.json$/.test(f.name)), notes = main.parent;
    const phone = d.put('Jo-0000.bork.json', JSON.stringify({ by: 'Jo', name: 'Jo Reader', email: 'JO@example.com', marks: [{ t: 77, created: 1111, status: 'transcribed', transcript: 'from the phone' }] }), notes, 'application/json');
    const took = await again();
    await page.waitForTimeout(4500);
    const both = JSON.parse(main.body.toString()).marks;
    check('bookmarks made on another device with the same account are one’s own here', took.marks.length === 2 && took.marks.some((m) => m.t === 77) && took.others.join() === 'Ana', JSON.stringify(took));
    check('they are sent to the one file, and the other device’s file goes to the bin', both.length === 2 && phone.trashed === true, JSON.stringify({ sent: both.length, bin: phone.trashed }));
    d.files.delete(phone.id);
    // The other device then writes that file: a note changed, the bookmark at 77 deleted.
    main.body = Buffer.from(JSON.stringify({ by: 'Jo', name: 'Jo Reader', email: 'jo@example.com', marks: both.filter((k) => k.t !== 77).map((k) => ({ ...k, note: 'From the phone' })) }));
    main.modifiedTime = new Date(Date.now() + 9e6).toISOString();
    const merged = await again(), bin = (await saved(page)).trash.filter((x) => x.kind === 'mark').length;
    check('a change and a deletion made there arrive here, the deleted one in Recently deleted', merged.marks.length === 1 && merged.marks[0].note === 'From the phone' && bin === 1, JSON.stringify({ merged, bin }));
    // A device that has no record of the file (new to it, or rejoined) can't tell who changed a
    // bookmark that differs: the one changed last wins.
    const elsewhere = async (note, edited) => {
      await page.waitForTimeout(3500);   // whatever is being sent has gone
      await page.evaluate(async () => { const { cur } = await import('./js/player.js'); cur.book.drive.known = {}; });
      main.body = Buffer.from(JSON.stringify({ by: 'Jo', name: 'Jo Reader', email: 'jo@example.com', marks: JSON.parse(main.body.toString()).marks.map((k) => ({ ...k, note, edited })) }));
      main.modifiedTime = new Date(Date.parse(main.modifiedTime) + 5000).toISOString();
      return (await again()).marks[0].note;
    };
    const newer = await elsewhere('Newer elsewhere', Date.now() - 1000);
    check('with no record of the file, a note changed later elsewhere is taken', newer === 'Newer elsewhere', newer);
    await page.evaluate(async () => { const { state, save } = await import('./js/state.js'); state.books[0].marks[0].note = 'Changed my mind'; state.trash = []; save(true); });
    await page.waitForTimeout(4500);
    check('and a change made here goes back to the same file', /Changed my mind/.test(main.body.toString()) && d.inFolder(folder.id).filter((f) => /^Jo-.*\.bork\.json$/.test(f.name)).length === 1);
    const older = await elsewhere('Older elsewhere', 5);
    await page.waitForTimeout(4500);
    check('…and one changed earlier elsewhere is not: the one here is sent over it', older === 'Changed my mind' && /Changed my mind/.test(main.body.toString()), older);
  }
  await page.click('#shareClose'); await page.waitForTimeout(300);
  // Opening the same link again goes to the book that is here.
  await page.goto(BASE + '#drive=' + folder.id); await page.waitForSelector('#player:not([hidden])'); await page.waitForTimeout(600);
  check('the link of a book already here opens it', (await saved(page)).books.length === 1 && !(await page.$eval('#gotDlg', (n) => n.open)));
  // The others' bookmarks are kept for when there is no connection.
  await ctx.setOffline(true);
  const kept = await page.evaluate(async () => {
    const { cur } = await import('./js/player.js'), { loadShared } = await import('./js/shared.js');
    cur.shared = undefined; cur.sharedAt = 0;   // as when the book is opened afresh
    await loadShared(cur);
    return cur.shared ? cur.shared.map((s) => s.who + ' ' + s.marks.length).join() : 'none';
  });
  check('offline, the others’ bookmarks come from the device', kept === 'Ana 1', kept);
  await ctx.setOffline(false);
  // Drive giving no answer at all (an iPhone once had that for 12 minutes): logged, and asked again shortly.
  let silent = 1;
  const quiet = (r) => (silent-- > 0 ? r.abort('failed') : r.fallback());
  await ctx.route(/googleapis\.com\/drive\/v3\/files/, quiet);
  await page.evaluate(async () => { const { cur } = await import('./js/player.js'), { refreshShared } = await import('./js/shared.js'); cur.sharedAt = 0; await refreshShared(cur); });
  await page.waitForTimeout(6500);
  await ctx.unroute(/googleapis\.com\/drive\/v3\/files/, quiet);
  const unanswered = await logLines(page, /Google Drive did not answer|Google Drive answers again|shared bookmarks not refreshed/);
  check('a request Drive does not answer is logged', unanswered.some((l) => /did not answer \(1 in a row\): GET files\//.test(l)) && unanswered.some((l) => /not refreshed: .*no answer/.test(l)), unanswered.join(' | '));
  check('…and asked again a few seconds later', unanswered.some((l) => /answers again, after 1 request unanswered/.test(l)), unanswered.join(' | '));
  // Leaving: one's files come out of the folder, the others' bookmarks go from the book, one's own stay.
  await page.click('#shareBtn'); await page.waitForTimeout(400);
  check('a reader is offered to leave', await page.$eval('#shareStop', (n) => !n.hidden && n.textContent) === 'Leave this shared book');
  await page.click('#shareStop'); await page.click('#shareStop'); await page.waitForFunction(() => !document.getElementById('shareGo').hidden);
  b = (await saved(page)).books[0];
  const after = d.inFolder(folder.id).map((f) => f.name + (f.trashed ? ' (bin)' : '')).sort().join(', ');
  check('leaving takes one’s two files out of the folder and nobody else’s', /Ana-1a2b\.bork\.md,/.test(after) && /Jo-[0-9a-f]{4}\.bork\.json \(bin\), Jo-[0-9a-f]{4}\.bork\.md \(bin\)/.test(after) && !/book\.m4b \(bin\)/.test(after), after);
  await page.click('#shareClose'); await page.waitForTimeout(300); await page.click('#marksBtn'); await page.waitForTimeout(400);
  check('the book is ordinary again: one’s own bookmarks stay, the others’ are gone', !b.drive && b.marks.length === 1 && b.marks[0].note === 'Changed my mind' && (await page.$$('#marks .mark.theirs')).length === 0 && (await page.$$('#marks .mark')).length === 1
    && await page.$eval('#marksSync', (n) => n.hidden) && await page.$eval('#shareBtn', (n) => !n.classList.contains('on')), JSON.stringify({ drive: b.drive, marks: b.marks.length }));
  await page.click('#marksClose'); await page.waitForTimeout(300);
  // The link again: the book that is here is connected, not downloaded a second time.
  d.refuses.add(folder.id);   // from here on the folder takes no new files from this reader (see below)
  await page.click('#backBtn'); await page.waitForTimeout(600);
  await page.evaluate((id) => { location.hash = 'drive=' + id; }, folder.id);   // a link followed with the app open: no reload
  await page.waitForFunction(() => document.getElementById('gotTitle').textContent === 'Dog Training for Dummies' && !document.getElementById('gotGo').disabled);
  await page.click('#gotGo'); await page.waitForSelector('#player:not([hidden])'); await page.waitForTimeout(1500);
  b = (await saved(page)).books;
  await page.click('#marksBtn'); await page.waitForTimeout(400);
  check('the link of a book one left connects it again', b.length === 1 && b[0].drive && b[0].drive.folder === folder.id && b[0].marks.length === 1 && (await page.$$('#marks .mark.theirs')).length === 1, JSON.stringify({ books: b.length, drive: b[0].drive }));
  await page.click('#marksClose'); await page.waitForTimeout(300);
  check('reconnecting while signed in does not restore consent', !b[0].drive.consentFor);
  await page.click('#shareBtn'); await page.click('#consentToggle'); await agree(page);
  await page.waitForSelector('#shareRetry:not([hidden])');
  await page.click('#shareClose'); await page.waitForTimeout(300);
  // Google refuses a reader's files in a folder someone else made: said once, then no longer offered.
  await page.evaluate(async () => { const { state, save } = await import('./js/state.js'); state.books[0].marks[0].note = 'One more thought'; save(true); });
  await page.waitForTimeout(4500);
  await page.click('#shareBtn'); await page.waitForTimeout(400);
  const shut = await page.evaluate(() => ({ text: document.getElementById('shareAccess').hidden ? '' : document.getElementById('shareAccessText').textContent, link: (document.getElementById('shareAsk') || {}).href, ask: (document.getElementById('shareAsk') || {}).textContent, retry: !document.getElementById('shareRetry').hidden && document.getElementById('shareRetry').textContent, sync: document.getElementById('shareSync').dataset.state, pill: document.getElementById('marksSync').hidden, beta: document.getElementById('shareBeta').textContent }));
  check('a folder that refuses a reader’s bookmarks: said in the Sharing sheet, and sending is no longer offered', shut.text === 'The author has not enabled edit access for your account. Open in Drive and request edit access.' && shut.ask === 'Open in Drive' && shut.link === 'https://drive.google.com/drive/folders/' + folder.id && shut.retry === 'Check access' && shut.sync === 'closed' && shut.pill && (await saved(page)).books[0].drive.closed === true
    && d.inFolder(folder.id).filter((f) => /^Jo-/.test(f.name) && !f.trashed).length === 0, JSON.stringify(shut));
  check('the Sharing sheet says sign-in is for beta testers, and whom to write to', /beta testers/.test(shut.beta) && /james@jdavis\.dog/.test(shut.beta) && await page.$eval('#shareBeta a', (a) => a.href) === 'mailto:james@jdavis.dog');
  await page.screenshot({ path: OUT + '/shared-closed.png' });
  // Still refused: trying again says so and stays as it was. Once the sharer has given access, it goes through.
  await page.click('#shareRetry'); await page.waitForTimeout(2500);
  check('checking while still refused changes nothing', (await saved(page)).books[0].drive.closed === true && !(await page.$eval('#shareAccess', (n) => n.hidden)));
  d.refuses.delete(folder.id);
  await page.click('#shareRetry'); await page.waitForFunction(() => document.getElementById('shareAccess').hidden, null, { timeout: 15000 });
  const through = (await saved(page)).books[0].drive;
  check('once edit access is given, checking sends the bookmarks and the note goes', !through.closed && !!through.data && d.inFolder(folder.id).filter((f) => /^Jo-/.test(f.name) && !f.trashed).length === 2 && await page.$eval('#shareSync', (n) => n.dataset.state) === 'synced');
  await page.click('#shareClose');
  done(page); await browser.close();

  // Sharing a book of one's own, and someone else adding it from the link.
  const one = await open();
  await d.attach(one.ctx);
  await addBook(one.page, 'book.m4b', 'book.epub'); await one.page.waitForTimeout(1200);
  await one.page.evaluate(() => { window.signInLasts = 90; });   // this sign-in is over thirty seconds after it is given
  await one.page.click('#markBtn'); await one.page.waitForTimeout(200);
  await one.page.evaluate(async () => {
    const { state } = await import('./js/state.js'), b = state.books[0];
    Object.assign(b.marks[0], { status: 'transcribed', transcript: 'what the sharer heard', note: 'Start here' });
    // chapter names as the sharer's copy has them: one from the book's contents, one typed, and the naming finished
    b.audioChapters = b.chapters.map((c) => ({ start: c.start, title: c.title }));
    Object.assign(b.chapters[0], { title: 'The Opening', src: 'text' }); Object.assign(b.chapters[1], { title: 'My Second', src: 'you' });
    b.autoNaming = 'done'; b.anchors = [[30, 120], [90, 600]];
  });
  await one.page.click('#shareBtn'); await one.page.waitForTimeout(400);
  await one.page.screenshot({ path: OUT + '/shared-sheet.png' });
  check('a book of one’s own offers to be shared', await one.page.evaluate(() => !document.getElementById('shareBtn').classList.contains('on') && !document.getElementById('shareGo').hidden && document.getElementById('shareLinks').hidden));
  await one.page.click('#shareGo'); await one.page.click('#shareGo'); await agree(one.page); await one.page.waitForFunction(() => !document.getElementById('shareSync').hidden && document.getElementById('shareSync').dataset.state === 'synced', null, { timeout: 30000 });
  const made = (await saved(one.page)).books[0].drive, there = d.inFolder(made.folder).map((f) => f.name);
  check('sharing makes a public folder with the audio, the text, bork.json and one’s bookmarks', d.files.get(made.folder).open && ['book.m4b', 'book-text.txt', 'book-text.json', 'bork.json'].every((n) => there.includes(n)) && there.some((n) => /\.bork\.md$/.test(n)) && there.some((n) => /^figure-/.test(n)), there.join(', '));
  const note = await one.page.evaluate(() => ({ shown: !document.getElementById('shareAccess').hidden, text: document.getElementById('shareAccessText').textContent, link: document.getElementById('shareNotes').href, linkShown: !document.getElementById('shareNotes').hidden, check: document.getElementById('shareRetry').hidden }));
  const notesDir = [...d.files.values()].find((f) => f.parent === made.folder && f.name === 'Notes');
  check('the sharer is told how to let readers add bookmarks, with a link to the Notes folder', note.shown && /Readers can’t add their bookmarks yet/.test(note.text) && /Anyone with the link” → Editor/.test(note.text) && note.linkShown && note.link === 'https://drive.google.com/drive/folders/' + notesDir.id && note.check, JSON.stringify(note));
  await one.page.screenshot({ path: OUT + '/shared-access.png' });
  // Set in Drive: the reminder goes the next time the sharer's copy looks.
  notesDir.linkRole = 'writer';
  await one.page.waitForTimeout(6000);   // it looks at most every five seconds
  await one.page.evaluate(async () => { const { state, save } = await import('./js/state.js'); state.books[0].marks[0].note = 'Start here.'; save(true); });
  await one.page.waitForFunction(() => document.getElementById('shareAccess').hidden, null, { timeout: 15000 }).catch(() => {});
  check('once Notes is “Anyone with the link: Editor”, the reminder goes', await one.page.$eval('#shareAccess', (n) => n.hidden) && (await saved(one.page)).books[0].drive.open === true);
  const home = d.files.get(d.files.get(made.folder).parent), homes = [...d.files.values()].filter((f) => f.name === 'BorkMark');
  check('the book’s folder is named for the book, inside a private “BorkMark” folder', !!home && home.name === 'BorkMark' && home.parent === 'root' && !home.open && homes.length === 1 && d.files.get(made.folder).name === made.name, JSON.stringify({ home: home && home.name, open: home && home.open, book: d.files.get(made.folder).name }));
  // The map of where everyone is: the chapters as marks, the readers as dots. The sharer can turn it off.
  const bea = d.put('Bea-0001.bork.json', JSON.stringify({ by: 'Bea', name: 'Bea B', email: 'bea@example.com', at: 95, atWhen: Date.now() - 600000, marks: [{ t: 5, created: 5, status: 'transcribed', transcript: 'heard' }] }), notesDir.id, 'application/json');
  await one.page.evaluate(async () => { const { cur } = await import('./js/player.js'), { refreshShared, renderShare } = await import('./js/shared.js'); cur.sharedAt = 0; await refreshShared(cur); renderShare(); document.getElementById('shareMap').scrollIntoView({ block: 'center' }); });
  const spot = (sel) => one.page.$eval(sel, (n) => { const r = n.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + 6 }; });
  const tipAt = async (p) => { await one.page.mouse.move(p.x, p.y); return one.page.$eval('#shareMapTip', (n) => (n.hidden ? '' : n.innerText.replace(/\n+/g, ' | '))); };
  await one.page.waitForTimeout(400);   // the sheet has come to rest
  const beaAt = await spot('#shareMapTrack .who:not(.me)'), who = await tipAt(beaAt);
  await one.page.screenshot({ path: OUT + '/shared-map.png' });
  const end = await one.page.$eval('#shareMapTrack', (n) => { const r = n.getBoundingClientRect(); return { x: r.right - 2, y: r.top + 20 }; }), last = await tipAt(end);
  const map = await one.page.evaluate(async () => { const { cur } = await import('./js/player.js'); const t = document.getElementById('shareMapTrack'), card = document.querySelector('#shareDlg .sharebox'); return { shown: !document.getElementById('shareMap').hidden, below: t.getBoundingClientRect().top > card.getBoundingClientRect().bottom, marks: t.querySelectorAll('.ch').length, chapters: cur.book.chapters.length, last: cur.book.chapters.length + ' · ' + cur.book.chapters[cur.book.chapters.length - 1].title, dots: t.querySelectorAll('.who').length, sw: !document.getElementById('shareMapCheck').hidden && document.getElementById('shareMapOn').getBoundingClientRect().bottom <= t.getBoundingClientRect().top + 2 && /shared reading progress/i.test(document.getElementById('shareMapOn').innerText) }; });
  check('the Sharing sheet maps where everyone is, under the card: a mark for each chapter and a dot for each reader', map.shown && map.below && map.marks === map.chapters && map.dots === 2 && map.sw, JSON.stringify(map));
  check('a pointer over the map names the reader or the chapter under it, in a bubble', /^Bea \| 1:35 · 2 · .* · 10 min ago$/.test(who) && last === map.last, who + ' / ' + last);
  await one.page.mouse.move(5, 5);
  await one.page.click('#shareMapCheck'); await one.page.waitForTimeout(4500);
  const manifest = () => JSON.parse(d.inFolder(made.folder).find((f) => f.name === 'bork.json').body.toString());
  check('the sharer can turn the map off for everyone', await one.page.$eval('#shareMap', (n) => n.hidden) && (!BYTES || manifest().progress === false), BYTES ? String(manifest().progress) : '');
  await one.page.click('#shareMapCheck'); await one.page.waitForTimeout(4500);
  check('…and on again', !(await one.page.$eval('#shareMap', (n) => n.hidden)) && (!BYTES || manifest().progress === undefined));
  d.files.delete(bea.id);
  await one.page.evaluate(async () => { const { cur } = await import('./js/player.js'), { refreshShared } = await import('./js/shared.js'); cur.sharedAt = 0; await refreshShared(cur); });
  // Another device, which remembers nothing: the folder is found by its name and used again.
  const again = await one.page.evaluate(async () => { const { settings } = await import('./js/state.js'), drive = await import('./js/drive.js'); const had = settings.driveHome; return { had, found: await drive.findFolder('BorkMark'), there: await drive.exists(had), gone: await drive.exists('nosuchfolder1234567890') }; });
  check('the “BorkMark” folder is found again by name, and a deleted one is known to be gone', again.found === home.id && again.had === home.id && again.there && !again.gone, JSON.stringify(again));
  const tidyNow = (lay) => lay['book.m4b'] === made.name && lay['book-text.txt'] === made.name && lay['Jo.bork.md'] === 'Notes' && lay['figure-0'] === 'Figures'
    && lay['Jo.bork.json'] === 'BorkMark data' && lay['bork.json'] === 'BorkMark data' && lay['book-text.json'] === 'BorkMark data';
  check('the folder is laid out for people: the book at the top, then Notes, Figures and the app’s own files in folders', tidyNow(d.layout(made.folder)) && d.inFolder(made.folder).some((f) => /^figure-0\.(png|jpg|gif|svg|webp)$/.test(f.name)), JSON.stringify(d.layout(made.folder)));
  const audio = d.inFolder(made.folder).find((f) => f.name === 'book.m4b');
  check('the audio arrives whole', BYTES ? audio.body.equals(fs.readFileSync(FIX + '/book.m4b')) : audio.sent === fs.statSync(FIX + '/book.m4b').size, 'sent ' + audio.sent);
  // The sign-in has lapsed: a change waits, and the heading says to tap.
  await one.page.waitForTimeout(30500);
  const waited = d.inFolder(made.folder).find((f) => /\.bork\.json$/.test(f.name)).modifiedTime;
  await one.page.evaluate(async () => { const { state, save } = await import('./js/state.js'); state.books[0].marks[0].note = 'Start here, then'; save(true); });
  await one.page.waitForTimeout(4000);
  await one.page.click('#shareClose'); await one.page.waitForTimeout(300); await one.page.click('#marksBtn'); await one.page.waitForTimeout(300);
  check('once the sign-in has lapsed a change waits, and the heading offers to send it', d.inFolder(made.folder).find((f) => /\.bork\.json$/.test(f.name)).modifiedTime === waited && await one.page.$eval('#marksSync', (n) => !n.hidden && !n.classList.contains('going')));
  await one.page.click('#marksSync'); await one.page.waitForSelector('#marksSync', { state: 'hidden' });
  check('a tap signs in again and sends it', d.inFolder(made.folder).find((f) => /\.bork\.json$/.test(f.name)).modifiedTime !== waited);
  await one.page.click('#marksClose'); await one.page.waitForTimeout(300);
  // Signed in again, a chapter renamed by the sharer goes up in bork.json.
  const wrote = d.inFolder(made.folder).find((f) => f.name === 'bork.json').modifiedTime;
  await one.page.evaluate(async () => { const { state, save } = await import('./js/state.js'); state.books[0].chapters[0].title = 'The Real Opening'; save(true); });
  await one.page.waitForTimeout(4500);
  const json = d.inFolder(made.folder).filter((f) => f.name === 'bork.json');
  check('the sharer’s chapter names are kept up to date in the folder', json.length === 1 && json[0].modifiedTime !== wrote && (!BYTES || JSON.parse(json[0].body.toString()).chapters[0].title === 'The Real Opening'));
  // A folder from before it had folders inside: everything at the top. The sharer's copy puts it in order.
  for (const f of d.inFolder(made.folder)) f.parent = made.folder;
  for (const f of [...d.files.values()]) if (f.parent === made.folder && /folder$/.test(f.mimeType)) d.files.delete(f.id);
  await one.page.evaluate(async () => { const { state, save } = await import('./js/state.js'), at = state.books[0].drive; at.layout = undefined; at.dirs = undefined; save(true); });
  await one.page.waitForTimeout(6000);
  check('an older folder, laid out flat, is put in order by the sharer’s copy', tidyNow(d.layout(made.folder)) && (await saved(one.page)).books[0].drive.layout === 2, JSON.stringify(d.layout(made.folder)));
  const figures = await one.page.textContent('#figsLabel');

  const two = await open();
  await d.attach(two.ctx);
  if (BYTES) {
    await two.page.goto(BASE + '#drive=' + made.folder);
    await two.page.click('#introSkip');
    await two.page.waitForFunction(() => !document.getElementById('gotGo').disabled && /MB/.test(document.getElementById('gotHolds').textContent));
    check('a book shared from the app says how long it is', /^3m · [\d.]+ MB/.test(await two.page.textContent('#gotHolds')), await two.page.textContent('#gotHolds'));
    await two.page.click('#gotGo'); await two.page.waitForSelector('#player:not([hidden])'); await two.page.waitForTimeout(1500);
    await two.page.click('#gotDlg .joincard button.plain'); await two.page.waitForTimeout(400);   // not now
    const got = (await saved(two.page)).books[0];
    check('someone else gets the book from the link: details, text and figures as shared', got.hasText && got.title === made.name && (await two.page.textContent('#figsLabel')) === figures && got.hasCover === there.includes('cover.jpg'),
      JSON.stringify({ title: got.title, text: got.hasText, figures: await two.page.textContent('#figsLabel'), cover: got.hasCover }));
    await two.page.click('#searchBtn'); await two.page.keyboard.type('lazy d'); await two.page.waitForTimeout(600);
    check('the shared text can be searched', (await two.page.$$('#searchResults .hit')).length > 0);
    await two.page.click('#searchClose'); await two.page.waitForTimeout(300);
    await two.page.click('#marksBtn'); await two.page.waitForTimeout(400);
    const names = { chapters: got.chapters.map((c) => c.title + '/' + c.src).join(', '), naming: got.autoNaming, anchors: (got.anchors || []).length, kept: !!got.audioChapters };
    check('with the sharer’s chapter names, so nothing is listened to again', names.chapters === 'The Real Opening/text, My Second/shared' && names.naming === 'done' && names.anchors === 2 && names.kept, JSON.stringify(names));
    // A name the sharer changes later arrives at the next look; one typed here stays.
    const later = d.inFolder(made.folder).find((f) => f.name === 'bork.json'), info = JSON.parse(later.body.toString());
    info.chapters[0].title = 'Opening, Revised'; info.chapters[1].title = 'Their Second';
    later.body = Buffer.from(JSON.stringify(info)); later.modifiedTime = new Date(Date.now() + 9e6).toISOString();
    const renamed = await two.page.evaluate(async () => {
      const { cur } = await import('./js/player.js'), { refreshShared } = await import('./js/shared.js');
      Object.assign(cur.book.chapters[1], { title: 'Mine', src: 'you' });
      cur.sharedAt = 0; await refreshShared(cur);
      return cur.book.chapters.map((c) => c.title).join(', ');
    });
    check('a later change to the sharer’s names arrives; a chapter named here stays', renamed === 'Opening, Revised, Mine', renamed);
    // The sharer's book details too, unless this reader typed their own.
    const later2 = d.inFolder(made.folder).find((f) => f.name === 'bork.json'), info2 = JSON.parse(later2.body.toString());
    info2.title = 'A Better Title'; info2.author = 'Someone Else';
    later2.body = Buffer.from(JSON.stringify(info2)); later2.modifiedTime = new Date(Date.now() + 9.5e6).toISOString();
    const details = await two.page.evaluate(async () => {
      const { cur } = await import('./js/player.js'), { refreshShared } = await import('./js/shared.js');
      cur.book.edited = { ...(cur.book.edited || {}), author: 'My Own Author' };
      cur.sharedAt = 0; await refreshShared(cur);
      return { title: cur.book.title, author: cur.book.author, shown: document.getElementById('title').textContent };
    });
    check('the sharer’s change to the book’s details arrives; a detail typed here stays', details.title === 'A Better Title' && details.author === 'My Own Author' && /A Better Title/.test(details.shown), JSON.stringify(details));
    // A piece the sharer adds or replaces after sharing (here a page scan) goes into the folder, and comes to the others at their next look.
    await one.page.evaluate(() => document.getElementById('infoBtn').click()); await one.page.waitForTimeout(300);
    await one.page.setInputFiles('#pageFile', FIX + '/extras.pdf'); await one.page.waitForTimeout(6000);
    const sentScan = d.inFolder(made.folder).find((f) => f.name === 'extras.pdf'), sentInfo = manifest();
    check('a page scan the sharer adds after sharing goes into the folder, and bork.json names it', !!sentScan && sentInfo.files.pages === 'extras.pdf' && sentInfo.changed && sentInfo.changed.pages > 0, JSON.stringify({ file: !!sentScan, files: sentInfo.files.pages, changed: sentInfo.changed }));
    await one.page.evaluate(() => document.getElementById('infoClose').click());
    const took = await two.page.evaluate(async () => {
      const { cur } = await import('./js/player.js'), { refreshShared } = await import('./js/shared.js');
      cur.sharedAt = 0; await refreshShared(cur);
      return { has: !!cur.book.hasPagePdf, name: cur.book.pageSrcName, pages: !!cur.pageSrc, seen: (cur.book.drive.pieces || {}).pages };
    });
    check('…and another reader’s copy takes it in at its next look', took.has && took.name === 'extras.pdf' && took.pages && took.seen === sentInfo.changed.pages, JSON.stringify(took));
    const theirs = await two.page.$$eval('#marks .mark.theirs', (l) => l.map((n) => n.innerText.replace(/\s+/g, ' ')));
    const whose = await two.page.$eval('#marks .mark.theirs .marktop', (n) => ({ name: n.querySelector('.who').textContent, hint: n.querySelector('.who').title, picture: n.querySelector('img.avatar') ? n.querySelector('img.avatar').src : '' }));
    await two.page.click('#marks .mark.theirs .who'); await two.page.waitForTimeout(200);
    check('with their picture, and their full name and email address on hover or at a tap', whose.name === 'Jo' && whose.hint === 'Jo Reader · jo@example.com' && /googleusercontent/.test(whose.picture) && /jo@example\.com/.test(await two.page.evaluate(() => document.body.innerText)), JSON.stringify(whose));
    await two.page.screenshot({ path: OUT + '/shared-names.png' });
    check('and sees the sharer’s bookmark and note', theirs.length === 1 && /Jo/.test(theirs[0]) && /what the sharer heard/.test(theirs[0]) && /Start here, then/.test(theirs[0]), JSON.stringify(theirs));
    // The folder disappears (the sharer binned it): said in the Sharing sheet, nothing thrown away.
    d.files.get(made.folder).trashed = true;
    await two.page.evaluate(async () => { const { cur } = await import('./js/player.js'), { refreshShared } = await import('./js/shared.js'); cur.sharedAt = 0; await refreshShared(cur); });
    await two.page.click('#marksClose'); await two.page.waitForTimeout(300); await two.page.click('#shareBtn'); await two.page.waitForTimeout(400);
    const lost = await two.page.evaluate(() => ({ text: document.getElementById('shareText').textContent, link: document.getElementById('shareLinks').hidden, sync: document.getElementById('shareSync').hidden, stop: !document.getElementById('shareStop').hidden }));
    check('a folder that has gone is said to be gone, with only leaving offered', /can’t be found/.test(lost.text) && lost.link && lost.sync && lost.stop && (await saved(two.page)).books[0].drive.gone === true, JSON.stringify(lost));
    await two.page.screenshot({ path: OUT + '/shared-gone.png' });
    d.files.get(made.folder).trashed = false;
    await two.page.evaluate(async () => { const { cur } = await import('./js/player.js'), { refreshShared } = await import('./js/shared.js'); cur.sharedAt = 0; await refreshShared(cur); });
    check('when the folder comes back, so does the sharing', !(await saved(two.page)).books[0].drive.gone && !(await two.page.$eval('#shareLinks', (n) => n.hidden || n.querySelector('#shareCopy').hidden)));
    await two.page.click('#shareClose'); await two.page.waitForTimeout(300);
    await two.page.click('#backBtn'); await two.page.waitForTimeout(600);
  } else {
    console.log('  skip adding a book from a folder the app made (see BYTES)');
    await two.page.goto(BASE); await two.page.click('#introSkip'); await two.page.waitForTimeout(400);
  }
  // A wrong link says so, in the sheet a link opens.
  await two.page.evaluate(() => { location.hash = 'drive=nosuchfolder1234567890'; });
  await two.page.waitForFunction(() => document.getElementById('gotStatus').className === 'warn');
  check('a folder that isn’t shared says so, and can’t be added', /Anyone with the link/.test(await two.page.textContent('#gotStatus')) && await two.page.$eval('#gotGo', (n) => n.disabled) && await two.page.$eval('#gotDlg', (n) => n.open));
  await two.page.click('#gotClose'); await two.page.waitForTimeout(350);
  // Add a book has no field for a link: a button takes one that was copied.
  await two.page.click('#addBtn'); await two.page.waitForTimeout(400);
  check('Add a book has a button for a copied link, and no field', await two.page.evaluate(() => !document.getElementById('addLink') && !document.getElementById('addPaste').hidden && document.getElementById('addGo').disabled));
  if (ENGINE === 'chromium') {   // only Chromium lets a test put something on the clipboard
    await two.ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
    await two.page.evaluate(() => navigator.clipboard.writeText('supercalifragilisticexpialidocious'));
    await two.page.click('#addPaste'); await two.page.waitForTimeout(300);
    check('with no link copied, the button itself says so, and the sheet stays', await two.page.textContent('#addPasteText') === 'No BorkMark or Drive link detected' && await two.page.$eval('#addPaste', (n) => n.classList.contains('no')) && await two.page.$eval('#addDlg', (n) => n.open));
    await two.page.waitForTimeout(3200);
    check('…then goes back to what it was', await two.page.textContent('#addPasteText') === 'Add shared book from clipboard' && await two.page.$eval('#addPaste', (n) => !n.classList.contains('no')));
    await two.page.evaluate((id) => navigator.clipboard.writeText('Here it is https://drive.google.com/drive/folders/' + id + '?usp=sharing'), folder.id);
    await two.page.click('#addPaste');
    await two.page.waitForFunction(() => document.getElementById('gotTitle').textContent === 'Dog Training for Dummies');
    check('with a link copied, the book’s own sheet opens', await two.page.evaluate(() => document.getElementById('gotDlg').open && !document.getElementById('addDlg').open));
    await two.page.click('#gotClose'); await two.page.waitForTimeout(350);
  } else { await two.page.click('#addCancel'); await two.page.waitForTimeout(350); }
  done(two.page); await two.browser.close();

  // The sharer stops sharing: the book's folder goes to the bin, and the book can be shared afresh.
  await one.page.click('#shareBtn'); await one.page.waitForTimeout(400);
  check('the sharer is offered to stop sharing', await one.page.$eval('#shareStop', (n) => !n.hidden && n.textContent) === 'Stop sharing');
  await one.page.click('#shareStop'); await one.page.click('#shareStop'); await one.page.waitForFunction(() => !document.getElementById('shareGo').hidden);
  const stopped = (await saved(one.page)).books[0];
  check('stopping moves the book’s folder to the bin, not the “BorkMark” folder, and keeps the book and its bookmarks', d.files.get(made.folder).trashed === true && !home.trashed && !stopped.drive && stopped.marks.length === 1 && stopped.hasText,
    JSON.stringify({ folder: d.files.get(made.folder).trashed, home: home.trashed, drive: stopped.drive }));
  done(one.page); await one.browser.close();

  // A sign-in the worker keeps: Google's window gives a code, the worker gives back the sign-in
  // and, sealed, what renews it; from then on the app signs in by itself.
  {
  const stays = await open();
  await d.attach(stays.ctx);
  d.worker.keeps = true; d.worker.asked.length = 0;
  await stays.page.addInitScript(() => { window.workerAnswers = true; });
  await stays.page.goto(BASE); await stays.page.waitForTimeout(600);
  const signed = () => stays.page.evaluate(async () => { const drive = await import('./js/drive.js'); return { in: drive.signedIn(), kept: localStorage.getItem('borkmark.google'), window: !!window.google }; });
  await stays.page.evaluate(async () => { await (await import('./js/drive.js')).signIn(); });
  const first = await signed();
  check('with the worker set up for it, a sign-in goes through the worker and is kept on the device, sealed', first.in && first.kept === 'sealed-1' && d.worker.asked.join() === '/google,/google/code', JSON.stringify(first) + ' ' + d.worker.asked);
  d.worker.asked.length = 0;
  await stays.page.reload(); await stays.page.waitForTimeout(800);
  const second = await signed();
  check('opened again, the app is signed in by itself, without Google’s window', second.in && !second.window && d.worker.asked.join() === '/google/token', JSON.stringify(second) + ' ' + d.worker.asked);
  d.worker.takenBack = true;
  await stays.page.reload(); await stays.page.waitForTimeout(800);
  const third = await signed();
  check('a sign-in taken back at Google is forgotten', !third.in && third.kept === null, JSON.stringify(third));
  d.worker.takenBack = false; d.worker.asked.length = 0;
  await stays.page.evaluate(async () => { const drive = await import('./js/drive.js'); await drive.signIn(); drive.signOut(); });
  await stays.page.waitForTimeout(300);
  const fourth = await signed();
  check('signing out forgets it here and tells the worker', !fourth.in && fourth.kept === null && d.worker.asked.includes('/google/out'), JSON.stringify(fourth) + ' ' + d.worker.asked);
  done(stays.page); await stays.browser.close();
  }

  // The offer after a download, taken: signed in, and the folder takes the reader's bookmarks.
  // Then the same in a folder that refuses them, and the account in the Sharing sheet.
  for (const closed of [false, true]) {
    const r = await open();
    await d.attach(r.ctx);
    // Refused: the folder takes no new file, and this reader has none there yet.
    if (closed) { d.refuses.add(folder.id); for (const f of d.inFolder(folder.id)) if (/^Jo-/.test(f.name)) d.files.delete(f.id); } else d.refuses.delete(folder.id);
    await r.page.goto(BASE + '#drive=' + folder.id);
    await r.page.click('#introSkip');
    await r.page.waitForFunction(() => !document.getElementById('gotGo').disabled);
    await r.page.click('#gotGo'); await r.page.waitForSelector('#gotDlg .joincard', { timeout: 60000 });
    await r.page.click('#gotDlg .joincard button.primary'); await agree(r.page);
    if (!closed) {
      await r.page.waitForFunction(() => !document.getElementById('gotDlg').open, null, { timeout: 15000 }).catch(() => {});
      const at = (await saved(r.page)).books[0].drive;
      check('signing in from the offer sends one’s bookmarks file and closes the sheet', !(await r.page.$eval('#gotDlg', (n) => n.open)) && !!at.data && !at.closed && await r.page.textContent('#toast') === 'Signed in: your bookmarks are shared as you make them', JSON.stringify(at));
    } else {
      await r.page.waitForFunction(() => !!document.querySelector('#gotDlg .joincard a'), null, { timeout: 15000 }).catch(() => {});
      const said = await r.page.evaluate(() => { const c = document.querySelector('#gotDlg .joincard'), a = c.querySelector('a'); const b = c.querySelector('button.primary'); return { text: c.querySelector('p').textContent, ask: a && a.textContent, icon: !!(a && a.querySelector('svg')), oneRow: !!(a && b) && Math.abs(a.getBoundingClientRect().top - b.getBoundingClientRect().top) < 4 && b.getBoundingClientRect().right <= c.getBoundingClientRect().right, link: a && a.href, open: [...c.querySelectorAll('button')].map((n) => n.textContent).join(', ') }; });
      check('in a folder that refuses the reader, the offer says so and points to Drive to ask', said.text === 'The author has not enabled edit access for your account.' && said.ask === 'Request edit access' && said.icon && said.oneRow && said.link === 'https://drive.google.com/drive/folders/' + folder.id && said.open === 'Open the book', JSON.stringify(said));
      await r.page.screenshot({ path: OUT + '/shared-join-closed.png' });
      await r.page.click('#gotDlg .joincard button.primary'); await r.page.waitForTimeout(400);
      check('…and “Open the book” closes the sheet', !(await r.page.$eval('#gotDlg', (n) => n.open)));
    }
    await r.page.click('#shareBtn'); await r.page.waitForTimeout(400);
    const account = () => r.page.evaluate(() => ({ shown: !document.getElementById('shareAccount').hidden, name: document.getElementById('accountName').textContent, mail: document.getElementById('accountMail').textContent, button: document.getElementById('accountBtn').textContent, face: !!document.querySelector('#accountFace .avatar') }));
    const inNow = await account();
    check('the Sharing sheet says who is signed in to Google' + (closed ? ' (refused folder)' : ''), inNow.shown && inNow.name === 'Jo Reader' && inNow.mail === 'jo@example.com' && inNow.button === 'Sign out' && inNow.face, JSON.stringify(inNow));
    if (closed) {
      await r.page.screenshot({ path: OUT + '/shared-account.png' });
      await r.page.click('#accountBtn'); await r.page.waitForTimeout(300);
      const out = await account();
      await r.page.screenshot({ path: OUT + '/shared-account-out.png' });
      check('signing out there leaves the offer to sign in', out.name === 'Not signed in to Google' && out.button === 'Sign in with Google' && !(await r.page.evaluate(async () => (await import('./js/drive.js')).signedIn())), JSON.stringify(out));
      await r.page.click('#accountBtn'); await agree(r.page); await r.page.waitForFunction(() => document.getElementById('accountName').textContent === 'Jo Reader', null, { timeout: 15000 }).catch(() => {});
      check('…and signing in there shows the account again', (await account()).name === 'Jo Reader');
    }
    await r.page.click('#shareClose'); await r.page.waitForTimeout(300);
    done(r.page); await r.browser.close();
  }
  d.refuses.delete(folder.id);
})();
