import { useEffect, useImperativeHandle, useReducer, useRef, useState } from 'react';
import { EditorState, Plugin } from 'prosemirror-state';
import { Decoration, DecorationSet, EditorView } from 'prosemirror-view';
import { Slice } from 'prosemirror-model';
import { baseKeymap, chainCommands, exitCode, lift, setBlockType, toggleMark, wrapIn } from 'prosemirror-commands';
import { history, redo, undo } from 'prosemirror-history';
import {
  InputRule, ellipsis, inputRules, textblockTypeInputRule, undoInputRule, wrappingInputRule,
} from 'prosemirror-inputrules';
import { keymap } from 'prosemirror-keymap';
import { liftListItem, sinkListItem, splitListItem, wrapInList } from 'prosemirror-schema-list';
import { findWrapping } from 'prosemirror-transform';
import { dropCursor } from 'prosemirror-dropcursor';
import { gapCursor } from 'prosemirror-gapcursor';
import { Bold, Code, Heading2, ImagePlus, Italic, Link, List, ListOrdered, ListTodo, TextQuote } from 'lucide-react';
import { api } from './api.js';
import { parse, schema, serialize } from './markdown.js';

const { nodes: N, marks: M } = schema;

// Markdown en línea: al cerrar **negrita**, *cursiva* o `código` se aplica el formato.
const markRule = (re, mark) => new InputRule(re, (state, match, start, end) =>
  state.tr
    .replaceWith(start + match[1].length, end, schema.text(match[2], [mark.create()]))
    .removeStoredMark(mark));

// Ítem de lista más cercano a la selección.
const itemAt = ($pos) => {
  for (let d = $pos.depth; d > 0; d--) {
    if ($pos.node(d).type === N.list_item) return { node: $pos.node(d), pos: $pos.before(d), depth: d };
  }
  return null;
};

// Convierte en tareas los ítems de la lista con viñetas que contiene la selección.
function markTasks(tr, checked = false) {
  const { $from } = tr.selection;
  for (let d = $from.depth; d > 0; d--) {
    const list = $from.node(d);
    if (list.type !== N.bullet_list) continue;
    let pos = $from.start(d);
    list.forEach((item) => {
      if (item.attrs.checked === null) tr.setNodeMarkup(pos, null, { ...item.attrs, checked });
      pos += item.nodeSize;
    });
    return tr;
  }
  return tr;
}

// Botón «Lista de tareas»: crea la lista, convierte la lista actual o la quita.
const toggleTaskList = (state, dispatch) => {
  const item = itemAt(state.selection.$from);
  if (item?.node.attrs.checked != null) return liftListItem(N.list_item)(state, dispatch);
  if (item) {
    const $list = state.doc.resolve(item.pos);
    const list = $list.parent;
    if (dispatch) {
      const tr = state.tr;
      if (list.type !== N.bullet_list) tr.setNodeMarkup($list.before(), N.bullet_list, { tight: list.attrs.tight });
      dispatch(markTasks(tr).scrollIntoView());
    }
    return true;
  }
  return wrapInList(N.bullet_list)(state, dispatch && ((tr) => dispatch(markTasks(tr))));
};

// «[ ] » o «[x] » al principio de un párrafo crea una tarea.
const taskRule = new InputRule(/^\[([ xX]?)\]\s$/, (state, match, start, end) => {
  const checked = match[1].toLowerCase() === 'x';
  const tr = state.tr.delete(start, end);
  const $start = tr.doc.resolve(start);
  const item = itemAt($start);
  if (item) {
    const inBullet = $start.node(item.depth - 1).type === N.bullet_list;
    if (!inBullet || item.node.attrs.checked !== null || $start.index(item.depth) !== 0) return null;
    return tr.setNodeMarkup(item.pos, null, { ...item.node.attrs, checked });
  }
  const range = $start.blockRange();
  const wrapping = range && findWrapping(range, N.bullet_list);
  if (!wrapping) return null;
  return markTasks(tr.wrap(range, wrapping), checked);
});

// Al partir una tarea con Enter, la nueva empieza sin marcar.
const splitItem = (state, dispatch) => {
  const item = itemAt(state.selection.$from);
  return splitListItem(N.list_item, item?.node.attrs.checked != null ? { checked: false } : undefined)(state, dispatch);
};

