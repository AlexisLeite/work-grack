import { DOMSerializer, Fragment, Schema } from 'prosemirror-model';
import {
  MarkdownParser, MarkdownSerializer, defaultMarkdownParser, defaultMarkdownSerializer, schema as base,
} from 'prosemirror-markdown';

// Igual que el esquema de prosemirror-markdown, pero los ítems de lista pueden ser tareas
// (checked: null = ítem normal, false/true = casilla sin marcar/marcada).
export const schema = new Schema({
  nodes: base.spec.nodes.update('list_item', {
    ...base.spec.nodes.get('list_item'),
    attrs: { checked: { default: null } },
    parseDOM: [{
      tag: 'li',
      getAttrs: (dom) => ({
        checked: dom.hasAttribute('data-checked') ? dom.getAttribute('data-checked') === 'true'
          : dom.querySelector(':scope > input[type=checkbox]')?.checked ?? null,
      }),
    }],
    toDOM: (node) => (node.attrs.checked === null ? ['li', 0] : ['li', { class: 'task', 'data-checked': String(node.attrs.checked) },
      ['span', ['input', { type: 'checkbox', disabled: '', ...(node.attrs.checked ? { checked: '' } : {}) }]], ['div', 0]]),
  }),
  marks: base.spec.marks,
});

const parser = new MarkdownParser(schema, defaultMarkdownParser.tokenizer, defaultMarkdownParser.tokens);

// markdown-it no conoce "- [ ] tarea": se reconoce el prefijo en los ítems de listas con viñetas.
const TASK = /^\[([ xX])\](?:[ \t]+|$)/;
function withTasks(node) {
  if (node.isLeaf) return node;
  const children = [];
  node.forEach((child) => {
    child = withTasks(child);
    const first = child.firstChild;
    const m = node.type === schema.nodes.bullet_list && first?.type === schema.nodes.paragraph
      && first.firstChild?.isText && TASK.exec(first.firstChild.text);
    if (m) child = child.type.create({ checked: m[1] !== ' ' }, child.content.replaceChild(0, first.cut(m[0].length)));
    children.push(child);
  });
  return node.copy(Fragment.from(children));
}

const serializer = new MarkdownSerializer({
  ...defaultMarkdownSerializer.nodes,
  list_item(state, node) {
    if (node.attrs.checked !== null) state.write(node.attrs.checked ? '[x] ' : '[ ] ');
    state.renderContent(node);
  },
}, defaultMarkdownSerializer.marks);

export const parse = (md) => withTasks(parser.parse(md));
export const serialize = (content) => serializer.serialize(content);

// Se dibuja desde el esquema de ProseMirror, así que el HTML escrito en la nota nunca se ejecuta.
const dom = DOMSerializer.fromSchema(schema);
export function progress(doc) {
  let done = 0, total = 0;
  doc.descendants(node => {
    if (node.type === schema.nodes.list_item && node.attrs.checked !== null) {
      total++;
      if (node.attrs.checked) done++;
    }
  });
  return total ? `${done}/${total}` : '';
}

export function renderInto(element, doc) {
  element.replaceChildren(dom.serializeFragment(doc.content));
  for (const a of element.querySelectorAll('a')) { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
  for (const img of element.querySelectorAll('img')) img.draggable = false;
}
