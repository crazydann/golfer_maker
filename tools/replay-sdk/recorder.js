import { SessionReplay } from '@amplitude/session-replay-browser/lib/esm/session-replay'
import { ClickHandler, clickNonBatcher } from '@amplitude/session-replay-browser/lib/esm/hooks/click'
import { ScrollWatcher } from '@amplitude/session-replay-browser/lib/esm/hooks/scroll'
import { BeaconTransport } from '@amplitude/session-replay-browser/lib/esm/beacon-transport'
import { pageFor, scrollRoot, urlPlugin } from './heatmaps.js'

// The SDK normally keeps a single scroll maximum for the entire document,
// and looks up location.href when it records clicks. Both apps change screens
// without loading another document. Scope the pinned SDK's hooks to each view.
export class ScreenReplay extends SessionReplay {
  buildRRWebRecordOptions(config, hooks, emit, prefix) {
    this.syncPage = this.leavePage = null
    if (config.interactionConfig?.enabled !== true) return super.buildRRWebRecordOptions(config, hooks, emit, prefix)
    const { deviceId, sessionId, live, screen, sendScroll } = this.scope
    const mirror = this.recordFunction.mirror
    const currentUrl = () => pageFor(screen())
    const transport = new BeaconTransport({ sessionId, type: 'interaction' }, { ...config, handleSendEvents: sendScroll })
    // The SDK's page-exit fallback drains only rrweb frames. Scope clicks to
    // this view and flush via its interaction transport before a quick reload.
    const clicks = new BeaconTransport({ sessionId, type: 'interaction' }, config)
    const pending = []
    let timer
    const flushClicks = () => {
      clearTimeout(timer)
      timer = null
      const events = pending.splice(0)
      if (events.length && live()) clicks.send(deviceId, clickNonBatcher({ version: 1, events }))
    }
    const excluded = ['form', 'input', 'select', 'textarea', 'label', '[contenteditable]',
      '.amp-block', '[data-amp-block]', '.amp-mask', '[data-amp-mask]', ...config.privacyConfig.blockSelector, ...config.privacyConfig.maskSelector].join(',')
    let page = currentUrl()
    let watcher, onClick, announced
    // ScrollWatcher.send samples window again on exit. Only accept the
    // current view's own scroll offsets, including its nested mobile scroller.
    class ViewScroll extends ScrollWatcher {
      update() {
        if (page !== currentUrl()) return
        const root = scrollRoot()
        super.update(root === document ? { x: window.scrollX, y: window.scrollY }
          : { x: root.scrollLeft, y: root.scrollTop })
      }
    }
    const enter = () => {
      watcher = onClick = null
      if (page === 'about:blank') return
      const pageUrl = page
      watcher = new ViewScroll({
        send(id, packet) {
          for (const event of packet.events) event.pageUrl = pageUrl
          transport.send(id, packet)
        },
      }, config)
      onClick = new ClickHandler(config.loggerProvider, watcher).createHook({
        sessionId, deviceIdFn: () => deviceId, mirror, ugcFilterRules: [],
        eventsManager: {
          addEvent: ({ event }) => {
            const data = JSON.parse(event.data)
            data.pageUrl = pageUrl
            const raw = JSON.stringify(data)
            if (this.getSendDecision(sessionId) !== 'send') {
              // Preserve the SDK buffer while the minimum duration is pending.
              this.eventsManager.addEvent({ deviceId, sessionId, event: { type: 'interaction', data: raw } })
              return
            }
            pending.push(raw)
            if (pending.length >= 10) flushClicks()
            else timer ??= setTimeout(flushClicks, 750)
          },
        },
      })
    }
    const leave = () => {
      flushClicks()
      if (watcher && live()) {
        watcher.update()
        watcher.send(() => deviceId)()
      }
      watcher = onClick = null
    }
    enter()
    this.leavePage = leave
    this.syncPage = () => {
      if (!live() || !this.recordCancelCallback) return
      const next = currentUrl()
      if (page === next && (watcher || page === 'about:blank')) return
      leave()
      page = next
      enter()
      announced = true
      emit({ type: 6, timestamp: Date.now(), data: { plugin: urlPlugin, payload: {
        type: 'url-change-event', href: page, title: '', viewportWidth: innerWidth, viewportHeight: innerHeight,
      } } })
    }
    return super.buildRRWebRecordOptions(config, {
      mouseInteraction: e => {
        if (e.type !== 2 || !onClick || !live() || page !== currentUrl()) return
        const target = mirror.getNode(e.id)
        if (!target?.closest || target.closest(excluded)) return
        watcher.update()
        if (target.closest('.dialog-head') || !scrollRoot().contains(target)) {
          // The SDK adds the current scroll offset to every tap. The sticky
          // dialog header and navigation outside #game-scroll stay on screen.
          e = { ...e, x: e.x - watcher.currentScrollX, y: e.y - watcher.currentScrollY }
        }
        onClick(e)
      },
      scroll: e => {
        if (watcher && mirror.getNode(e.id) === scrollRoot()) watcher.update()
      },
    }, event => {
      if (event.type === 4) event.data.href = page
      if (event.type === 6 && event.data.plugin === urlPlugin) {
        // Hash changes and our screen observer can describe the same move.
        if (announced) return
        announced = true
        event.data.payload.href = page
      }
      emit(event)
    }, prefix)
  }
}
