async scenario => {
  // Synthetic guests only. Do not call Firebase or a real share target.
  if (!window.resetDuels) {
    Object.defineProperty(navigator, 'share', { value: async () => { throw new DOMException('', 'AbortError') } })
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async () => {} } })
    document.querySelector('[data-do=begin]').click()
    const originals = [MemberView, OnlineView, OnlineSync, Arena].map(api => [api, { ...api }])
    window.resetDuels = () => {
      // QA opens the next dialog before the native close event is dispatched.
      // Clear any active competition so a later lobby tap starts on its own.
      TourView.exit()
      popup.close()
      SocialView.stop()
      if (window.arenaFixture) {
        state.journey = window.arenaFixture.journey
        state.money = window.arenaFixture.money
        delete window.arenaFixture
        save()
      }
      for (const [api, original] of originals) Object.assign(api, original)
      for (const key of ['golfer-maker-field-1:guest', 'golfer-maker-friends-1', 'gm-relay-1-guest'])
        localStorage.removeItem(key)
    }
  }
  window.resetDuels()
  if (scenario.startsWith('stats')) {
    state.plan[0] = 2
    actions.home()
    if (scenario !== 'statsHome') actions.playerStats()
    if (scenario === 'statsChange') actions.statsPreview(1)
    return
  }
  if (scenario === 'jobs') return
  if (scenario === 'store') return shop()
  if (scenario === 'putt') return actions.putt()
  if (scenario === 'shot') return actions.signature()
  if (scenario === 'lobby') return FriendlyView.actions.friends()
  if (scenario === 'setup' || scenario === 'plan') {
    const a = FriendlyView.actions
    a.friends()
    a.friendSetup()
    if (scenario === 'plan') {
      a.friendDuel(1)
      FieldDuel.actions.fieldStrike()
      FieldDuel.actions.fieldConfirm()
    }
    return
  }
  if (scenario === 'field') return FieldDuel.open(0)
  if (scenario === 'daily') return FieldDuel.daily()
  if (scenario === 'playoff') return FieldDuel.playoff(1, () => {})
  if (['club', 'round', 'online', 'onlineList'].includes(scenario)) {
    OnlineSync.configured = () => true
    OnlineSync.enter = async () => { throw Error('offline') }
    if (scenario !== 'club') {
      const mock = (id, name) => ({
        id, name, gender: 'male', look: 0, body: 0, level: 1, picks: [0, 0, 0], scores: [-1, 1, 0], focus: -1,
      })
      const entry = {
        uid: 'me', token: 'e'.repeat(32), players: { me: mock(1, '가'), rival: mock(2, '나') }, updated: Date.now(),
      }
      entry.course = 1234
      entry.me = entry.players.me
      OnlineSync.rooms = () => [entry]
      if (scenario === 'online' || scenario === 'onlineList') {
        OnlineSync.byToken = () => entry
        OnlineSync.watch = () => {}
        if (scenario === 'onlineList') return OnlineView.actions.online()
        return OnlineView.room(entry.token)
      }
    }
    return Clubhouse.open()
  }
  if (scenario === 'arena:short') return ArenaView.setup({ balance: 0, kind: 'public' })
  if (scenario === 'arena:ranks') {
    const leaders = Array.from({ length: 8 }, (_, i) =>
      ({ name: 'SensitiveMarker391', rank: i + 1, score: 70 + i, me: i === 3, reward: 10 }))
    return ArenaView.detail({ id: 'w20000', kind: 'weekly', status: 'complete', rank: 4,
      leaders, players: 8, finished: 8, holes: 18, mine: 73, reward: 10 })
  }
  if (scenario === 'arena:guest') return actions.arenaHub()
  if (scenario === 'directory:guest') return actions.golfBrowse()
  if (scenario === 'ghost:guest') return Ghost.open()
  if (scenario === 'rivals:guest') return actions.loungeRivals()
  if (scenario === 'social' || scenario === 'recent' || /^(arena|ghost|directory|social):/.test(scenario)) {
    // Supply just the saved roster for this view. The analytics identity
    // remains an isolated guest and the member is never verified.
    const contacts = {
      member: () => ({}), verifiedMember: () => false,
      watchSocial(cb) {
        const relations = scenario.startsWith('directory:') || scenario === 'social:empty' || scenario === 'arena:outsider' ? [] :
          [{ status: 'accepted', pair: ['test', 'other'], from: 'test' }]
        cb({ relations, challenges: [] })
        return () => {}
      },
      getProfile: async uid => ({ uid, nickname: '동료', number: '22345678', accepts: true }),
    }
    MemberView.profile = () => ({ uid: 'test', nickname: '친구', number: '12345678', accepts: true })
    MemberView.api = () => contacts
    MemberView.syncArena = async () => true
    window.arenaFixture = { journey: state.journey, money: state.money }
    if (scenario.startsWith('ghost:') || scenario.startsWith('directory:')) {
      const card = { seed: 1, day: 19000, daily: false, scores: Array(18).fill(5) }
      const last = { card, scores: Array(18).fill(4), result: 'win', reward: 4 }
      const opponent = { uid: 'SyntheticGolfer391', nickname: 'SensitiveMarker391', accepts: true, level: 5,
        distance: 210, average: 79, rounds: 5, wins: 1, ties: 1, losses: 1, form: 'WDL', updatedAt: Date.now(), ghost: card }
      if (scenario.startsWith('ghost:')) {
        const round = TourMatch.create(state, card.seed, card.day, false, 0)
        const active = scenario === 'ghost:resume' ? { card, round } : null
        state.journey = { ...state.journey, ghost: { wins: 1, active, last } }
        if (scenario === 'ghost:result') return Ghost.board()
        if (scenario === 'ghost:setup') return Ghost.open(opponent)
        return Ghost.open()
      }
      window.arenaFixture.directory = [opponent, ...Array.from({ length: 28 }, (_, i) => ({
        ...opponent, uid: 'fixture' + i, nickname: '샘플' + i, updatedAt: opponent.updatedAt - i - 1, level: 10 + i,
      }))]
      window.arenaFixture.unavailable = scenario === 'directory:failed'
      if (scenario === 'directory:visits' || scenario === 'directory:visits-failed') {
        window.arenaFixture.directory = []
        window.arenaFixture.visitsFailed = scenario === 'directory:visits-failed'
        window.arenaFixture.visits = Array.from({length:13}, () => ({createdAt:Date.now()}))
      }
      if (scenario === 'directory:duel' || scenario === 'directory:duel-failed') {
        window.arenaFixture.directory = []
        window.arenaFixture.duelFailure = scenario === 'directory:duel-failed'
        window.arenaFixture.duelProfiles = [{uid:'@' + 'b'.repeat(26) + '87a41c',
          nickname:'버디87a41c', accepts:true, updatedAt:0, duel:true, basic:true}]
      }
      if (scenario === 'directory:operator') window.arenaFixture.operatorNames = ['이름확인']
      if (scenario === 'directory:accept' || scenario === 'directory:dismiss') {
        // Fresh synthetic members keep the saved decision independent across taps.
        const profile = { ...MemberView.profile(), uid: scenario.replace(':', '-') }
        MemberView.profile = () => profile
        await GolferDirectory.activate(profile.uid, false, false)
        return actions.home()
      }
      if (scenario === 'directory:published') window.arenaFixture.directory.push({ ...opponent, uid: 'test' })
      if (scenario === 'directory:contact' || scenario === 'directory:partial') {
        window.arenaFixture.directory = []
        window.arenaFixture.history = [{ uid:opponent.uid, nickname:opponent.nickname,
          origin:'weekly', updatedAt:Date.now(), room:'test' }]
        window.arenaFixture.historyError = scenario === 'directory:partial'
      }
      if (scenario === 'directory:empty') window.arenaFixture.directory = [{ ...opponent, uid: 'test' }]
      if (scenario === 'directory:basic') {
        const { uid, nickname, accepts, updatedAt } = opponent
        window.arenaFixture.directory = [{ uid, nickname, accepts, updatedAt, basic: true, ghost: null }]
      }
      if (scenario === 'directory:search') {
        await actions.golfBrowse()
        $('golf-query').value = '샘플'
        $('golf-query').dispatchEvent(new Event('input'))
        return
      }
      if (scenario === 'directory:ghost') return actions.golfGhosts()
      if (scenario === 'directory:quick') return actions.golfQuick()
      if (scenario === 'directory:publish' || scenario === 'directory:published') return actions.golfPublish()
      return actions.golfBrowse()
    }
    OnlineSync.rooms = () => [{
      uid: 'test', token: 'a'.repeat(32), players: { test: { scores: [] }, other: { scores: [] } }, me: { scores: [] },
    }]
    OnlineView.room = () => {}
    if (scenario === 'recent') Arena.recent = () => [{ uid: 'opponent', name: '동반자' }]
    if (!scenario.startsWith('arena:')) return SocialView.open()
    const stage = scenario.slice('arena:'.length)
    const id = 'ab'.repeat(16)
    const room = window.arenaFixture.room = {
      id, createdAt: Date.now(), host: 'other', to: 'test', players: ['other'], done: [],
      names: { other: 'SensitiveMarker391', test: '나' }, cards: {},
    }
    if (stage === 'waiting') Object.assign(room, { host: 'test', to: 'other', players: ['test'] })
    const complete = ['complete', 'rivals', 'outsider'].includes(stage)
    if (complete || ['play', 'unsent'].includes(stage)) room.players.push('test')
    if (room.players.includes('test')) {
      const hold = { pending: false }
      state.journey = { ...state.journey, arena: { uid: 'test', holds: { [id]: hold } } }
      if (complete || stage === 'unsent') {
        const T = TourMatch, course = ArenaBook.course(room)
        let round = T.create(state, course.seed, course.day, false, 0)
        for (let i = 0; i < 18; i++) {
          const club = T.bag(round, i)[1]
          round = T.putt(T.hit(round, { club, shape: 0, aim: 2 }), null)
        }
        hold.round = round
        room.done.push('other')
        room.cards.other = TourBook.encode(T.card(round))
        if (complete) {
          room.done.push('test')
          room.cards.test = room.cards.other
        }
      }
    }
    state.money = 249
    if (stage === 'inbox') return actions.arenaInbox()
    if (stage === 'rivals' || stage === 'outsider') return actions.loungeRivals()
    await actions.arenaHub()
    if (stage === 'lobby') return
    if (stage === 'setup') return actions.arenaJoin(0, 0, id)
    return actions.arenaDetail(0, 0, id)
  }
  if (scenario.startsWith('tour')) {
    // Build deterministic examples with the real engine. Only the final
    // trusted tap is under test. Never send a card or use an OS clipboard.
    const T = TourMatch, B = TourBook, a = TourView.actions
    const key = B.storageKey()
    localStorage.removeItem(key)
    if (scenario === 'tourLobby') return a.tourHub()
    if (scenario === 'tourSetup' || scenario === 'tourDNA') {
      a.tourHub()
      return scenario === 'tourSetup' ? a.tourSetup(0) : a.tourDNA()
    }

    // Fixed course and date keep the first green and the saved result
    // independent of the daily challenge and the season on the test device.
    const expired = scenario === 'tourExpired'
    let round = T.create(state, expired ? T.dailySeed(20000) : 12345, 20000, expired, 0)
    const hit = () => T.hit(round, { club: T.bag(round, round.holes.length)[1], shape: 0, aim: 2 })
    if (scenario === 'tourTee') {
      // Start on a hole with a choice of routes.
      while (T.course(round, round.holes.length).par === 3) round = T.putt(hit(), null)
    } else if (['tourArrival', 'tourRead', 'tourNext'].includes(scenario)) {
      round = hit()
      if (scenario === 'tourNext') round = T.putt(round, null)
    } else {
      for (let i = 0; i < 18; i++) round = T.putt(hit(), null)
    }
    const other = T.done(round) ? T.card(round) : null
    if (scenario === 'tourInvite' || expired) return TourView.fromLink(B.encode(other))
    B.save(localStorage, key, B.read(localStorage, key), round, other, Golf.life.koreaDay(Date.now()))
    a.tourHub()
    if (scenario === 'tourHistory') return
    a.tourResume(0)
    if (scenario === 'tourTee' && round.holes.length) TourPlay.actions.tourNext()
    if (scenario === 'tourRead') TourPlay.actions.tourRead()
    if (scenario === 'tourReview') a.tourReview()
    if (scenario === 'tourShare') a.tourShare()
    return
  }
  if (scenario.startsWith('relay')) {
    Relay.open()
    const a = Relay.actions
    if (scenario === 'relay') return
    if (scenario === 'relayShot' || scenario === 'relayCard') {
      a.relayNew(0)
      if (scenario === 'relayCard') a.relayPlay(0, 0)
      return
    }
    a.relayPaste()
    if (scenario === 'relayInvalid') return
    $('relay-input').value = Relay.encode({ seed: 100, mode: 0, picks: '1' })
    a.relayRead()
    if (scenario === 'relayResume') {
      a.relayAccept()
      Relay.open()
    }
    return
  }
  throw Error('Unknown test scenario ' + scenario)
}
