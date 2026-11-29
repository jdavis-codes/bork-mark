// The Home Screen icon in a colour of the user's choosing: Borky in white on a tile, drawn here in the
// browser, and handed to whatever the browser reads when it installs the app.

import { save, settings } from './state.js';

export const ICON_COLORS = [[null, '#5b8cff', 'Blue'], ['#16a34a', '#16a34a', 'Green'], ['#7c3aed', '#7c3aed', 'Violet'],
  ['#e11d48', '#e11d48', 'Rose'], ['#ea580c', '#ea580c', 'Orange'], ['#1c1b19', '#1c1b19', 'Black']];
const DEFAULT = ICON_COLORS[0][1];
export const iconColor = () => (/^#[0-9a-f]{6}$/i.test(settings.iconColor || '') ? settings.iconColor : DEFAULT);

// Borky as a picture: the tab icon's drawing (a square, lines in the text colour) with white lines.
let borky = null;
function drawing() {
  if (!borky) {
    borky = fetch('icons/borky.svg').then((r) => r.text()).then((svg) => new Promise((done, fail) => {
      const img = new Image();
      img.onload = () => done(img); img.onerror = fail;
      img.src = 'data:image/svg+xml,' + encodeURIComponent(svg.replace(/<style>[\s\S]*?<\/style>/, '<style>svg { color: #fff; }</style>')
        .replace('<svg ', '<svg width="512" height="512" '));
    }));
  }
  return borky;
}
// The tile as a PNG: `width` is how much of it the drawing spans, in hundredths (as icons/make-icons.js
// has it: 70, or 58 for a maskable icon, whose corners the system may cut off).
async function tile(size, width) {
  const img = await drawing(), c = document.createElement('canvas'), g = c.getContext('2d');
  c.width = c.height = size;
  g.fillStyle = iconColor(); g.fillRect(0, 0, size, size);
  const side = size * (width / 100) * (40.3776 / 38.3776);   // the picture is a square a little wider than the drawing
  g.drawImage(img, (size - side) / 2, (size - side) / 2, side, side);
  return c.toDataURL('image/png');
}

// Puts the icon where each browser looks for it. Safari reads the apple-touch-icon link at the moment
// of Add to Home Screen. Chromium browsers read the manifest, so a custom colour gets a manifest of its
// own with the tiles inside it (and whole addresses, since it has none of its own to be relative to).
// The default colour leaves everything as the page came. Returns the tile for showing.
const first = { touch: document.querySelector('link[rel="apple-touch-icon"]').href, manifest: document.querySelector('link[rel="manifest"]').href };
let made = null;
export async function applyIcon() {
  const touch = document.querySelector('link[rel="apple-touch-icon"]'), manifest = document.querySelector('link[rel="manifest"]');
  const custom = iconColor() !== DEFAULT;
  const shown = await tile(180, 70);
  touch.href = custom ? shown : first.touch;
  if (made) { URL.revokeObjectURL(made); made = null; }
  if (!custom) { manifest.href = first.manifest; return shown; }
  try {
    const m = await (await fetch(first.manifest)).json(), here = new URL('.', location.href).href;
    m.start_url = here; m.scope = here; m.theme_color = iconColor();
    m.icons = [
      { src: await tile(192, 70), sizes: '192x192', type: 'image/png' },
      { src: await tile(512, 70), sizes: '512x512', type: 'image/png' },
      { src: await tile(512, 58), sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ];
    made = URL.createObjectURL(new Blob([JSON.stringify(m)], { type: 'application/manifest+json' }));
    manifest.href = made;
  } catch (e) { manifest.href = first.manifest; }
  return shown;
}
export function setIconColor(value) { settings.iconColor = value; save(true); return applyIcon(); }

// A colour chosen earlier is put back at every launch, for a browser that installs later.
if (iconColor() !== DEFAULT) applyIcon().catch(() => {});
