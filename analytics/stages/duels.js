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
  if (['club', 'round', 'online'].includes(scenario)) {
    OnlineSync.configured = () => true
    OnlineSync.enter = async () => { throw Error('offline') }
    if (scenario !== 'club') {
      const mock = (id, name) => ({
        id, name, gender: 'male', look: 0, body: 0, level: 1, picks: [0, 0, 0], scores: [-1, 1, 0], focus: -1,
      })
      const entry = {
        uid: 'me', token: 'test', players: { me: mock(1, '가'), rival: mock(2, '나') }, updated: Date.now(),
      }
      OnlineSync.rooms = () => [entry]
      if (scenario === 'online') {
        entry.course = 1234
        entry.me = entry.players.me
        OnlineSync.byToken = () => entry
        OnlineSync.watch = () => {}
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
