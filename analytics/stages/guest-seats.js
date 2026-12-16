async () => {
  // Evaluated by product-standards/browser.py with members-api.js replaced.
  // A guest holds a seat made with the game's own rules, then tries to log
  // in to an existing account and sees the choice to keep or leave the match.
  const shown = selector => new Promise((resolve, reject) => {
    const start = performance.now()
    const check = () => document.querySelector(selector) ? resolve()
      : performance.now() - start > 4000 ? reject(Error('Not shown: ' + selector)) : setTimeout(check, 50)
    check()
  })
  const golfer = g.create({ name: '연습', age: 30, gender: 'female', personality: 2, look: 1 })
  const seat = OnlineBook.begin([], golfer, '0123456789abcdef0123456789abcdef', 'qa-guest', 5, Date.now())
  localStorage.setItem('golfer-maker-online-1', JSON.stringify([seat]))
  // OnlineSync reloads its book when another tab writes it.
  dispatchEvent(new StorageEvent('storage', { key: 'golfer-maker-online-1' }))
  if (OnlineSync.seats('qa-guest') !== 1) throw Error('No guest seat')
  actions.member()
  await shown('#membership [data-do=memberLogin]')
  actions.memberLogin()
  await shown('#guest-seats')
}
