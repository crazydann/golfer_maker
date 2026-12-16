// rrweb masks text, but URL changes, attributes, inline styles and other plugins
// can also contain private data. Only allow the layout and pointer streams.
export const privacyConfig = {
  defaultMaskLevel: 'conservative',
  maskSelector: ['*'],
  maskAttributes: ['title', 'value', 'alt', 'aria-label', 'placeholder', 'name', 'data-field', 'data-match'],
  blockSelector: [
    '.amp-private', '[data-private]', '[contenteditable]', 'input', 'textarea', 'select', 'form', 'iframe',
    'canvas', 'video', 'audio', 'svg', 'object', 'embed', 'script', 'style', '[role=status]',
    '#membership', '#member-intro', '#social', '#friendly', '#creator', '#toast',
    '#accountPanel', '#settingsPanel', '#sheet', '#play', '#live', '#warn',
    '#view[data-r=stats]', '#view > .growth-title ~ *', '.home-records', '.workout-prefs',
    '.strip', '.cam', '.rec > .rh', '.caddie-note', '.cgrow', '.bm', '.check-growth',
    '.lvrow', '[data-interrupted]', '.xtra',
  ],
}

// Collect only the public same-origin CSS loaded by each app. Keep selectors
// useful in the replay without sending arbitrary class names or DOM IDs.
export function layouts() {
  const css = new Map(), selectors = new Set()
  const root = new URL('./', location.href).href
  for (const sheet of document.styleSheets) {
    if (!sheet.href?.startsWith(root) ||
        !/^(?:style|golf|vendor\/account\/account|assets\/[a-z-]+)\.css$/.test(sheet.href.slice(root.length))) continue
    try {
      const rules = [...sheet.cssRules].map(r => r.cssText).join('\n')
        .replace(/url\([^)]*\)/gi, 'none')
      for (const match of rules.matchAll(/[.#][a-zA-Z_][\w-]*/g)) selectors.add(match[0])
      css.set(sheet.href, rules)
    } catch { /* Inaccessible stylesheets are omitted. */ }
  }
  return { css, selectors }
}

function attributes(attrs, layout, tag) {
  const safe = {}
  if (tag === 'link' && layout.css.has(attrs.href)) return { _cssText: layout.css.get(attrs.href) }
  if (typeof attrs.class === 'string') {
    safe.class = attrs.class.split(/\s+/).filter(c => layout.selectors.has('.' + c)).join(' ')
  } else if (attrs.class === null) safe.class = null
  if (layout.selectors.has('#' + attrs.id)) safe.id = attrs.id
  for (const key of ['hidden', 'open', 'disabled', 'inert']) {
    if (Object.hasOwn(attrs, key)) safe[key] = attrs[key] === null ? null : ''
  }
  for (const key of ['rr_width', 'rr_height']) {
    if (/^\d+(?:\.\d+)?px$/.test(attrs[key])) safe[key] = attrs[key]
  }
  return safe
}

const masked = text => typeof text === 'string' ? text.replace(/[^\s]/g, '*') : ''
function node(n, layout) {
  if (n.attributes) n.attributes = attributes(n.attributes, layout, n.tagName)
  if ('textContent' in n) n.textContent = masked(n.textContent)
  for (const child of n.childNodes || []) node(child, layout)
}

// Format pinned to the rrweb event types in the lockfile. Unrecognised streams,
// including URL tracking, console/network plugins and input events, never leave.
export function cleanPacket(body, layout) {
  const { version, events } = JSON.parse(body)
  if (![1, 2].includes(version)) throw Error('replay protocol')
  const cleaned = []
  for (const raw of events) {
    const { type, timestamp, data } = JSON.parse(raw)
    if (type === 4) {
      data.href = 'about:blank'
    } else if (type === 2) {
      node(data.node, layout)
    } else if (type === 3 && data.source === 0) {
      for (const add of data.adds) node(add.node, layout)
      for (const attr of data.attributes) attr.attributes = attributes(attr.attributes, layout)
      for (const text of data.texts) text.value = masked(text.value)
    } else if (type !== 0 && type !== 1 &&
               !(type === 3 && [1, 2, 3, 4, 6, 12].includes(data.source))) continue
    cleaned.push(JSON.stringify({ type, timestamp, data }))
  }
  return cleaned.length ? JSON.stringify({ version, events: cleaned }) : null
}

// Respect remote sampling, minimum duration, targeting and stricter blocks.
// Remote logging, unmasking, network bodies and separate heatmaps have no grant.
export function configResponse(response) {
  const config = response?.configs?.sessionReplay
  if (!config || typeof config !== 'object') return null
  const { sr_sampling_config, sr_targeting_config, sr_privacy_config } = config
  const blockSelector = sr_privacy_config?.blockSelector
  return { configs: { sessionReplay: {
    sr_sampling_config, sr_targeting_config,
    sr_privacy_config: { defaultMaskLevel: 'conservative', blockSelector: blockSelector || [] },
  } } }
}
