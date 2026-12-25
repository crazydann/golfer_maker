// These are reporting keys for each SPA. Never derive one from location, a
// link, a DOM attribute or document.title. Private views have no heatmap.
const root = 'https://crazydann.github.io/golfer_maker/'
const views = `daily weekly tasks training tour_hub tour_setup tour_play online_list
  arena_hub arena_setup golf_directory friends clubhouse shot putt near trial_near trip_near lesson
  play_styles swing_studio shop guide activity story`.split(/\s+/)
const pages = new Map([['home', root], ...views.map(id => [id, root + id])])
const urls = new Set(pages.values())
export const pageFor = screen => pages.get(screen) || 'about:blank'
export const safeUrl = url => urls.has(url) ? url : 'about:blank'
// On phones, the content scrolls independently of the bottom navigation.
export const scrollRoot = () => document.querySelector('#popup[open]') ||
  (matchMedia('(max-width: 900px)').matches && !document.body.classList.contains('creating')
    ? document.getElementById('game-scroll') || document : document)
export const urlPlugin = 'amplitude/url-tracking@1'

const dimension = n => Number.isInteger(n) && n > 0 && n < 65536
const position = n => Number.isFinite(n) && n >= 0 && n < 1000000
const tag = /^(?:html|body|main|header|footer|section|article|aside|nav|div|span|p|b|i|strong|small|em|ul|ol|li|h[1-6]|a|button|summary|details|img|svg|path)$/

// Keep only structural selectors that can actually match the masked snapshot.
// No arbitrary ids, attribute selectors, strings, escaped names or link values.
function publicSelector(value, layout) {
  if (typeof value !== 'string' || !value || value.length > 256) return
  const parts = value.split(/ > | /)
  if (parts.every(part => {
    const name = part.replace(/:nth-child\([1-9]\d{0,2}\)$/, '')
    return tag.test(name) || (/^[.#][\w-]+$/.test(name) && layout.selectors.has(name))
  })) return value
}

// The SDK uses raw objects for interactions, unlike the rrweb string frames.
// Validate again on exit, even for events already sanitized before buffering.
export function cleanInteraction(body, layout, scroll = false) {
  const { version, events } = JSON.parse(body)
  if (version !== 1 || !Array.isArray(events)) return null
  const clean = []
  for (const e of events) {
    if (!e || !urls.has(e.pageUrl) || !Number.isSafeInteger(e.timestamp) || e.timestamp <= 0 ||
        !dimension(e.viewportWidth) || !dimension(e.viewportHeight)) continue
    const { type, pageUrl, timestamp, viewportWidth, viewportHeight } = e
    const base = { type, pageUrl, timestamp, viewportWidth, viewportHeight }
    if (!scroll && type === 'click' && e.count === 1 && position(e.x) && position(e.y)) {
      clean.push({ ...base, x: e.x, y: e.y, count: 1, selector: publicSelector(e.selector, layout) })
    } else if (scroll && type === 'scroll') {
      const { maxScrollX, maxScrollY, maxScrollWidth, maxScrollHeight } = e
      if ([maxScrollX, maxScrollY, maxScrollWidth, maxScrollHeight].every(position)) {
        clean.push({ ...base, maxScrollX, maxScrollY, maxScrollWidth, maxScrollHeight })
      }
    }
  }
  return clean.length ? JSON.stringify({ version, events: clean }) : null
}
