scenario => {
  // Synthetic guests only. Do not call Firebase or a real share target.
  if (!window.resetDuels) {
    Object.defineProperty(navigator, 'share', { value: async () => { throw new DOMException('', 'AbortError') } })
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async () => {} } })
    document.querySelector('[data-do=begin]').click()
    const originals = [MemberView, OnlineView, OnlineSync].map(api => [api, { ...api }])
    window.resetDuels = () => {
      popup.close()
      for (const [api, original] of originals) Object.assign(api, original)
      for (const key of ['golfer-maker-field-1:guest', 'golfer-maker-friends-1', 'gm-relay-1-guest'])
        localStorage.removeItem(key)
    }
  }
  window.resetDuels()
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
  if (scenario === 'social') {
    // Supply just the saved roster for this view. The analytics identity
    // remains an isolated guest and the member is never verified.
    const contacts = {
      verifiedMember: () => false,
      watchSocial(cb) {
        cb({ relations: [{ status: 'accepted', pair: ['test', 'other'], from: 'test' }], challenges: [] })
        return () => {}
      },
      getProfile: async uid => ({ uid, nickname: '동료', number: '22345678', accepts: true }),
    }
    MemberView.profile = () => ({ uid: 'test', nickname: '친구', number: '12345678' })
    MemberView.api = () => contacts
    OnlineSync.rooms = () => [{
      uid: 'test', token: 'a'.repeat(32), players: { test: { scores: [] }, other: { scores: [] } }, me: { scores: [] },
    }]
    OnlineView.room = () => {}
    return SocialView.open()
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
