// Local changes of size and position. The surrounding UI stays live and the
// contents keep their natural scale, including the corners and the text.
import { calm } from './dom.js';

const root = getComputedStyle(document.documentElement);
const timing = { duration: parseFloat(root.getPropertyValue('--morph-time')), easing: root.getPropertyValue('--morph-ease').trim() };

// A normal list supplies only heights. A tiled list supplies full rectangles.
export function resizeCard(card, from, to) {
  if (calm.matches) return null;
  const frames = {};
  if (Math.abs(from.height - to.height) > 1) frames.height = [from.height + 'px', to.height + 'px'];
  if (from.width != null && Math.abs(from.width - to.width) > 1) {
    frames.width = [from.width + 'px', to.width + 'px'];
    // Wrap only once, at the destination width, while the card opens around it.
    const columns = getComputedStyle(card).gridTemplateColumns;
    frames.gridTemplateColumns = [columns, columns];
    frames.zIndex = [1, 1];
  }
  if (frames.height || frames.width) frames.overflow = ['clip', 'clip'];
  if (from.left !== to.left || from.top !== to.top) {
    frames.translate = [(from.left - to.left) + 'px ' + (from.top - to.top) + 'px', '0px 0px'];
  }
  return Object.keys(frames).length ? card.animate(frames, timing) : null;
}

// Only in normal flow does folding a card move its neighbours. Tiled cards
// keep their space until the list lays out the remaining ones.
export function dismissCard(node, done, { fold = false } = {}) {
  if (calm.matches) { done(); return; }
  const frames = fold ? {
    height: [node.offsetHeight + 'px', '0px'], overflow: ['clip', 'clip'],
    paddingBlock: '0px', marginBlock: '0px', borderBlockWidth: '0px',
    opacity: 0, translate: '-16px 0',
  } : { opacity: 0, scale: 0.96 };
  node.animate(frames, timing).finished.then(done, done);
}