// Ítem de lista con casilla: el checkbox no es editable como texto y al marcarlo cambia el atributo.
class ListItemView {
  constructor(node, view, getPos) {
    this.node = node;
    this.dom = document.createElement('li');
    if (node.attrs.checked === null) { this.contentDOM = this.dom; return; }
    this.dom.className = 'task';
    const box = document.createElement('span');
    box.contentEditable = 'false';
    this.check = document.createElement('input');
    this.check.type = 'checkbox';
    this.check.setAttribute('aria-label', 'Marcar tarea');
    this.check.addEventListener('mousedown', (e) => e.preventDefault());
    this.check.addEventListener('change', () => {
      const pos = getPos();
      if (pos == null) return;
      view.dispatch(view.state.tr.setNodeMarkup(pos, null, { ...this.node.attrs, checked: this.check.checked }));
    });
    box.append(this.check);
    this.contentDOM = document.createElement('div');
    this.dom.append(box, this.contentDOM);
    this.sync();
  }
  sync() {
    this.check.checked = this.node.attrs.checked;
    this.dom.dataset.checked = String(this.node.attrs.checked);
  }
  update(node) {
    if (node.type !== this.node.type || (node.attrs.checked === null) !== (this.node.attrs.checked === null)) return false;
    this.node = node;
    if (this.check) this.sync();
    return true;
  }
  stopEvent(e) { return !!this.check && e.target === this.check; }
  ignoreMutation(m) {
    return !!this.check && (this.check.parentNode.contains(m.target) || (m.type === 'attributes' && m.target === this.dom));
  }
}

