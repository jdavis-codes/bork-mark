// Shared by the library's Quotes and the player's Bookmarks.
import { save } from '../state.js';
import { $, el, icon } from './dom.js';

export const GLYPH = {
  seen: 'M5 12.5l4.5 4.5L19 7.5',
  play: 'M7 5v14l11-7z',
  trim: 'M6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM8.1 8.1L20 20M8.1 15.9L20 4',
  share: 'M12 15V3M8 7l4-4 4 4M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7',
  note: 'M5 5h14v10h-8l-4 4v-4H5z',
  audio: 'M4 14v-2a8 8 0 0 1 16 0v2M4 14h3v6H6a2 2 0 0 1-2-2zM20 14h-3v6h1a2 2 0 0 0 2-2z',
  book: 'M5 5a2 2 0 0 1 2-2h12v15H7a2 2 0 0 0-2 2zM5 20a2 2 0 0 0 2 2h12v-4M9 8h6',
  copy: 'M9 9h10a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V10a1 1 0 0 1 1-1zM5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3',
  table: 'M4 6h16v12H4zM4 10h16M4 14h16M10 6v12',
  picture: 'M4 5h16v14H4zM4 16l4.5-4.5 4 4 3-3L20 17',
};
export const iconButton = (glyph, label, cls) => {
  const b = el('button', cls || '');
  b.type = 'button'; b.setAttribute('aria-label', label); b.append(icon(GLYPH[glyph]));
  return b;
};

// Each list has its own editor. Keep the unsaved text through a list redraw,
// but only put it on the bookmark (and share it) on Save.
export function noteEditor(list, redraw, ease) {
  let id = null, draft = '';
  function reset() { id = null; draft = ''; }
  function open(m) {
    ease(m.id, () => {
      id = m.id;
      draft = m.note || '';
      redraw();
      const field = $(list).querySelector('.noteedit textarea');
      if (field) {
        field.focus();
        field.setSelectionRange(draft.length, draft.length);
      }
    });
  }
  function button(m) {
    const add = iconButton('note', m.note ? 'Edit note' : 'Add a note');
    add.addEventListener('click', () => open(m));
    return add;
  }
  function content(m) {
    if (id !== m.id) {
      if (!m.note) return null;
      const note = el('button', 'marknote', m.note);
      note.type = 'button';
      note.setAttribute('aria-label', 'Edit note: ' + m.note);
      note.addEventListener('click', () => open(m));
      return note;
    }
    const box = el('div', 'noteedit'), field = el('textarea', 'textfield'), row = el('div', 'row');
    const keep = el('button', 'small primary', 'Save'), drop = el('button', 'small', 'Cancel');
    field.value = draft;
    field.rows = 3;
    field.placeholder = 'Your note';
    field.setAttribute('aria-label', 'Note on this bookmark');
    field.maxLength = 2000;
    field.addEventListener('input', () => { draft = field.value; });
    const finish = (kept) => ease(m.id, () => {
      if (kept) {
        const text = field.value.trim();
        if (text) m.note = text; else delete m.note;
        save(true);
      }
      reset();
      redraw();
    });
    keep.type = drop.type = 'button';
    keep.addEventListener('click', () => finish(true));
    drop.addEventListener('click', () => finish(false));
    field.addEventListener('keydown', (e) => {
      if (e.isComposing) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); }
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); finish(true); }
    });
    row.append(drop, keep);
    box.append(field, row);
    return box;
  }
  return { button, content, reset, editing: (m) => id === m.id };
}
