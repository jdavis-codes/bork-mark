// Nothing is lost on the way from the version people have to this one, about 40 s. A book is added,
// bookmarked and listened to on the old version (OLD_DIR: a checkout of it, by default the released
// one), served at an address of its own; then this version is served at the same address to the same
// browser profile, and everything must still be there: the book, its bookmark, the place, the
// settings, its files, and it must open. Then the library's record is taken away, as an iPhone once
// did, and must come back by itself (heal.js), from the copy kept with the files, and without it.
const path = require('path');
const { spawn } = require('child_process');
const playwright = require('playwright');
const { ENGINE, FIX, check, done } = require('./lib');
const OLD = process.env.OLD_DIR, NEW = path.join(__dirname, '..'), PORT = 8766, AT = 'http://localhost:' + PORT + '/';
const profile = require('fs').mkdtempSync(require('os').tmpdir() + '/borkmark-upgrade-');

async function serve(dir) {
  const p = spawn('python3', ['-m', 'http.server', String(PORT), '--directory', dir], { stdio: 'ignore' });
  for (let i = 0; i < 40; i++) { try { if ((await fetch(AT)).ok) return p; } catch (e) { /* not up yet */ } await new Promise((r) => setTimeout(r, 250)); }
  throw new Error('could not serve ' + dir);
}
async function launch() {
  const ctx = ENGINE === 'webkit' ? await playwright.webkit.launchPersistentContext(profile, { ...playwright.devices['iPhone 15'], serviceWorkers: 'block' })
    : await playwright.chromium.launchPersistentContext(profile, { viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: 'block', args: ['--autoplay-policy=no-user-gesture-required'] });
  const page = ctx.pages()[0] || await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  await page.route(/transformers|onnxruntime|huggingface/, (r) => r.abort());   // no speech model
  await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = '#modelFail { display: none !important; }'; document.head.append(s); }));
  return { ctx, page };
}
// What is kept: the record, and whether the book's files are on the device.
const kept = (page) => page.evaluate(async () => {
  const s = JSON.parse(localStorage.getItem('borkmark.v1') || '{"books":[]}'), b = s.books[0];
  if (!b) return { books: 0 };
  const { stored } = await import('./js/storage.js');
  const size = async (name) => { const f = await stored(b.id, name); return f ? f.size : 0; };
  return { books: s.books.length, id: b.id, title: b.title, marks: b.marks.map((m) => m.id + '@' + Math.round(m.t)).join(), place: Math.round(b.position || 0), skipBack: (s.settings || {}).skipBack,
    audio: await size('audio'), text: await size('text') };
});
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