const rules = inputRules({
  rules: [
    ellipsis,
    markRule(/(^|[\s(])\*\*([^*\s](?:[^*]*[^*\s])?)\*\*$/, M.strong),
    markRule(/(^|[\s(])\*([^*\s](?:[^*]*[^*\s])?)\*$/, M.em),
    markRule(/(^|[\s(])_([^_\s](?:[^_]*[^_\s])?)_$/, M.em),
    markRule(/(^|[\s(])`([^`]+)`$/, M.code),
    textblockTypeInputRule(/^(#{1,6})\s$/, N.heading, (m) => ({ level: m[1].length })),
    textblockTypeInputRule(/^```$/, N.code_block),
    wrappingInputRule(/^\s*>\s$/, N.blockquote),
    wrappingInputRule(/^\s*[-+*]\s$/, N.bullet_list),
    taskRule,
    wrappingInputRule(/^(\d+)\.\s$/, N.ordered_list, (m) => ({ order: +m[1] }),
      (m, node) => node.childCount + node.attrs.order === +m[1]),
  ],
});

const hardBreak = chainCommands(exitCode, (state, dispatch) => {
  dispatch?.(state.tr.replaceSelectionWith(N.hard_break.create()).scrollIntoView());
  return true;
});

const keys = keymap({
  'Mod-z': undo, 'Mod-y': redo, 'Shift-Mod-z': redo,
  'Mod-b': toggleMark(M.strong), 'Mod-i': toggleMark(M.em), 'Mod-e': toggleMark(M.code),
  Backspace: undoInputRule,
  Enter: splitItem,
  'Mod-Shift-9': toggleTaskList,
  'Shift-Enter': hardBreak,
  'Mod-[': liftListItem(N.list_item), 'Mod-]': sinkListItem(N.list_item),
  // Dentro de una lista, Tab y Shift+Tab indentan; fuera de ella, Tab sigue moviendo el foco.
  Tab: (state, dispatch) => !!itemAt(state.selection.$from) && (sinkListItem(N.list_item)(state, dispatch) || true),
  'Shift-Tab': (state, dispatch) => !!itemAt(state.selection.$from) && (liftListItem(N.list_item)(state, dispatch) || true),
});

const placeholder = (text) => new Plugin({
  props: {
    decorations({ doc }) {
      if (doc.childCount !== 1 || !doc.firstChild.isTextblock || doc.firstChild.content.size) return null;
      if (doc.firstChild.type !== N.paragraph) return null;
      return DecorationSet.create(doc, [Decoration.node(0, doc.firstChild.nodeSize, { class: 'placeholder', 'data-text': text })]);
    },
  },
});

const inside = (state, type, attrs = {}) => {
  const { $from } = state.selection;
  for (let d = $from.depth; d > 0; d--) if ($from.node(d).hasMarkup(type, { ...$from.node(d).attrs, ...attrs })) return true;
  return false;
};
const hasMark = (state, mark) => {
  const { empty, $from, from, to } = state.selection;
  return empty ? !!mark.isInSet(state.storedMarks ?? $from.marks()) : state.doc.rangeHasMark(from, to, mark);
};
const images = (list) => [...(list ?? [])].filter((f) => f.type.startsWith('image/'));

export default function Editor({ initial, onChange, onBusy, onError, ref }) {
  const host = useRef(null);
  const view = useRef(null);
  const change = useRef(onChange);
  useEffect(() => { change.current = onChange; }, [onChange]);
  const picker = useRef(null);
  const uploads = useRef(new Set()); // posiciones de inserción, corridas con cada edición
  const [uploading, setUploading] = useState(0);
  const [linkUrl, setLinkUrl] = useState(null);
  const [current, setCurrent] = useState(0); // botón de la barra que recibe el Tab
  const [, refresh] = useReducer((n) => n + 1, 0);

  useImperativeHandle(ref, () => ({ focus: () => view.current?.focus() }), []);
  useEffect(() => onBusy(uploading > 0), [uploading]);

  async function insertImages(files, pos) {
    for (const file of files) {
      const slot = { pos: pos ?? view.current.state.selection.from };
      uploads.current.add(slot);
      setUploading((n) => n + 1);
      try {
        const { url } = await api.upload(file);
        const v = view.current;
        if (v) {
          const alt = file.name.replace(/\.\w+$/, '');
          v.dispatch(v.state.tr.insert(slot.pos, N.image.create({ src: url, alt })).scrollIntoView());
          pos = slot.pos;
        }
        onError('');
      } catch (e) {
        onError(`No se pudo adjuntar ${file.name}: ${e.message}`);
      } finally {
        uploads.current.delete(slot);
        setUploading((n) => n - 1);
      }
    }
  }

  useEffect(() => {
    const v = new EditorView(host.current, {
      state: EditorState.create({
        doc: parse(initial),
        plugins: [rules, keys, keymap(baseKeymap), history(), dropCursor({ color: 'var(--ink)', width: 2 }), gapCursor(),
          placeholder('Escribí los detalles. Podés usar markdown y pegar o arrastrar imágenes.')],
      }),
      nodeViews: { list_item: (node, v, getPos) => new ListItemView(node, v, getPos) },
      attributes: { role: 'textbox', 'aria-multiline': 'true', 'aria-label': 'Descripción en markdown', class: 'prose' },
      dispatchTransaction(tr) {
        v.updateState(v.state.apply(tr));
        if (tr.docChanged) {
          for (const slot of uploads.current) slot.pos = tr.mapping.map(slot.pos);
          change.current(serialize(v.state.doc));
        }
        refresh();
      },
      clipboardTextParser: (text) => Slice.maxOpen(parse(text).content),
      clipboardTextSerializer: (slice) => (slice.content.childCount === 1 && slice.content.firstChild.isTextblock
        ? slice.content.textBetween(0, slice.content.size, '\n', '\n')
        : serialize(slice.content)),
      handlePaste(_, event) {
        const files = images(event.clipboardData?.files);
        if (!files.length || event.clipboardData.types.includes('text/plain')) return false;
        insertImages(files);
        return true;
      },
      handleDrop(_, event, __, moved) {
        const files = images(event.dataTransfer?.files);
        if (moved || !files.length) return false;
        event.preventDefault();
        insertImages(files, v.posAtCoords({ left: event.clientX, top: event.clientY })?.pos);
        return true;
      },
    });
    view.current = v;
    refresh();
    return () => { view.current = null; v.destroy(); };
  }, []);

  useEffect(() => {
    const v = view.current;
    const doc = parse(initial);
    if (v.state.doc.eq(doc)) return;
    // Conservar la vista y el foco sin registrar el cambio remoto como edición local.
    v.updateState(EditorState.create({ doc, plugins: v.state.plugins }));
    refresh();
  }, [initial]);

  const state = view.current?.state;
  const run = (cmd) => { cmd(view.current.state, view.current.dispatch, view.current); view.current.focus(); };
  const list = (type) => (inside(state, type) ? liftListItem(N.list_item) : wrapInList(type));

  // Barra con tabindex itinerante: una sola parada de Tab y flechas para moverse entre botones.
  let toolCount = 0;
  const tool = (Icon, label, active, action) => {
    const i = toolCount++;
    return (
      <button type="button" className="tool" title={label} aria-label={label} aria-pressed={!!active}
        tabIndex={i === current ? 0 : -1} onFocus={() => setCurrent(i)}
        onMouseDown={(e) => e.preventDefault()} onClick={action}><Icon /></button>
    );
  };

  function toolbarKeys(e) {
    const buttons = [...e.currentTarget.querySelectorAll('.tool')];
    const i = buttons.indexOf(e.target);
    if (i < 0) return;
    const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: buttons.length - 1 }[e.key];
    if (next !== undefined) {
      e.preventDefault();
      buttons[(next + buttons.length) % buttons.length].focus();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      view.current.focus();
    }
  }

  function applyLink() {
    const raw = linkUrl.trim();
    setLinkUrl(null);
    const v = view.current;
    if (raw) {
      const href = /^[a-z][a-z\d+.-]*:/i.test(raw) ? raw : `https://${raw}`;
      if (/^(https?|mailto|tel):/i.test(href)) {
        const { from, to, empty } = v.state.selection;
        const mark = M.link.create({ href });
        v.dispatch(empty
          ? v.state.tr.replaceSelectionWith(schema.text(raw, [mark]), false).removeStoredMark(M.link)
          : v.state.tr.addMark(from, to, mark));
      } else onError('Ese enlace no es válido.');
    }
    v.focus();
  }

  return (
    <div className="editor">
      <div className="toolbar" role="toolbar" aria-label="Formato" aria-orientation="horizontal" onKeyDown={toolbarKeys}>
        {state && linkUrl === null && <>
          {tool(Bold, 'Negrita', hasMark(state, M.strong), () => run(toggleMark(M.strong)))}
          {tool(Italic, 'Cursiva', hasMark(state, M.em), () => run(toggleMark(M.em)))}
          {tool(Code, 'Código', hasMark(state, M.code), () => run(toggleMark(M.code)))}
          {tool(Link, 'Enlace', hasMark(state, M.link), () =>
            (hasMark(state, M.link) && !state.selection.empty ? run(toggleMark(M.link)) : setLinkUrl('')))}
          <i />
          {tool(Heading2, 'Subtítulo', inside(state, N.heading), () =>
            run(inside(state, N.heading) ? setBlockType(N.paragraph) : setBlockType(N.heading, { level: 2 })))}
          {tool(List, 'Lista', inside(state, N.bullet_list) && itemAt(state.selection.$from)?.node.attrs.checked == null, () => run(list(N.bullet_list)))}
          {tool(ListOrdered, 'Lista numerada', inside(state, N.ordered_list), () => run(list(N.ordered_list)))}
          {tool(ListTodo, 'Lista de tareas (Ctrl+Shift+9 o «[ ] »)', itemAt(state.selection.$from)?.node.attrs.checked != null,
            () => run(toggleTaskList))}
          {tool(TextQuote, 'Cita', inside(state, N.blockquote), () =>
            run(inside(state, N.blockquote) ? lift : wrapIn(N.blockquote)))}
          <i />
          {tool(ImagePlus, 'Adjuntar imagen', false, () => picker.current.click())}
          {uploading > 0 && <span className="hint" role="status">Subiendo imagen…</span>}
        </>}
        {linkUrl !== null && <>
          <input className="link-input" autoFocus placeholder="https://…" aria-label="Dirección del enlace" value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') { e.preventDefault(); applyLink(); }
              if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setLinkUrl(null); view.current.focus(); }
            }} />
          <button type="button" className="btn small" onClick={applyLink}>Poner enlace</button>
        </>}
        <input ref={picker} type="file" hidden multiple accept="image/png,image/jpeg,image/gif,image/webp,image/avif"
          onChange={(e) => { const files = images(e.target.files); e.target.value = ''; insertImages(files); }} />
      </div>
      <div className="editor-host" ref={host} onClick={(e) => e.target === host.current && view.current.focus()} />
    </div>
  );
}
