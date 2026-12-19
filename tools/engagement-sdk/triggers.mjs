// Only triggers for the still-visible visit may wait for SDK startup.
// A private screen or a new visit to the same screen clears prior actions.
export function pendingTriggers(screen) {
  let view, rows = []
  function clear() {
    rows = []
    view = undefined
  }
  function add(event) {
    const id = event.event_properties?.screen_id
    const current = screen?.() ?? id
    if (event.event_type === 'screen_exited') return clear()
    if (view !== current || event.event_type === 'screen_viewed') clear()
    if (id && id !== current) return
    view = current
    if (rows.length < 32) rows.push(event)
  }
  function flush(forward) {
    const batch = rows, at = view
    clear()
    for (const event of batch) {
      if (screen && screen() !== at) break
      forward(event)
    }
  }
  return { clear, add, flush }
}
