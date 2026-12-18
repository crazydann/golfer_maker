'use strict'

// A shot is saved locally before animation. Sending it later appends one
// verified prefix at a time, even when several holes were played offline.
const OnlineSync = (() => {
  const B = OnlineBook
  const guestKey = 'golfer-maker-online-1'
  const memberKey = uid => guestKey + '-' + uid
  let key = guestKey, account = null
  try {
    const uid = localStorage.getItem('gm-session')
    if (uid && /^[A-Za-z0-9_-]{1,128}$/.test(uid)) {
      account = uid
      key = memberKey(uid)
    }
  } catch {}
  const byToken = token => book.find(e => e.token === token)
  const token = () => [...crypto.getRandomValues(new Uint8Array(16))]
    .map(n => n.toString(16).padStart(2, '0')).join('')
  const sends = new Map()
  const problems = new Map()
  let book = [], saved, broken = false, configured = false
  let joining = null, reserving = false, recovery
  let connection, watching, callback, lastRefresh = 0, watchVersion = 0

  const subscriptions = new Map()
  const list = 'list'

  function unpack(raw) {
    const data = raw === null ? [] : JSON.parse(raw)
    // While reserving a seat, the golfer and the book are one atomic
    // storage write. Only confirmed seats are available for play.
    const rooms = Array.isArray(data) ? data : data.rooms
    const draft = Array.isArray(data) ? null : data.joining
    if (!B.valid(rooms) || (draft != null && !B.validDraft(rooms, draft))) throw Error('storage')
    return { rooms, draft }
  }
  function blockBook() {
    book = []
    joining = null
    broken = true
  }
  function load() {
    try {
      saved = localStorage.getItem(key)
      const { rooms, draft } = unpack(saved)
      book = rooms
      joining = draft
      broken = false
    } catch { blockBook() }
  }
  load()

  const setup = location.protocol === 'file:' ? Promise.resolve() :
    import('./firebase-config.js').then(({ firebaseConfig, emulator }) => {
      configured = !!(emulator || firebaseConfig.apiKey)
      // v23 permitted local development overrides. Never use a player's key.
      try { localStorage.removeItem('golfer-maker-firebase-web') } catch {}
    }).catch(() => {})

  // Seats this UID holds in matches it has not finished or fully sent.
  // Another Firebase user cannot continue them from this browser.
  const seats = uid => !uid ? 0 : book.filter(e => e.uid === uid && (B.pending(e) || B.dirty(e))).length +
    Number(joining?.uid === uid)
  const stored = (rooms, draft) => JSON.stringify(draft ? { rooms, joining: draft } : rooms)

  // Read both slots on every attempt. Either a guest or a member slot can
  // already be open in memory when a previous move is being resumed.
  function migrateSeats(uid) {
    if (reserving) throw Error('pending')
    const source = localStorage.getItem(guestKey)
    if (source === null) return
    // Keep the entire damaged guest slot unreadable, including any rows
    // cached before the damage. It cannot block an independent member book.
    // Storage access errors and conflicts with a valid source still propagate.
    let guest
    try { guest = unpack(source) } catch {
      if (key === guestKey) blockBook()
      return
    }
    const { rooms, draft } = guest
    const mine = rooms.filter(e => e.uid === uid)
    const pending = draft?.uid === uid ? draft : null
    if (!mine.length && !pending) return
    if (localStorage.getItem(CloudSeason.journal(uid)) !== null) throw Error('conflict')
    const destination = memberKey(uid), previous = localStorage.getItem(destination)
    const target = unpack(previous)
    const merged = B.mergeSeats(uid, target.rooms, mine)
    if (target.draft && target.draft.uid !== uid) throw Error('identity')
    if (pending && target.draft && JSON.stringify(pending) !== JSON.stringify(target.draft)) throw Error('conflict')
    const nextDraft = pending || target.draft
    if (nextDraft && !B.validDraft(merged, nextDraft)) throw Error('conflict')
    const next = stored(merged, nextDraft)
    const rest = rooms.filter(e => e.uid !== uid), other = pending ? null : draft
    const remaining = rest.length || other ? stored(rest, other) : null
    if (localStorage.getItem(destination) !== previous) throw Error('conflict')
    if (next !== previous) localStorage.setItem(destination, next)
    if (localStorage.getItem(destination) !== next || localStorage.getItem(guestKey) !== source)
      throw Error('conflict')
    if (remaining === null) localStorage.removeItem(guestKey)
    else localStorage.setItem(guestKey, remaining)
    if (localStorage.getItem(guestKey) !== remaining) throw Error('storage')
    if (key === guestKey || key === destination) load()
  }

  // v53 could persist a member revision and sign out before moving that
  // member's seats. Do not present them in the next guest's lobby.
  function recoverGuest() {
    if (account || broken) return
    const owners = new Set(book.map(e => e.uid))
    if (joining) owners.add(joining.uid)
    for (const uid of owners) {
      const marker = localStorage.getItem('gm-season-sync-' + uid)
      if (marker === null) continue
      if (JSON.parse(marker)?.uid !== uid) throw Error('identity')
      migrateSeats(uid)
    }
  }

  function useAccount(uid) {
    if (reserving) throw Error('pending')
    connection = null
    lastRefresh = 0
    if (uid === account) {
      // The saved session can finish signing in after this view opened.
      if (watching) watch(watching)
      return
    }
    leave()
    const destination = uid ? memberKey(uid) : guestKey
    // A guest who links an account keeps the seats claimed with that UID.
    // Entries from an earlier anonymous user stay in the guest book and
    // never block the rest from moving.
    if (!account && uid && !broken && !localStorage.getItem(destination)) migrateSeats(uid)
    account = uid
    key = destination
    problems.clear()
    load()
    callback?.()
  }
  // Cloud restores commit this key together with the season and revision.
  // Never back up a stale tab's book or treat an unreadable book as empty.
  function checkedRooms(uid) {
    if (!uid || account !== uid) throw Error('identity')
    if (broken || localStorage.getItem(CloudSeason.journal(uid)) !== null) throw Error('storage')
    if (saved !== localStorage.getItem(key)) throw Error('conflict')
    return book
  }

  function write(next, draft = joining) {
    if (broken || !next || !B.valid(next)) throw Error('storage')
    try {
      if (account && localStorage.getItem(CloudSeason.journal(account)) !== null) throw Error('storage')
      if (saved !== localStorage.getItem(key)) {
        load()
        throw Error('stale')
      }
      const json = JSON.stringify(draft ? { rooms: next, joining: draft } : next)
      localStorage.setItem(key, json)
      saved = json
      book = next
      joining = draft
      if (account && !draft) MemberView.changed()
    } catch (error) {
      if (error.message === 'stale') throw error
      throw Error('storage')
    }
  }
  const put = entry => write(B.put(book, entry, Date.now()))

  async function client() {
    await setup
    if (!configured) throw Error('setup')
    if (!navigator.onLine) throw Error('offline')
    if (!connection) connection = import('./firebase-transport.js')
      .then(module => module.connect())
      .catch(error => { connection = null; throw error })
    return connection
  }
  function errorText(error) {
    const messages = {
      'auth/operation-not-allowed': '아직 게스트로 온라인 경기에 참가할 수 없어요. 링크로 점수를 주고받을 수 있어요.',
      'auth/configuration-not-found': '온라인 경기장을 준비하고 있어요. 지금은 링크로 점수를 주고받으세요.',
      'auth/invalid-api-key': '온라인 경기장을 준비하고 있어요. 일반 친구 대결은 이용할 수 있어요.',
      'permission-denied': '경기에 접근할 수 없어요. 초대가 만료되거나 마감됐을 수 있어요.',
      'failed-precondition': '온라인 경기를 준비하고 있어요. 일반 친구 대결은 이용할 수 있어요.',
      'not-found': '경기장을 찾을 수 없어요. 초대 주소를 확인해 주세요.',
      'resource-exhausted': '온라인 경기장 사용량이 많아요. 잠시 후 다시 시도해 주세요.',
      'auth/too-many-requests': '잠시 후 다시 시도해 주세요.',
      setup: '온라인 대결을 준비하고 있어요. 기존 친구 대결은 계속 이용할 수 있어요.',
      offline: '인터넷에 연결하면 기록을 다시 맞춰요.',
      invalid: '이 초대 주소의 경기를 찾을 수 없어요.',
      full: '네 명이 모두 참가한 경기예요.',
      storage: '이 브라우저의 저장 공간을 확인해 주세요. 육성 기록은 그대로예요.',
      stale: '다른 창에서 경기를 진행했어요. 다시 열어 주세요.',
      identity: '참가할 때 사용한 기기와 브라우저에서 열어 주세요.',
      conflict: '기록이 일치하지 않아 전송을 멈췄어요. 원래 경기를 진행한 기기에서 확인해 주세요.',
      limit: '경기 보관함이 가득 찼어요. 완료한 경기를 정리해 주세요.',
    }
    return messages[error.code] || messages[error.message] || '경기장에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.'
  }

  function confirm(entry) {
    write(B.put(book, entry, Date.now()), null)
    callback?.(entry.token)
    return entry
  }
  // The server may have accepted a golfer just as the app closed. Recover
  // only if the account, course and original card match the saved draft.
  async function recover(api) {
    if (recovery) return recovery
    const draft = joining
    if (!draft || reserving || api.uid !== draft.uid) return
    recovery = api.read(draft.token).then(doc => {
      if (joining !== draft) return byToken(draft.token)
      if (!doc?.players?.[api.uid]) {
        write(book, null)
        return
      }
      const entry = B.confirm(draft, doc)
      if (!entry) throw Error('conflict')
      return confirm(entry)
    }, error => {
      // A refused reservation creates no readable roster. Only discard an
      // unconfirmed join for this account, never a previously saved score.
      if (error.code !== 'permission-denied' || draft.players || joining !== draft) throw error
      write(book, null)
    }).finally(() => { recovery = null })
    return recovery
  }
  async function preview(key) {
    const api = await client()
    if (joining?.token === key) await recover(api)
    if (byToken(key)) return
    const info = await api.preview(key)
    if (!B.validPreview(info)) throw Error('invalid')
    return info
  }
  async function enter(state, invitation) {
    const current = sameAudience()
    let confirmed = false
    try {
      return await reserve(state, invitation, () => {
        if (current()) {
          if (invitation) usage.record('match_joined')
          else usage.record('match_created')
        }
        confirmed = true
      })
    } catch (error) {
      if (current()) {
        if (confirmed) usage.record('match_save_failed')
        else usage.record('match_entry_failed')
      }
      throw error
    }
  }
  async function reserve(state, invitation, onConfirmed) {
    const api = await client()
    const restored = await recover(api)
    if (!invitation && restored?.me.id === 1) return restored
    const id = invitation?.token ?? token()
    if (byToken(id)) return byToken(id)
    if (book.length >= B.limit) throw Error('limit')
    const now = Date.now()
    const course = invitation?.course ?? B.courseFor(id)
    const uid = api.uid
    let entry
    reserving = true
    try {
      const submittingKey = key
      if (invitation) {
        await api.join(id, info => {
          if (key !== submittingKey) throw Error('identity')
          if (!B.validPreview(info) || info.course !== course) throw Error('invalid')
          if (info.count >= 4) throw Error('full')
          entry = B.draft(book, state, id, uid, course, now, info.count)
          if (!entry) throw Error('conflict')
          write(book, entry)
          return B.project(entry.me)
        })
        entry = B.confirm(entry, await api.read(id))
        if (!entry) throw Error('conflict')
      } else {
        await api.transact(id, current => {
          if (key !== submittingKey) throw Error('identity')
          if (current) throw Error('conflict')
          entry = B.begin(book, state, id, uid, course, now)
          if (!entry) throw Error('conflict')
          write(book, entry)
          return { version: 1, host: uid, course, players: entry.players, closed: false }
        })
      }
      // The server accepted the seat. A failed device write leaves a recoverable draft.
      onConfirmed()
      return confirm(entry)
    } finally { reserving = false }
  }

  async function closeInvites(id) {
    const entry = byToken(id)
    const api = await client()
    if (!entry || entry.uid !== api.uid || entry.me.id !== 1 || byToken(id)?.uid !== api.uid)
      throw Error('identity')
    const doc = await api.close(id)
    if (byToken(id)?.uid === api.uid) receive(id, doc)
  }

  function receive(id, doc) {
    const local = byToken(id)
    if (!local) return
    const entry = B.sync(local, doc)
    // A listener may deliver an earlier snapshot while a transaction
    // acknowledgement is already local. Never rewind a seat.
    if (!entry) {
      if (!B.verify(doc)) throw Error('invalid')
      return
    }
    const played = JSON.stringify(local.players) !== JSON.stringify(entry.players)
    const changed = played || local.closed !== entry.closed || local.inviteUntil !== entry.inviteUntil
    if (played) put(entry)
    // The clubhouse groups results by the last play date. Invitation
    // metadata alone must never move a completed round to this week.
    else if (changed) write(book.map(e => e === local ? entry : e))
    // An opponent's update cannot acknowledge a failed local upload.
    const resolved = !B.dirty(entry) && problems.delete(id)
    if (resolved || changed) callback?.(id)
  }
  function failed(id, error) {
    problems.set(id, errorText(error))
    callback?.(id)
  }
  async function push(id) {
    const api = await client()
    while (byToken(id) && B.dirty(byToken(id))) {
      const local = byToken(id)
      if (api.uid !== local.uid) throw Error('identity')
      const updated = await api.transact(id, doc => {
        const entry = B.sync(local, doc)
        if (!entry) throw Error('conflict')
        if (!B.dirty(entry)) return doc
        const card = B.project(entry.me)
        const through = doc.players[api.uid].scores.length + 1
        card.scores = card.scores.slice(0, through)
        card.picks = card.picks.slice(0, through)
        if (card.focus >= through) card.focus = -1
        return { ...doc, players: { ...doc.players, [api.uid]: card } }
      })
      receive(id, updated)
    }
  }
  function flush(id) {
    if (sends.has(id)) return sends.get(id)
    if (!navigator.onLine || !byToken(id) || !B.dirty(byToken(id))) return
    const current = sameAudience()
    const task = push(id).then(() => {
      const entry = byToken(id)
      if (current() && entry && !B.dirty(entry)) usage.record('score_sync_finished')
    }, error => {
      if (current()) usage.record('score_sync_failed')
      failed(id, error)
    }).finally(() => sends.delete(id))
    sends.set(id, task)
    return task
  }
  // The share sheet and clipboard only confirm the local action. They
  // cannot confirm delivery. Keep the action off the public roster.
  function rememberLink(id, action) {
    const entry = byToken(id)
    if (!entry || entry.linkAction === 'shared' || entry.linkAction === action) return
    try {
      write(book.map(e => e === entry ? { ...entry, linkAction: action } : e))
      callback?.(id)
    } catch { /* An optional hint must not turn a successful share into an error. */ }
  }
  function play(id, index, pick, focus) {
    const entry = B.play(byToken(id), index, pick, focus)
    if (!entry) throw Error('stale')
    put(entry)
    flush(id)
    return entry
  }

  function pause() {
    watchVersion++
    for (const unsubscribe of subscriptions.values()) unsubscribe()
    subscriptions.clear()
  }
  function leave() {
    pause()
    watching = null
  }
  // Observe the bounded book only while the list is open. A single room
  // continues to use one listener. Never poll in the background.
  async function watch(id = list) {
    pause()
    const version = watchVersion
    watching = id
    if (!navigator.onLine || document.hidden || (!book.length && !joining)) return
    if (id === list && joining) await refresh()
    const wanted = id === list ? book.filter(e => !(B.full(e) && B.progress(e).status === 'finished'))
      : book.filter(e => e.token === id)
    if (version !== watchVersion || !wanted.length) return
    let api
    try { api = await client() }
    catch (error) {
      if (version === watchVersion) for (const e of wanted) failed(e.token, error)
      return
    }
    for (const { token } of wanted) {
      if (version !== watchVersion || !byToken(token)) continue
      try {
        if (api.uid !== byToken(token).uid) throw Error('identity')
        const unsubscribe = api.watch(token, doc => {
          if (version !== watchVersion) return
          try { receive(token, doc) } catch (e) { failed(token, e) }
        }, e => { if (version === watchVersion) failed(token, e) })
        subscriptions.set(token, unsubscribe)
        flush(token)
      } catch (e) { failed(token, e) }
    }
  }
  async function refresh(force = false) {
    if ((!book.length && !joining) || !navigator.onLine || document.hidden || !configured) return
    if (!force && Date.now() - lastRefresh < 60000) return
    lastRefresh = Date.now()
    if (joining && !reserving) {
      // Keep the draft on network failure. Opening the invitation or
      // creating a new game also retries recovery before taking a seat.
      try { await recover(await client()) } catch {}
    }
    for (const entry of book) {
      const id = entry.token
      if (id === watching || watching === list) continue
      if (B.full(entry) && Object.values(entry.players).every(p => p.scores.length === 3)) continue
      try {
        const api = await client()
        if (api.uid !== entry.uid) throw Error('identity')
        if (B.dirty(entry)) await flush(id)
        else receive(id, await api.read(id))
      } catch (e) { failed(id, e) }
    }
  }
  function listen(fn) {
    callback = fn
    setup.then(() => refresh())
    function resume() {
      if (document.hidden) return pause()
      if (watching) {
        callback?.(watching)
        watch(watching)
      }
      refresh(true)
    }
    document.addEventListener('visibilitychange', resume)
    window.addEventListener('online', resume)
    window.addEventListener('offline', () => { pause(); callback?.(watching) })
    window.addEventListener('storage', event => {
      if (event.key !== key && event.key != null) return
      load()
      callback?.(watching)
      if (watching === list) watch(list)
    })
  }

  return {
    setup, useAccount, migrateSeats, recoverGuest, memberKey, checkedRooms, listen, rememberLink, byToken, preview, enter, closeInvites, play, watch, leave, refresh, errorText, seats,
    reloadMember(uid) { if (uid && account === uid) load() },
    owner: () => account, rooms: () => book, problem: id => problems.get(id),
    hasReservation: () => !!joining || reserving || !!recovery || sends.size > 0 || broken,
    configured: () => configured, enabled: () => configured || book.length > 0,
    remove: id => write(book.filter(e => e.token !== id)),
  }
})()
