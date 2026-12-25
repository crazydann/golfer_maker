() => {
  // Isolated browser fixture only. Recreate a first visit after other
  // synthetic games. The last case starts a season for the next scenario.
  window.resetDuels?.()
  popup.close()
  localStorage.removeItem(saveKey)
  savedSnapshot = null
  hasSeason = false
  state = g.create()
  openCreator('new')
}
