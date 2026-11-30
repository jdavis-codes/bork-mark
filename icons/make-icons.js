// Draws all of Borky's icons from his drawing: icons/borky-4.svg, as saved by
// Inkscape (white lines, a pink bookmark for a tongue, grey drop shadows).
// Older looks are kept beside it (borky2.svg, borky-3.svg); pass one's name to
// draw from it instead. Run after changing the drawing:
//   node icons/make-icons.js [borky-4.svg]
// It writes:
//   borky.svg               the browser tab's icon: Borky alone, dark lines on a light browser, light on a dark one
//   icon-*.png              the Home Screen icons: white lines on the blue tile
//   ../index.html           the frame of Borky beside the title, and the
//                           no-cover placeholder (--nocover, light and dark)
const fs = require('fs');
const { chromium } = require('playwright');

const SOURCE = process.argv[2] || 'borky-4.svg';
const BLUE = '#5b8cff', PINK = '#ff96dd';
const n = (v) => +v.toFixed(4);

(async () => {
  const browser = await chromium.launch(), page = await browser.newPage();
  await page.setContent(fs.readFileSync(__dirname + '/' + SOURCE, 'utf8').replace(/<\?xml[^>]*>/, ''));
  // Every path with its whole transform written out, so they can be regrouped;
  // and the drawing's extent, strokes included.
  const { parts, box } = await page.evaluate(() => {
    const svg = document.querySelector('svg'), root = svg.getScreenCTM().inverse();
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const parts = [...svg.querySelectorAll('path')].map((p) => {
      const m = root.multiply(p.getScreenCTM()), b = p.getBBox(), style = p.getAttribute('style') || '';
      const w = parseFloat((style.match(/stroke-width:([\d.]+)/) || [])[1] || 0) / 2 * Math.hypot(m.a, m.b);
      const stroked = !/stroke:none/.test(style) && /stroke:#/.test(style);
      for (const [x, y] of [[b.x, b.y], [b.x + b.width, b.y], [b.x, b.y + b.height], [b.x + b.width, b.y + b.height]]) {
        const X = m.a * x + m.c * y + m.e, Y = m.b * x + m.d * y + m.f, pad = stroked ? w : 0;
        x0 = Math.min(x0, X - pad); y0 = Math.min(y0, Y - pad); x1 = Math.max(x1, X + pad); y1 = Math.max(y1, Y + pad);
      }
      const kind = /#ff96dd/i.test(style) ? 'tongue' : /#ffffff/i.test(style) ? 'line' : 'shadow';
      return { d: p.getAttribute('d'), style, m: [m.a, m.b, m.c, m.d, m.e, m.f], kind };
    });
    return { parts, box: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } };
  });
  const path = (p, style) => '<path transform="matrix(' + p.m.map(n).join(' ') + ')" style="' + style.replace(/;?\s*$/, '') + '" d="' + p.d + '"/>';
  // line: the colour of the white parts; tongue: the bookmark's colour
  const art = ({ line = '#fff', tongue = PINK, q = '"' } = {}) => parts.map((p) => path(p, p.style.replace(/#ffffff/gi, line).replace(/#ff96dd/gi, tongue))).join('').replace(/"/g, q);

  const W = box.w, H = box.h, pad = 1;
  const view = (x, y, w, h) => 'viewBox="' + [x, y, w, h].map(n).join(' ') + '"';
  // A square around the drawing, for the tab icon
  const side = Math.max(W, H) + 2 * pad;
  const square = view(box.x - (side - W) / 2, box.y - (side - H) / 2, side, side);

  // The tab icon
  fs.writeFileSync(__dirname + '/borky.svg', '<svg xmlns="http://www.w3.org/2000/svg" ' + square + '>\n'
    + '  <!-- Borky, the browser tab\'s icon. Made by make-icons.js from ' + SOURCE + ' -->\n'
    + '  <style>svg { color: #1c1b19; } @media (prefers-color-scheme: dark) { svg { color: #f6f5f1; } }</style>\n'
    + '  ' + art({ line: 'currentColor' }) + '\n</svg>\n');

  // Beside the title: only its frame; js/logo.js draws Borky into it (from js/borky.js), animated
  const tight = view(box.x - pad, box.y - pad, W + 2 * pad, H + 2 * pad);

  // The no-cover placeholder: lines see-through (they take the book's colour from
  // behind), as one layer so overlaps don't darken; the shadows kept out from
  // under the lines, which would otherwise show through them.
  const lines = (c) => parts.filter((p) => p.kind === 'line').map((p) => path(p, p.style.replace(/#ffffff/gi, c))).join('');
  const nocover = (line, tongue) => {
    const q = (s) => s.replace(/"/g, "'");
    const svg = "<svg xmlns='http://www.w3.org/2000/svg' " + q(tight) + '>'
      + "<defs><mask id='k' maskUnits='userSpaceOnUse'><rect x='-999' y='-999' width='9999' height='9999' fill='white'/>" + q(lines('#000')) + '</mask></defs>'
      + "<g mask='url(#k)'>" + q(parts.filter((p) => p.kind === 'shadow').map((p) => path(p, p.style)).join('')) + '</g>'
      + "<g opacity='.3'>" + q(lines(line)) + '</g>'
      + q(parts.filter((p) => p.kind === 'tongue').map((p) => path(p, p.style.replace(/#ff96dd/gi, tongue))).join(''))
      + '</svg>';
    return 'url("data:image/svg+xml,' + encodeURIComponent(svg).replace(/%20/g, ' ').replace(/%3D/g, '=').replace(/%2F/g, '/').replace(/%3A/g, ':').replace(/%3B/g, ';').replace(/%2C/g, ',').replace(/%27/g, "'") + '")';
  };

  // Into index.html: the heading's frame and its proportions, and the two placeholders
  const file = __dirname + '/../index.html';
  let html = fs.readFileSync(file, 'utf8');
  const swap = (re, to) => { if (!re.test(html)) throw new Error('not found in index.html: ' + re); html = html.replace(re, to); };
  swap(/(<svg class="borky" id="logo" )viewBox="[^"]*"/, (m, a) => a + tight);
  swap(/(\.borky \{[^}]*aspect-ratio: )[\d. /]+;/, (m, a) => a + n(W + 2 * pad) + ' / ' + n(H + 2 * pad) + ';');
  const covers = [...html.matchAll(/--nocover: url\("data:image\/svg\+xml,.*?"\)/g)];
  if (covers.length !== 2) throw new Error('expected two --nocover lines, found ' + covers.length);
  let k = 0;
  html = html.replace(/--nocover: url\("data:image\/svg\+xml,.*?"\)/g, () => '--nocover: ' + (k++ === 0 ? nocover('#000', '#f2a7d4') : nocover('#fff', '#a86a90')));
  fs.writeFileSync(file, html);

  // The Home Screen icons: the drawing on the blue tile, `width` hundredths of it wide
  const tile = (size, width) => {
    const s = width / W, x = 50 - W * s / 2, y = 50 - H * s / 2;
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="' + size + '" height="' + size + '">'
      + '<rect width="100" height="100" fill="' + BLUE + '"/>'
      + '<g transform="translate(' + n(x) + ' ' + n(y) + ') scale(' + n(s) + ') translate(' + n(-box.x) + ' ' + n(-box.y) + ')">' + art() + '</g></svg>';
  };
  // [file, size, width of the drawing in hundredths]: Home Screen icons fill Apple's icon grid (Borky is wide, so his height meets the grid's wide rectangle, 62.5% of the tile, and his farthest point stays inside its outer circle); maskable icons keep the drawing inside the middle 80% circle
  for (const [f, size, width] of [['icon-180.png', 180, 77], ['icon-192.png', 192, 77], ['icon-512.png', 512, 77], ['icon-maskable-512.png', 512, 58]]) {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent('<body style="margin:0">' + tile(size, width));
    await page.screenshot({ path: __dirname + '/' + f });
  }
  await browser.close();
  console.log('drew from ' + SOURCE + ': ' + parts.length + ' paths, ' + n(W) + ' × ' + n(H));
})();
