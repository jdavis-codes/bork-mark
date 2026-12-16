// The desktop reader's scrollable book. Each block owns [a, z) in the original text.
// Empty blocks keep their measured height (an estimate until first seen), so the scrollbar
// spans the book. Only the blocks around the viewport need sentences, images and listeners.

const SIZE = 3000;
export function createReader(box, text, draw) {
  const blocks = [];
  for (let a = 0; a < text.length;) {
    const end = text.indexOf('\n', a + SIZE);
    let z = end < 0 ? text.length : end + 1;
    while (text[z] === '\n') z++;
    const node = document.createElement('div');
    node.className = 'readblock';
    // About 65 characters per line, plus the space after each paragraph.
    const paragraphs = text.slice(a, z).split(/\n+/).length - 1;
    node.style.height = ((z - a) / 65 * 2 + paragraphs * 2) + 'rem';
    blocks.push({ a, z, node });
    a = z;
  }
  box.replaceChildren(...blocks.map((b) => b.node));
  const reader = { text, show, scroll, remember, restore, dispose, sents: [], visible: [] };
  let live = [];
  function indexAt(before) {
    let lo = 0, hi = blocks.length;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (before(blocks[mid])) lo = mid; else hi = mid;
    }
    return lo;
  }
  function release(b) {
    for (const url of b.urls) URL.revokeObjectURL(url);
    b.urls = b.sents = null;
    b.node.replaceChildren();
  }
  function dispose() {
    live.forEach(release);
    box.replaceChildren();
  }
  // Retain the overlapping blocks, including their loaded pictures and text selections.
  function mount(first, last, redraw = false) {
    const next = blocks.slice(Math.max(0, first - 1), last + 2);
    if (!redraw && live[0] === next[0] && live.at(-1) === next.at(-1)) return false;
    const leaving = live.filter((b) => redraw || !next.includes(b));
    const heights = leaving.map((b) => b.node.getBoundingClientRect().height);
    leaving.forEach((b, i) => {
      b.node.style.height = heights[i] + 'px';
      release(b);
    });
    for (const b of next) {
      if (b.sents) continue;
      b.urls = [];
      b.sents = draw(b);
      b.node.style.height = '';
    }
    live = next;
    reader.a = live[0].a;
    reader.z = live.at(-1).z;
    reader.sents = live.flatMap((b) => b.sents);
    // Keep repeated captions for quote offsets, but never scroll to a hidden line.
    reader.visible = reader.sents.filter((s) => !s.node.parentElement.classList.contains('figecho'));
    return true;
  }
  // A seek can jump straight into any block without walking the ones in between.
  function show(at) {
    if (!blocks.length || (at >= reader.a && at < reader.z)) return false;
    const i = indexAt((b) => b.a <= at);
    return mount(i, i);
  }
  function scroll(redraw = false) {
    if (!blocks.length || !box.clientHeight) return false;
    const y = box.scrollTop, bottom = y + box.clientHeight;
    const first = indexAt((b) => b.node.offsetTop <= y);
    const last = indexAt((b) => b.node.offsetTop <= bottom);
    const end = y > 0 && bottom >= box.scrollHeight - 1;
    const anchor = blocks[first].node, top = anchor.offsetTop;
    if (!mount(first, last, redraw)) return false;
    // Measuring a new block above the viewport must not move the line being read.
    // Native scroll anchoring is off here so this works the same in Safari and Chrome.
    const shift = anchor.offsetTop - top;
    if (end) box.scrollTop = box.scrollHeight;
    else if (shift) box.scrollTop = y + shift;
    return true;
  }
  // A change of width, new pins or the trim editor can reflow even the block on screen.
  // Keep a place in the book and its distance from the top, independent of block heights.
  function remember() {
    const { visible } = reader;
    const top = box.getBoundingClientRect().top;
    let lo = 0, hi = visible.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (visible[mid].node.getBoundingClientRect().bottom <= top) lo = mid + 1; else hi = mid;
    }
    const s = visible[Math.min(lo, visible.length - 1)];
    return s && { at: s.a, offset: s.node.getBoundingClientRect().top - top };
  }
  function restore(place) {
    if (!place) return;
    show(place.at);
    const s = reader.sents.find((s) => s.a === place.at);
    if (s) box.scrollTop += s.node.getBoundingClientRect().top - box.getBoundingClientRect().top - place.offset;
  }
  return reader;
}
