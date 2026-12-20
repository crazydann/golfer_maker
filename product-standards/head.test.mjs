import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8')
test('the first head script declares this app’s Web Experiment project once and waits for participation', () => {
  const golf = JSON.parse(read('analytics/events.json')).service === 'golfer-maker'
  const key = read(golf ? 'assets/portfolio.js' : 'vendor/account/config.js')
    .match(/projectKey: '([a-f0-9]{32})', region: 'US'/)[1]
  const html = read('index.html')
  const head = html.match(/<head>([\s\S]*?)<\/head>/)[1]
  const first = head.match(/<script\b[^>]*>/)
  assert.ok(first && head.indexOf('Content-Security-Policy') >= 0 && head.indexOf('Content-Security-Policy') < first.index)
  assert.ok(first[0].includes('src="https://cdn.amplitude.com/script/' + key + '.js"'))
  for (const attr of ['id="amplitude-web-experiment"', 'type="text/plain"', 'referrerpolicy="no-referrer"']) {
    assert.ok(first[0].includes(attr))
  }
  assert.equal(html.match(/<script\b[^>]*src="https:\/\/cdn\.amplitude\.com\/script\//g)?.length, 1)
  assert.equal(html.match(/id="amplitude-web-experiment"/g)?.length, 1)
})
