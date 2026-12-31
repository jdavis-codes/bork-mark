// The desk's left strip and the panels it opens: About this book, Sharing, Search, Figures and Settings
// slide in from the left, beside the strip, instead of rising from the bottom as on a phone. Their
// contents are the same as the phone's sheets (each module fills its own dialog); only where and how
// they show differs, by way of the presenter in js/ui/sheets.js.

import { atDesk } from './layout.js';
import { atLibDesk } from './libbar.js';
import { $, calm, el } from '../ui/dom.js';
import { setPresenter } from '../ui/sheets.js';

// Each button in the strip stands for one of the player's own buttons: it shows that button's icon,
// mirrors its state (hidden, greyed out, pressed) and clicks it, so what a button does stays in one place.
const STRIP = [
  { of: 'backBtn', label: 'Back to the library' },
  { gap: true },
  { of: 'searchBtn', panel: 'searchDlg' },
  { of: 'figsBtn', panel: 'figsDlg' },
  { of: 'infoBtn', panel: 'infoDlg' },
  { of: 'histBtn', panel: 'histDlg' },
  { of: 'shareBtn', panel: 'shareDlg' },
  { end: true },
  { of: 'settingsBtn2', panel: 'settingsDlg' },
];
const PANELS = new Set(STRIP.filter((x) => x.panel).map((x) => x.panel));
const strip = el('nav', 'deskstrip');
strip.id = 'deskStrip'; strip.setAttribute('aria-label', 'Book');
const mirrors = [];
for (const x of STRIP) {
  if (x.gap) { strip.append(el('span', 'gap')); continue; }
  if (x.end) { strip.append(el('span', 'end')); continue; }
  const src = $(x.of), b = el('button');
  b.type = 'button';
  const svg = src.querySelector('svg');
  if (svg) b.append(svg.cloneNode(true));
  b.addEventListener('click', () => {
    const d = x.panel && $(x.panel);
    if (d && d.open && d.classList.contains('panel')) { closePanel(d); return; }
    src.click();
  });
  mirrors.push({ b, src, x });
  strip.append(b);
}
$('player').prepend(strip);
function mirror() {
  for (const { b, src, x } of mirrors) {
    const label = x.label || src.getAttribute('aria-label') || '';
    if (b.getAttribute('aria-label') !== label) { b.setAttribute('aria-label', label); b.title = label; }
    if (b.hidden !== src.hidden) b.hidden = src.hidden;
    b.classList.toggle('off', src.classList.contains('off'));
    const open = !!(x.panel && $(x.panel).open && $(x.panel).classList.contains('panel'));
    const pressed = open || src.getAttribute('aria-pressed') === 'true';
    if (b.getAttribute('aria-pressed') !== String(pressed)) b.setAttribute('aria-pressed', String(pressed));
  }
}
setInterval(mirror, 500);
const watch = new MutationObserver(mirror);
for (const { src } of mirrors) watch.observe(src, { attributes: true, attributeFilter: ['hidden', 'class', 'aria-pressed', 'aria-label'] });

// ---------- the panels ----------
// One at a time, beside the strip and above the bottom bar, not modal: the book plays on and the
// player can still be used. Escape, its own close button or its strip button closes it.
setPresenter({
  open(d) {
    if (!PANELS.has(d.id) || !(atDesk() || (d.id === 'settingsDlg' && atLibDesk()))) return false;   // the library has Settings too
    for (const id of PANELS) if (id !== d.id && $(id).open) closePanel($(id), true);
    d.classList.remove('closing');
    d.classList.add('panel');
    document.documentElement.classList.add('paneled');
    if (!d.open) d.show();
    mirror();
    return true;
  },
  close(d) {
    if (!d.classList.contains('panel')) return false;
    closePanel(d);
    return true;
  },
});
export function closePanel(d, now) {
  if (!d.open || d.classList.contains('closing')) return;
  const finish = () => {
    d.classList.remove('closing', 'panel'); d.close(); mirror();
    if (![...PANELS].some((id) => $(id).classList.contains('panel'))) document.documentElement.classList.remove('paneled');
  };
  if (now || calm.matches) { finish(); return; }
  d.classList.add('closing');
  setTimeout(finish, 140);   // the panel fades, then the column closes up
}
// A panel closed some other way (its dialog's own close(), from code that doesn't know it is a
// panel) must not leave the contents column hidden behind a panel that is no longer there.
for (const id of PANELS) $(id).addEventListener('close', () => {
  $(id).classList.remove('closing', 'panel');
  if (![...PANELS].some((x) => $(x).classList.contains('panel'))) document.documentElement.classList.remove('paneled');
  mirror();
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  const open = [...PANELS].map((id) => $(id)).find((d) => d.open && d.classList.contains('panel'));
  if (open) { e.preventDefault(); closePanel(open); }
});
// Leaving the desk (back to the library, or a narrower window) closes them, but Settings, which the
// library's strip has too.
setInterval(() => { for (const id of PANELS) if ($(id).classList.contains('panel') && !atDesk() && !(id === 'settingsDlg' && atLibDesk())) closePanel($(id), true); }, 500);

