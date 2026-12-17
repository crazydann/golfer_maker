() => {
  document.querySelector('[data-do=begin]').click()
  const now = Date.now()
  Training.practice(state, now, 'near')
  state.journey.training.skills[2] = { level: 5, day: Training.day(now) }
  save()
  actions.training()
}
