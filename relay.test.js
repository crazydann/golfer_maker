'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const relay = require('./assets/relay.js')

const start = { seed: 0xffffffff, mode: 0, picks: '' }
const first = relay.play(start, 0, 0)
const second = relay.play(first, 1, 1)
const finish = relay.play(second, 0, 2)

test('relay links are canonical, compact, versioned and carry no profile fields', () => {
  const encoded = relay.encode({ ...finish, name: '골퍼', uid: 'secret', stats: [93, 75, 63, 40] })
  assert.equal(encoded, relay.encode(finish))
  assert.deepEqual(relay.decode(encoded), finish)
  assert.equal(finish.picks, '034')
  assert.equal(relay.play(finish, 1, 0), null)
  for (const bad of [null, {}, '', encoded + '\n', encoded.slice(0, -1),
    encoded.replace('034', '030'), encoded.replace('1.', '2.'), 'a'.repeat(4096),
    encoded + '?private', '#relay=1.0.0.0.0', '#friends=' + encoded]) {
    assert.equal(relay.decode(bad), null)
  }
  for (const bad of [{ seed: -1 }, { seed: 0x100000000 }, { mode: 6 },
    { picks: 1 }, { picks: '0123' }, { picks: '8' }, { mode: 2, picks: '7' }]) {
    assert.throws(() => relay.encode({ ...start, ...bad }))
  }
})

test('receiving a newer card extends the local choices, stale and forked branches cannot replace them', () => {
  assert.equal(relay.compare(undefined, second), 'new')
  assert.equal(relay.compare(first, second), 'new')
  assert.equal(relay.compare(second, first), 'local')
  assert.equal(relay.compare(first, first), 'local')
  assert.equal(relay.compare(first, relay.play(start, 1, 1)), 'conflict')
  assert.equal(relay.compare(start, { ...start, seed: 1 }), 'conflict')
})

test('a lender gives only one fixed specialty and the borrower cannot swap it', () => {
  for (let i = 0; i < 4; i++) {
    let loan = { ...start, mode: 2 + i }
    for (const pick of [1, 0, 1]) loan = relay.play(relay.decode(relay.encode(loan)), pick, 1)
    assert.deepEqual([...loan.picks].map(Number), [2 * i + 1, 2 * i, 2 * i + 1])
    assert.equal(relay.play(loan, 0, 2), null)
  }
})

test('two teams play the same course, execution and lie affect the next shot', () => {
  let card = { ...start, mode: 1 }
  for (const skill of [0, 1, 2, 0, 1, 2]) {
    card = relay.play(relay.decode(relay.encode(card)), skill % 2, skill)
  }
  assert.equal(relay.play(card, 1, 0), null)
  const scores = new Set()
  let changedTee = 0, changedApproach = 0, changedPutt = 0, draws = 0, ties = 0
  for (let seed = 1; seed <= 1000; seed++) {
    const a = relay.hole(seed, card.picks.slice(0, 3))
    const b = relay.hole(seed, card.picks.slice(3), true)
    assert.deepEqual(b.shots, relay.hole(seed, card.picks.slice(3), true).shots)
    assert.equal(a.wind, b.wind)
    assert.equal(a.total, b.total)
    draws += Number(relay.verdict(a, b) === '두 팀 동점')
    ties += Number(a.score === b.score)
    scores.add(a.score)
    changedTee += Number(a.remaining !== relay.hole(seed, '134').remaining)
    changedApproach += Number(a.metres !== relay.hole(seed, '024').metres)
    changedPutt += Number(a.score !== relay.hole(seed, '035').score)
    for (const bold of [0, 1]) {
      for (const skill of [0, 1, 2, 3]) {
        const { make, miss } = a.putt(bold, skill)
        assert.ok(make > 0 && miss > 0 && make + miss <= 100)
      }
    }
  }
  assert.ok(draws < 20 && ties > 200)
  assert.deepEqual([...scores].sort(), [3, 4, 5, 6])
  assert.ok(changedTee > 800 && changedApproach > 500 && changedPutt > 100)
})

test('foursomes break ties via green hit and first putt distance, down to the displayed precision', () => {
  const green = { score: 4, sand: false, metres: 5.81 }
  const sand = { score: 4, sand: true, metres: 1.43 }
  assert.equal(relay.verdict(green, sand), 'A팀 니어핀 승')
  assert.equal(relay.verdict(sand, green), 'B팀 니어핀 승')
  assert.equal(relay.verdict(green, { ...green, metres: 5.84 }), '두 팀 동점')
  assert.equal(relay.verdict(green, { ...green, metres: 5.72 }), 'B팀 니어핀 승')
  assert.equal(relay.verdict(green, { ...sand, score: 3 }), 'B팀 승리')
})

test('pending login, account switches and cross-tab changes cannot overwrite someone else’s card', () => {
  const { readFileSync } = require('node:fs')
  const { runInNewContext } = require('node:vm')
  const values = new Map()
  const events = []
  let member = null, retry
  const browser = runInNewContext(readFileSync(require.resolve('./assets/relay.js'), 'utf8') + '\nRelay', {
    MemberView: { profile: () => member },
    inviteOpened: () => events.push('invite_opened'),
    localStorage: { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) },
    usage: { record: event => events.push(event) },
    location: { origin: 'https://example.com', pathname: '/' },
    state: { stats: [45, 49, 42, 39] },
    navigator: {}, popup: { open: true }, $: () => ({ isConnected: true }),
    setTimeout: cb => { retry = cb }, show() {}, schedule() {},
  })
  assert.equal(browser.fromLink('https://elsewhere.example/' + relay.encode(first)), false)
  values.set('gm-session', 'a')
  assert.equal(browser.fromLink(relay.encode(first)), true)
  assert.equal(browser.pending(), false)
  assert.deepEqual(events, [], 'restoration is still pending')
  member = { uid: 'a' }
  retry()
  browser.actions.relayAccept()
  assert.equal(browser.pending(), true)
  const a = values.get('gm-relay-1-member-a')
  assert.equal(values.has('gm-relay-1-guest'), false)
  member = { uid: 'b' }
  values.set('gm-session', 'b')
  assert.equal(browser.pending(), false)
  browser.actions.relayPlay(1, 1)
  assert.equal(values.get('gm-relay-1-member-a'), a)
  assert.equal(values.has('gm-relay-1-member-b'), false)
  member = { uid: 'a' }
  values.set('gm-session', 'a')
  values.set('gm-relay-1-member-a', JSON.stringify([[relay.encode(second), 1]]))
  browser.actions.relayPlay(1, 1)
  assert.deepEqual(events, ['invite_opened', 'relay_link_accepted', 'relay_save_failed', 'relay_save_failed'])
})
