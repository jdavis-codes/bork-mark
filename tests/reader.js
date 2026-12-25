// Desktop reading: one scrollbar for a long book, independent of the audio.
const { open, addBook, check, done } = require('./lib');

(async () => {
  const { browser, page } = await open({ touch: false });
  try {
    await page.setViewportSize({ width: 1440, height: 840 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await addBook(page, 'book.m4b', 'book.txt');
    await page.waitForSelector('#followText .sent.now');
    await page.evaluate(async () => {
      const { cur } = await import('./js/player.js'), { buildBook } = await import('./js/text/book.js');
      const { store } = await import('./js/storage.js');
      const canvas = document.createElement('canvas');
      canvas.width = 200; canvas.height = 280;
      await store('write', cur.book.id, 'img-0', await new Promise((resolve) => canvas.toBlob(resolve)));
      const words = 'The bridge over the river leads to a small stone house with a red door. ';
      const caption = 'Figure 2.3: The river';
      cur.text = buildBook(Array.from({ length: 400 }, (_, i) =>
        i === 198 ? caption : 'Paragraph ' + i + '. ' + words.repeat(1 + i % 4)).join('\n\n'));
      const at = cur.text.text.indexOf('Paragraph 200.');
      cur.meta.pages = [{ at: cur.text.text.indexOf('Paragraph 199.'), label: '120' }, { at, label: '121' }];
      cur.meta.figures = [{ at: cur.text.text.indexOf(caption), kind: 'image', img: 0, cap: caption },
        { at, kind: 'table', cap: 'River distances', rows: [['Bank', 'Miles'], ['West', '20']] }];
      const k = cur.text.starts.indexOf(at);
      cur.book.anchors = [[0, 0], [90, at]];
      cur.book.marks = [{ id: 'm', created: Date.now(), status: 'done', t: 90, loc: [k - 5, k, k + 5],
        before: cur.text.text.slice(at - 23, at), after: cur.text.text.slice(at, at + 70), note: 'Beside the river' }];
    });
    await page.waitForFunction(() => document.querySelector('#followText .now')?.textContent.includes('Paragraph 0.'));
    const area = page.locator('#followText');
    const visible = () => area.evaluate((box) => {
      const view = box.getBoundingClientRect();
      return [...box.querySelectorAll('.readblock p')].filter((n) => {
        const r = n.getBoundingClientRect();
        return r.bottom > view.top && r.top < view.bottom;
      }).map((n) => Number(n.textContent.match(/Paragraph (\d+)/)?.[1]));
    });
    const seek = (n) => page.evaluate(async (t) => (await import('./js/player.js')).seek(t), n);
    const tick = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
    const move = async (n) => { await area.evaluate((box, dy) => { box.scrollTop += dy; }, n); await tick(); };
    await area.evaluate((box) => box.dispatchEvent(new WheelEvent('wheel', { deltaY: 450 })));
    const walk = async (dir) => {
      let previous = await visible();
      for (let i = 0; i < 26; i++) {
        await move(dir * 450);
        const next = await visible();
        if (!next.some((n) => previous.includes(n))) return false;
        previous = next;
      }
      return previous.length > 0;
    };
    check('forward across blocks with no missing paragraphs', await walk(1) && (await visible())[0] > 45);
    check('distant reading leaves audio alone and releases old sentences', await page.evaluate(() =>
      document.querySelector('audio#audio').currentTime < 1 && !document.querySelector('#followText .now') &&
      document.querySelectorAll('#followText p').length < 100 && !!document.querySelector('#followBack.up:not([hidden])')));
    check('back across blocks to the beginning', await walk(-1) && (await visible()).includes(0));
    await area.focus();
    await page.keyboard.press('End');
    await page.waitForFunction(() => document.querySelector('#followText').textContent.includes('Paragraph 399.'));
    await tick();
    check('End reaches the last paragraph', (await visible()).includes(399));
    await page.click('#followBack');
    await tick();
    check('Back remounts the reading without seeking', (await visible()).includes(0) && await page.isHidden('#followBack'));
    await seek(90);
    await page.waitForSelector('#followText .deskmargin .callout[data-id="m"]');
    await page.waitForSelector('#followText .textfig img');
    check('page rule sits between the visible caption and the next paragraph', await area.evaluate((box) => {
      const mark = box.querySelector('.pgbreak[data-page="120"]'), para = mark.closest('p');
      const top = para.getBoundingClientRect().top, bottom = box.querySelector('.textfig figcaption').getBoundingClientRect().bottom;
      const rule = top + parseFloat(getComputedStyle(mark, '::after').top);
      return para.previousElementSibling?.classList.contains('figecho') && bottom < rule && rule < top && Math.abs(rule - (top + bottom) / 2) < 1;
    }));
    check('seek restores text, page, picture, table and quote', (await visible()).includes(200) &&
      await area.locator('.pgbreak[data-page="121"]').count() === 1 && await area.locator('.textfig').count() === 2 &&
      await area.locator('.textpin').count() === 1 && await area.locator('.now').count() === 1);
    check('loading a picture above the sentence holds its position', await area.evaluate((box) => {
      const y = box.querySelector('.sent.now').getBoundingClientRect().top - box.getBoundingClientRect().top;
      return Math.abs(y - box.clientHeight * 0.3) < 2;
    }));
    await area.focus();
    await page.keyboard.press('Home');
    await page.waitForFunction(() => document.querySelector('#followText').scrollTop === 0);
    await tick();
    check('Back points down when reading behind playback', await page.isVisible('#followBack:not(.up)'));
    await seek(90);
    await tick();
    check('seeking explicitly resumes following', (await visible()).includes(200) && await page.isHidden('#followBack'));
    // Let audio tracking move on while the user is reading a quote elsewhere in the book.
    await area.evaluate((box) => box.dispatchEvent(new WheelEvent('wheel', { deltaY: 60 })));
    await move(60);
    await page.evaluate(() => { document.getElementById('audio').currentTime = 0; });
    await page.waitForSelector('#followBack.up:not([hidden])');
    check('an audio update leaves manual reading in place', (await visible()).includes(200));
    const picture = await area.locator('.textfig img').elementHandle();
    await page.click('#followText button[aria-label="Edit the quote, in the text"]');
    check('editing retains the loaded picture, its editable caption and the table', await picture.evaluate((img) => {
      const p = img.closest('.passage');
      return img.isConnected && img.offsetHeight > 0 && p.querySelector('.textfig table') &&
        p.querySelector('figcaption .w') && p.textContent.split('Figure 2.3: The river').length === 2;
    }));
    const selection = () => area.locator('.w.in').evaluateAll((words) => words.map((w) => w.dataset.a).join());
    const before = await selection();
    await picture.evaluate((img) => img.click());
    await page.waitForSelector('#viewDlg[open] img');
    await page.click('#viewClose');
    check('opening a picture leaves the quote intact', await selection() === before);
    // Approach the same gap from either side. The pin should wait for the pointer
    // and the words should stay put until the drop, even on a long word.
    const pin = area.locator('.keypin');
    const drag = await pin.evaluate((node) => {
      const r = node.getBoundingClientRect(), words = node.closest('.passage').words;
      const i = words.findIndex((w) => w.node === node.nextElementSibling);
      const next = words[i + 1], rect = next.node.getClientRects()[0];
      const range = document.createRange();
      range.selectNodeContents(words[i].node.firstChild);
      range.setEnd(words[i].node.firstChild, words[i].b - words[i].a);
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, at: next.a,
        gap: (range.getClientRects()[0].right + rect.left) / 2, left: rect.left };
    });
    const slide = async (x) => {
      await page.mouse.move(x, drag.y);
      await tick();
      return area.locator('.pinghost svg').evaluate((n) => {
        const r = n.getBoundingClientRect();
        return r.left + r.width / 2;
      });
    };
    await page.mouse.move(drag.x, drag.y);
    await page.mouse.down();
    const halfway = (drag.x + drag.gap) / 2;
    check('pin waits for the next gap going right', Math.abs(await slide(halfway) - drag.x) < 1 &&
      Math.abs(await slide(drag.gap) - drag.gap) < 1);
    check('reversing over a word keeps the last gap until the pointer reaches the previous one',
      Math.abs(await slide(halfway) - drag.gap) < 1 && Math.abs(await slide(drag.x) - drag.x) < 1);
    await slide(drag.gap);
    check('dragging leaves the text in place', await area.locator('.w[data-a="' + drag.at + '"]').evaluate((n) => n.getClientRects()[0].left) === drag.left);
    await page.mouse.up();
    check('drop puts the bookmark before the previewed word and keeps the editor controls',
      await pin.evaluate((n) => Number(n.nextElementSibling.dataset.a)) === drag.at &&
      await area.locator('.calledit .primary').isVisible() && !await area.locator('.pinghost').count());
    check('moving the pin reuses the picture', await picture.evaluate((img) => img.isConnected && img.offsetHeight > 0));
    await page.click('#followText .calledit button:not(.primary)');
    await tick();
    check('leaving the editor restores the same passage', (await visible()).includes(200));
    await page.setViewportSize({ width: 1140, height: 790 });
    await tick();
    check('resizing retains the quote and aligns the margin', (await visible()).includes(200) &&
      await area.evaluate((box) => Math.abs(box.querySelector('.textpin').getBoundingClientRect().top - box.querySelector('.callout').getBoundingClientRect().top) < 5));
    await page.click('#qList');
    await tick();
    check('switching to the list keeps the book scrollable', (await visible()).includes(200) && !await area.locator('.deskmargin').count());
    await page.click('#followBack');
    await tick();
    check('the list view returns to playback too', (await visible()).includes(0));
    // A live history redraw between mouse down and up must leave the same button under the pointer.
    await page.evaluate(async () => {
      const { cur } = await import('./js/player.js');
      cur.book.jumps = [{ from: 130, to: 78, when: Date.now() - 200000 }];
    });
    await page.click('[aria-label="Playback history"]:visible');
    const row = page.locator('#histSvg .ev').first(), band = row.locator('.band');
    await row.locator('.clock').hover({ force: true });
    const hit = await band.elementHandle();
    check('clock and labels share one hit area with an accessible name and no popup', await row.evaluate((el) => {
      const b = el.querySelector('.band');
      return el.getAttribute('aria-label').includes('Jumped back') && !el.querySelector('title') &&
        [...el.querySelectorAll('text, .ico')].every((label) => {
          const r = label.getBoundingClientRect();
          return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === b;
        });
    }));
    const hover = await page.evaluate(() => matchMedia('(hover: hover) and (pointer: fine)').matches);
    if (hover) await page.waitForFunction((b) => getComputedStyle(b).opacity === '0.55', hit);
    await page.mouse.down();
    await page.evaluate(() => window.dispatchEvent(new Event('resize')));
    await page.mouse.up();
    await page.waitForSelector('#histGo');
    await page.waitForFunction((b) => getComputedStyle(b).opacity === '0.8', hit);
    check('selection stays shaded across a redraw and takes precedence over hover', await hit.evaluate((b) => b.isConnected && !!b.closest('[aria-pressed="true"]')));
    check('Go sits centered between history and the book', await page.evaluate(() => {
      const go = document.querySelector('#histGo').getBoundingClientRect();
      const gap = go.left - document.querySelector('#histBody').getBoundingClientRect().right;
      return gap > 0 && Math.abs(document.querySelector('#followText p').getBoundingClientRect().left - go.right - gap) < 1;
    }));
    // Cold start with the book paused in the library, including a time mapped
    // to the caption hidden underneath its figure.
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.evaluate(async () => {
      const { cur } = await import('./js/player.js'), { store } = await import('./js/storage.js');
      cur.book.anchors.push([70, cur.text.text.indexOf('Figure 2.3')]);
      await store('write', cur.book.id, 'text', new Blob([cur.text.text]));
      await store('write', cur.book.id, 'meta', new Blob([JSON.stringify(cur.meta)]));
    });
    for (const [time, paragraph] of [[90, 200], [70, 199]]) {
      await seek(time);
      await page.evaluate(async () => (await import('./js/state.js')).save(true));
      await page.reload();
      await page.waitForFunction(async () => !!(await import('./js/player.js')).cur?.text);
      await page.click('[aria-label="Open the player"]:visible');
      await page.waitForSelector('#followText .textfig img');
      await tick();
      check('reopening at ' + time + 's follows the saved position', (await visible()).includes(paragraph) &&
        await area.locator('.sent.now').isVisible() && await page.isHidden('#followBack') &&
        await page.$eval('audio#audio', (audio, t) => audio.paused && Math.abs(audio.currentTime - t) < 0.1, time));
    }
    done(page);
  } finally { await browser.close(); }
})();
