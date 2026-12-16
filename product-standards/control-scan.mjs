// Static review inventory only. Never evaluate templates or collect browser values.
// A source occurrence is a review point, not a runtime click or a unique action.
const controls = new Set(['button', 'input', 'select', 'textarea', 'form', 'summary'])
const roles = new Set([
  'button', 'checkbox', 'combobox', 'link', 'menuitem', 'menuitemcheckbox',
  'menuitemradio', 'option', 'radio', 'searchbox', 'slider', 'spinbutton',
  'switch', 'tab', 'textbox', 'treeitem',
])
const interactions = new Set([
  'click', 'dblclick', 'auxclick', 'contextmenu', 'submit', 'reset', 'change',
  'input', 'toggle', 'cancel', 'keydown', 'keyup', 'keypress', 'wheel',
  'pointerdown', 'pointerup', 'pointermove', 'pointercancel', 'dragstart',
  'dragend', 'drop', 'mousedown', 'mouseup', 'touchstart', 'touchend', 'touchmove',
])
const identifier = /^[A-Za-z_][A-Za-z0-9_.-]{0,63}$/

function controlId(tag, raw) {
  // Ignore template expressions. Only explicit identifier fields may
  // contribute values. Never emit arbitrary data-* values or whole hrefs.
  const attrs = new Map()
  const attribute = /\s+([\w:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g
  for (const [, name, a, b, c] of raw.replace(/\$\{[^}]*\}/g, '*').matchAll(attribute)) {
    attrs.set(name.toLowerCase(), a ?? b ?? c ?? '')
  }
  if (tag === 'input' && attrs.get('type')?.toLowerCase() === 'hidden') return
  for (const [name, label] of [['data-analytics-id', 'analytics'], ['data-do', 'do'], ['data-action', 'action']]) {
    if (attrs.has(name)) return identifier.test(attrs.get(name)) ? label + ':' + attrs.get(name) : 'dynamic:' + label
  }
  const role = attrs.get('role')?.toLowerCase()
  const inline = [...attrs.keys()].some(k => k.startsWith('on') && interactions.has(k.slice(2)))
  const link = tag === 'a' && attrs.has('href')
  if (!controls.has(tag) && !link && !roles.has(role) && !inline) return

  const id = attrs.get('id')
  if (identifier.test(id ?? '')) return 'id:' + id
  if (link && /^#[A-Za-z][\w-]{0,31}$/.test(attrs.get('href'))) return 'route:' + attrs.get('href').slice(1)
  const data = [...attrs.keys()].find(k => /^data-[a-z][\w-]*$/.test(k))
  if (data) return 'data:' + data.slice(5)
  if (attrs.has('id')) return 'dynamic:id'
  if (attrs.has('data-')) return 'dynamic:data'
  return 'unkeyed:' + (roles.has(role) ? role : tag)
}

export function scanControls(text) {
  const ids = []
  // Inspect source markup, including strings in JS. Skip CSS selectors.
  // Keep comparisons in quoted values and simple template expressions intact.
  const opening = /<([a-z][\w-]*)(?=[\s/>$])((?:[^<>"'$]|"[^"]*"|'[^']*'|\$(?!\{)|\$\{(?:[^{}<]|<(?![a-z])|\{[^{}<]*\})*\})*)>/gi
  for (const [, name, raw] of text.matchAll(opening)) {
    const id = controlId(name.toLowerCase(), raw)
    if (id) ids.push(id)
  }
  for (const [, tag] of text.matchAll(/\.createElement\s*\(\s*['"\x60]([a-z]+)['"\x60]/gi)) {
    if (controls.has(tag.toLowerCase()) || tag === 'a') ids.push('create:' + tag.toLowerCase())
  }
  for (const [, type] of text.matchAll(/\baddEventListener\s*\(\s*['"\x60]([a-z]+)['"\x60]\s*,/g)) {
    if (interactions.has(type)) ids.push('listener:' + type)
  }
  for (const [, type] of text.matchAll(/\.on([a-z]+)\s*=(?![=>]|(?:\s*[\w.]+\s*=)*\s*(?:null|undefined)\b)/g)) {
    if (interactions.has(type)) ids.push('handler:' + type)
  }
  return ids.sort()
}