// An ⓘ's explanation (.tip, a popover): on a wide screen beside its button, not in the middle of the
// window, and nothing dimmed (index.html); on a phone just above it.
function placeTip(tip) {
  const btn = document.querySelector('[popovertarget="' + tip.id + '"]');
  if (!btn) { tip.style.cssText = ''; return; }
  if (!matchMedia('(min-width: 1000px)').matches) {
    // a phone: the screen's width less a margin, just above its ⓘ; below it when the ⓘ is in the top
    // quarter of the screen, or there is no room above clear of the status bar
    tip.style.cssText = 'position: fixed; inset: auto; margin: 0; left: 16px; width: calc(100vw - 32px); max-width: 520px;';
    const r = btn.getBoundingClientRect(), h = tip.offsetHeight;
    const safe = (parseFloat(getComputedStyle(document.body).paddingTop) || 14) - 14 + 12;   // body's padding is 14px + the status bar
    const above = r.top > innerHeight * 0.25 && r.top - 10 - h >= safe;
    tip.style.top = (above ? r.top - 10 - h : Math.max(safe, Math.min(r.bottom + 10, innerHeight - 12 - h))) + 'px';
    return;
  }
  tip.style.cssText = 'position: fixed; inset: auto; margin: 0; width: 300px;';
  const r = btn.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
  const left = r.right + 10 + w <= innerWidth - 12 ? r.right + 10 : Math.max(12, r.left - 10 - w);
  tip.style.left = left + 'px';
  tip.style.top = Math.max(12, Math.min(r.top + r.height / 2 - h / 2, innerHeight - 12 - h)) + 'px';
}
document.addEventListener('toggle', (e) => { if (e.target instanceof HTMLElement && e.target.matches('.tip') && e.newState === 'open') placeTip(e.target); }, true);
// With a mouse, pointing at an ⓘ opens its explanation, and moving off it (and off the explanation)
// puts it away. A click still opens it to stay: one opened by pointing is kept, not toggled shut.
if (matchMedia('(hover: hover) and (pointer: fine)').matches) {
  let hovered = null, wait = null;   // hovered: the tip opened by pointing, not by a click
  const tipOf = (node) => { const b = node instanceof Element && node.closest('.tipbtn[popovertarget]'); return b ? document.getElementById(b.getAttribute('popovertarget')) : null; };
  const shut = () => { if (hovered) { try { hovered.hidePopover(); } catch (e) { /* already shut */ } hovered = null; } };
  document.addEventListener('mouseover', (e) => {
    const tip = tipOf(e.target);
    if (tip) {
      clearTimeout(wait);
      if (tip === hovered || tip.matches(':popover-open')) return;
      wait = setTimeout(() => { shut(); try { tip.showPopover(); hovered = tip; } catch (err) { /* not connected */ } }, 120);
    } else if (hovered && e.target instanceof Element && e.target.closest('.tip') === hovered) clearTimeout(wait);
  });
  document.addEventListener('mouseout', (e) => {
    if (!tipOf(e.target) && !(hovered && e.target instanceof Element && e.target.closest('.tip') === hovered)) return;
    clearTimeout(wait);
    wait = setTimeout(shut, 200);
  });
  document.addEventListener('click', (e) => {
    const tip = tipOf(e.target);
    if (tip && tip === hovered) { e.preventDefault(); hovered = null; clearTimeout(wait); }   // kept open, as if clicked open
  }, true);
  document.addEventListener('toggle', (e) => { if (e.target === hovered && e.newState === 'closed') hovered = null; }, true);
}
