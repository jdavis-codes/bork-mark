// A small menu beside something on screen, over a dimmed page: the library's
// hold menu and the menus of the pieces in About this book.

import { el, icon } from './dom.js';

let open = null;   // { shade, menu, onClose }
export const TICK = 'M5 12.5l4.5 4.5L19 7';

// box: the rectangle to sit under (or over, near the bottom). items: [{ label, icon, danger, run, on }], label being words or a node;
// an item with `on` (true or false) is one of a set of choices, the chosen one ticked.
// foot: something to put under the items, which taps don't close the menu from (the Bookmarks menu's row of readers).
// inside: an open sheet to put it in (outside one, Safari won't let it be tapped).
// clear: no dimming (on a wide screen, where the page around stays plain to see).
// centre: centred on the box rather than starting at its left edge.
// live: taps on the shade close it from the start; otherwise call the returned
// live() once the finger that opened it has let go.
export function showMenu(box, items, { inside = null, live = true, onClose = null, foot = null, clear = false, centre = false } = {}) {
  closeMenu(true);
  const shade = el('div'), menu = el('div');
  shade.id = 'menuShade'; menu.id = 'menu';
  if (clear) shade.classList.add('clear');
  menu.setAttribute('role', 'menu');
  for (const it of items) {
    const b = el('button', it.danger ? 'danger' : '');
    b.append(it.label);   // words, or something drawn (a label's pill)
    b.setAttribute('role', it.on == null ? 'menuitem' : 'menuitemradio');
    if (it.on != null) b.setAttribute('aria-checked', String(!!it.on));
    if (it.icon) b.prepend(icon(it.icon));
    if (it.on) b.append(icon(TICK, 'tick'));
    b.addEventListener('click', () => { closeMenu(); it.run(); });
    menu.append(b);
  }
  if (foot) menu.append(foot);
  shade.addEventListener('click', () => closeMenu());
  (inside || document.body).append(shade, menu);
  // In a sheet both are placed within it, which scrolls; otherwise within the screen.
  let dx = 0, dy = 0, min = 16, max = innerWidth - 16;   // min, max: the sides it stays between
  if (inside) {
    const r = inside.getBoundingClientRect();
    if (r.width < innerWidth) { min = r.left + 8; max = r.right - 8; menu.style.maxWidth = max - min + 'px'; }   // a panel: it would be cut off past its edge
    dx = -r.left; dy = inside.scrollTop - r.top;
    shade.style.position = menu.style.position = 'absolute';
    shade.style.height = inside.scrollHeight + 'px';
  }
  const w = menu.offsetWidth, h = menu.offsetHeight;
  const below = box.bottom + 8 + h < innerHeight - 16;
  const left = Math.max(min, Math.min(centre ? box.left + box.width / 2 - w / 2 : box.left, max - w));
  menu.style.top = (below ? box.bottom + 8 : box.top - 8 - h) + dy + 'px';
  menu.style.left = left + dx + 'px';
  menu.style.transformOrigin = (below ? 'top ' : 'bottom ') + (left + w / 2 < box.left + box.width / 2 ? 'right' : 'left');
  if (live) shade.classList.add('live');
  addEventListener('keydown', escape);
  open = { shade, menu, onClose };
  return { live: () => shade.classList.add('live') };
}
// Escape closes the menu only, not the sheet it is in.
function escape(e) { if (e.key === 'Escape') { e.preventDefault(); closeMenu(); } }
// quiet: closed because something else takes over (a drag begins), so onClose isn't called.
export function closeMenu(quiet) {
  if (!open) return;
  const { shade, menu, onClose } = open;
  open = null;
  shade.remove(); menu.remove();
  removeEventListener('keydown', escape);
  if (!quiet && onClose) onClose();
}
export const menuOpen = () => !!open;