(async () => {
  // ---- on the old version ----
  let server = await serve(OLD), { ctx, page } = await launch();
  await page.goto(AT);
  await page.waitForTimeout(800);
  for (const sel of ['#introSkip', 'dialog.welcome button']) { const b = await page.$(sel); if (b && await b.isVisible()) { await b.click().catch(() => {}); await page.waitForTimeout(300); } }
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  if (!(await page.$eval('#addDlg', (d) => d.open))) await page.click('#addBtn');
  await page.setInputFiles('#addAudio', FIX + '/book.m4b'); await page.setInputFiles('#addText', FIX + '/book.epub');
  await page.click('#addGo'); await page.waitForSelector('#player:not([hidden])', { timeout: 60000 }); await page.waitForTimeout(2500);
  await page.evaluate(() => { document.getElementById('audio').currentTime = 40; }); await page.waitForTimeout(500);
  await page.click('#markBtn'); await page.waitForTimeout(800);
  await page.evaluate(async () => { const { settings, save } = await import('./js/state.js'); settings.skipBack = 45; save(true); });
  await page.waitForTimeout(500);
  const before = await kept(page);
  check('on the old version: a book with its text, a bookmark, a place and a setting', before.books === 1 && /@/.test(before.marks) && before.place >= 39 && before.skipBack === 45 && before.audio > 0 && before.text > 0, JSON.stringify(before));
  await ctx.close(); server.kill();
  await new Promise((r) => setTimeout(r, 500));

  // ---- the same profile, on this version ----
  server = await serve(NEW); ({ ctx, page } = await launch());
  await page.goto(AT); await page.waitForTimeout(3000);
  const after = await kept(page);
  check('on this version nothing is lost: the book, its bookmark, the place, the setting, its files', same(before, after), JSON.stringify(after));
  const said = await page.evaluate(() => (JSON.parse(localStorage.getItem('borkmark.log')) || []).filter((l) => /library record|put back in the library|restored from/.test(l)).join(' | '));
  check('the record was found as it was left (nothing had to be healed)', /library record: ok, 1 books/.test(said) && !/put back|restored/.test(said), said);
  if (!(await page.$eval('#player', (n) => n.hidden))) await page.click('#backBtn').catch(() => {});
  await page.waitForTimeout(600);
  await page.click('#books > li .book'); await page.waitForSelector('#player:not([hidden])'); await page.waitForTimeout(2500);
  const open = await page.evaluate(async () => { const { cur } = await import('./js/player.js'); return { title: document.getElementById('title').textContent.trim(), text: !!(cur && cur.text), marks: cur ? cur.book.marks.length : -1, at: Math.round(document.getElementById('audio').currentTime) }; });
  check('the book opens there, with its text, at its place', open.text && open.marks === 1 && Math.abs(open.at - before.place) <= 2, JSON.stringify(open));

  // ---- the record lost, as an iPhone once lost it ----
  await page.waitForTimeout(4000);   // the copy kept with the files is written a moment after a save
  const whole = await kept(page);
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); Storage.prototype.setItem = () => {}; });
  await page.reload(); await page.waitForTimeout(4000);
  const healed = await kept(page);
  check('a lost record comes back by itself from the copy kept with the files', same({ ...whole, place: 0 }, { ...healed, place: 0 }), JSON.stringify(healed));
  await page.evaluate(async () => { const root = await navigator.storage.getDirectory(); await root.removeEntry('library', { recursive: true }); localStorage.clear(); sessionStorage.clear(); Storage.prototype.setItem = () => {}; });
  await page.reload(); await page.waitForTimeout(4500);
  const rebuilt = await kept(page);
  check('with the copy gone too, the book is put back from its files (without its bookmarks)', rebuilt.books === 1 && rebuilt.id === before.id && rebuilt.audio === before.audio && rebuilt.text === before.text, JSON.stringify(rebuilt));
  // ---- files with no book: counted in Settings, and cleared from there ----
  await page.evaluate(async () => { Storage.prototype.setItem = Object.getPrototypeOf(localStorage).constructor.prototype.setItem; });
  await page.reload(); await page.waitForTimeout(2500);
  const stray = await page.evaluate(async () => {
    const { store, stored } = await import('./js/storage.js'), { state } = await import('./js/state.js'), { leftovers } = await import('./js/heal.js');
    const none = (await leftovers()).length;
    await store('write', '11111111-2222-3333-4444-555555555555', 'audio', await stored(state.books[0].id, 'audio'));
    return { none, now: (await leftovers()).length };
  });
  await page.reload(); await page.waitForTimeout(2500);
  const books = await page.evaluate(async () => (await import('./js/state.js')).state.books.length);
  await page.evaluate(() => document.getElementById('settingsBtn').click()); await page.waitForTimeout(800);
  const offered = await page.evaluate(() => !document.getElementById('leftField').hidden && document.getElementById('leftNote').textContent);
  await page.evaluate(() => document.getElementById('leftInspect').click()); await page.waitForTimeout(800);
  const seen = await page.evaluate(() => { const d = document.getElementById('leftDlg'), r = d.open && document.querySelectorAll('#leftList section').length + ' ' + /the audiobook/.test(d.textContent); document.getElementById('leftClose').click(); return r; });
  await page.waitForTimeout(500);
  await page.evaluate(() => document.getElementById('leftClear').click()); await page.waitForTimeout(1200);
  const cleared = await page.evaluate(async () => ({ left: (await (await import('./js/heal.js')).leftovers()).length, hidden: document.getElementById('leftField').hidden, books: (await import('./js/state.js')).state.books.length }));
  check('files with no book are not made a book beside a whole record; Settings (Recently deleted) offers them, lists what they are and clears them, and the library is untouched',
    stray.none === 0 && stray.now === 1 && books === 1 && /KB|MB/.test(offered || '') && seen === '1 true' && cleared.left === 0 && cleared.hidden && cleared.books === 1, JSON.stringify({ stray, books, offered, seen, cleared }));
  done(page);
  await ctx.close(); server.kill();
})().catch((err) => { console.log('  FAIL upgrade: ' + ((err && err.message) || err).split('\n')[0]); process.exit(1); });
