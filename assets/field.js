'use strict'

// Shared view for a hole. Each stage owns one animation and releases it on
// replacement, even when a dialog is reused without closing between strokes.
const Field = (() => {
  let current
  const clamp = (n, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, n))
  const metres = (n) => Number(Math.abs(n)).toFixed(1) + ' m'
  const side = (n) => (n < 0 ? '왼쪽' : n > 0 ? '오른쪽' : '중앙')
  const gap = (n) => (Math.abs(n) < 1 ? Math.round(100 * Math.abs(n)) + ' cm' : metres(n))
  const measure = (n) => `<strong>${n}</strong><span>m</span>`
  const header = (no, title, distance, read = '') => `
    <div class="field-heading">
      <div class="field-eyebrow"><span>${no}</span><i>/</i>${title}</div>
      <div class="field-distance">${measure(distance)}</div>
      <div class="field-read">${read}</div>
    </div>`

  // One pointer owns the preview until release. An interrupted gesture restores
  // its starting value and can never strike a ball or commit a different view.
  let gesture, lastTick = -Infinity
  function buzz(length) {
    if (effectsEnabled && soundAllowed() && !reducedMotion.matches) {
      try { navigator.vibrate?.(length) } catch { /* optional on mobile */ }
    }
  }
  function feedback() {
    if (performance.now() - lastTick < 85 || !effectsEnabled || !soundAllowed()) return
    lastTick = performance.now()
    mixer?.tick?.()
    buzz(6)
  }
  const impact = () => buzz(15)
  function adjust(control, method, tour = false, reverse) {
    feedback()
    shotSetupChanged(control, method, tour, reverse)
  }
  function slide(element, {
    get, set, min, max, pixels, step, control, active, tour = false, method = 'drag', report,
  }) {
    let start
    const same = (e) => start && start.id === e.pointerId
    function finish(cancelled) {
      if (!start) return
      const { id, value, moved } = start
      start = gesture = null
      if (element.hasPointerCapture(id)) element.releasePointerCapture(id)
      if (!element.isConnected || !active()) return
      if (cancelled) {
        if (get() !== value) set(value)
        if (moved) shotSetupCancelled(control, method, tour)
      } else if (get() !== value) {
        report(value, method)
      }
    }
    const handle = { present: () => element.isConnected && dialog.open, cancel: () => finish(true) }
    // Full-screen practice has no scroll. The tour dialog needs native
    // vertical scrolling, which cancels a pending horizontal adjustment.
    function preventSwipe(e) {
      if (!e.cancelable || !active() || e.touches.length !== 1) return
      const touch = e.touches[0]
      if (!tour || (start && Math.abs(touch.clientX - start.x) > Math.abs(touch.clientY - start.y)))
        e.preventDefault()
    }
    if (tour) element.addEventListener('touchmove', preventSwipe, { passive: false })
    else element.addEventListener('touchstart', preventSwipe, { passive: false })
    element.addEventListener('pointerdown', e => {
      if (gesture || !e.isPrimary || e.button !== 0 || !active()) return
      e.preventDefault()
      element.setPointerCapture(e.pointerId)
      start = { id: e.pointerId, x: e.clientX, y: e.clientY, value: get(), unit: Math.max(1, pixels()) }
      gesture = handle
    })
    function move(e) {
      if (!same(e) || !active()) return
      const dx = e.clientX - start.x
      // A thumb can drift a few pixels on release, especially on narrow rulers.
      if (!start.moved && (Math.abs(dx) < 4 || (tour && Math.abs(e.clientY - start.y) > Math.abs(dx)))) return
      const steps = Math.sign(dx) * Math.round(Math.abs(dx) / start.unit)
      const value = clamp(Math.round((start.value + steps * step) * 100) / 100, min, max)
      if (value === get()) return
      start.moved = true
      set(value)
      feedback()
    }
    element.addEventListener('pointermove', move)
    element.addEventListener('pointerup', e => {
      if (!same(e)) return
      move(e)
      finish(false)
    })
    for (const type of ['pointercancel', 'lostpointercapture'])
      element.addEventListener(type, e => { if (same(e)) handle.cancel() })
  }

  function reporter(get, control, tour = false) {
    let previous = 0
    function report(before, method) {
      const sign = Math.sign(get() - before)
      if (!sign) return
      if (method === 'button' || method === 'keyboard') feedback()
      shotSetupChanged(control, method, tour, previous ? sign !== previous : undefined)
      previous = sign
    }
    report.reset = () => { previous = 0 }
    return report
  }

  // Native range for keyboard and assistive technology. Touch and mouse use
  // the same relative steps on both the landscape and the graduated scale.
  function bind(view, { get, set, control, min, max, step, active, pixels, input }) {
    const report = reporter(get, control)
    const enabled = () => view.present() && active()
    const config = { get, set, control, min, max, step, active: enabled, pixels, report }
    if (pixels) slide(view.canvas, config)
    if (input) {
      slide(input.closest('.field-meter'), {
        ...config, method: 'slider', pixels: () => input.parentNode.clientWidth * step / (max - min),
      })
      input.oninput = () => {
        if (!enabled() || gesture) return
        const before = get()
        set(input.valueAsNumber)
        report(before, 'keyboard')
      }
    }
    function nudge(direction) {
      if (!enabled() || gesture) return
      const before = get()
      set(clamp(Math.round((before + direction * step) * 100) / 100, min, max))
      report(before, 'button')
    }
    nudge.reset = report.reset
    return nudge
  }

  function guide(c, x, y, tx, ty, w) {
    c.save()
    c.shadowColor = '#152811'
    c.shadowBlur = w * 0.006
    c.lineWidth = w * 0.004
    c.strokeStyle = '#fffadcde'
    c.setLineDash([w * 0.014, w * 0.012])
    c.beginPath()
    c.moveTo(x, y)
    c.lineTo(tx, ty)
    c.stroke()
    c.setLineDash([])
    c.strokeStyle = '#ffe09b'
    c.lineWidth = w * 0.005
    c.beginPath()
    c.arc(tx, ty, w * 0.027, 0, Math.PI * 2)
    c.stroke()
    c.restore()
  }

  // Native range semantics with a calibrated scale and larger end targets.
  function ruler(id, label, lo, hi, step, minus, plus, readout) {
    const aim = id === 'shot-aim'
    return `<div class="field-dial">
      <button ${minus} aria-label="${aim ? '왼쪽 1 m' : label + ' 줄이기'}">${icon(aim ? 'left' : 'minus', 18)}</button>
      <div class="field-meter">
      ${readout}
      <div class="field-scale" style="--ticks:${Math.round((hi - lo) / step)}">
        <i></i>
        <input id="${id}" type="range" min="${lo}" max="${hi}" step="${step}" aria-label="${label}">
      </div></div>
      <button ${plus} aria-label="${aim ? '오른쪽 1 m' : label + ' 늘리기'}">${icon(aim ? 'chevron' : 'plus', 18)}</button>
    </div>`
  }
  function dial(input, value, text) {
    input.value = value
    input.setAttribute('aria-valuetext', text)
    const pct = (value - input.min) / (input.max - input.min)
    input.parentNode.style.setProperty('--pos', pct * 100 + '%')
  }

  function open(kind, title, body) {
    current?.destroy()
    show(
      title,
      `<section class="field ${kind}">
      <canvas class="field-view" role="img" aria-label="${title}"></canvas>
      <div class="field-vignette"></div>
      ${body}
      <button class="field-skip" hidden>결과 보기 ${icon('chevron', 18)}</button>
      <div class="field-error" role="alert" hidden>코스를 불러올 수 없습니다. 연결을 확인한 뒤 다시 열어 주세요.</div>
    </section>`,
    )
    const root = popup.querySelector('.field')
    const get = (selector) => root.querySelector(selector)
    const canvas = get('canvas')
    const ctx = canvas.getContext('2d')
    // iOS can decline a new canvas when the tab runs out of graphics memory.
    // Keep the actual controls and scoring available over a still course.
    if (!ctx) {
      const course = kind === 'putting' ? 'green' : 'lake'
      canvas.style.background = `center / cover url("assets/field/${course}.webp")`
    }
    let maxY = 1
    const controls = get('.putt-controls, .approach-controls')
    let frame,
      stopSound,
      draw,
      finish,
      alive = true
    const present = () => alive && root.isConnected && popup.open
    function resize() {
      if (!ctx || !present() || !canvas.clientWidth || !canvas.clientHeight) return
      const w = canvas.clientWidth,
        h = canvas.clientHeight
      if (controls?.offsetHeight && !root.classList.contains('playing'))
        maxY = w < root.clientWidth ? 1 : 1 - (controls.offsetHeight + 26) / h
      const ratio = Math.min(2.5, Math.max(1.6, devicePixelRatio), 1920 / h, 1250 / w)
      canvas.width = Math.round(w * ratio)
      canvas.height = Math.round(h * ratio)
      draw?.()
    }
    const resizeObserver = window.ResizeObserver && new ResizeObserver(resize)
    function watchSize() {
      if (resizeObserver) resizeObserver.observe(canvas)
      else window.addEventListener('resize', resize)
    }
    watchSize()
    resize()

    function stop() {
      cancelAnimationFrame(frame)
      stopSound?.()
      stopSound = null
      finish = null
      get('.field-skip').hidden = true
      root.classList.remove('playing')
    }
    function destroy() {
      if (!alive) return
      alive = false
      stop()
      if (resizeObserver) resizeObserver.disconnect()
      else window.removeEventListener('resize', resize)
      if (current?.root === root) current = null
    }
    const animate = (duration, renderFrame, done) => {
      stop()
      function end() {
        stop()
        if (present()) done()
      }
      if (!ctx || reducedMotion.matches) return end()
      root.classList.add('playing')
      const skip = get('.field-skip')
      skip.hidden = false
      skip.onclick = end
      skip.focus({ preventScroll: true })
      finish = end
      let start
      function tick(time) {
        if (!present()) return destroy()
        start ??= time
        const t = Math.max(0, (time - start) / 1000)
        if (t >= duration) return end()
        const cancel = renderFrame(t)
        if (cancel) stopSound = cancel
        frame = requestAnimationFrame(tick)
      }
      frame = requestAnimationFrame(tick)
    }
    function load(name, ready) {
      const image = new Image()
      image.onload = () => {
        if (present()) ready(image)
      }
      image.onerror = () => {
        const error = present() && get('.field-error')
        // A view loads up to two images but shows one error, so report it once.
        if (!error || !error.hidden) return
        error.hidden = false
        usage.record('practice_load_failed')
      }
      image.src = 'assets/field/' + name + '.webp'
    }
    function resume() {
      current?.destroy()
      alive = true
      current = view
      watchSize()
      resize()
    }
    const view = {
      resume,
      root,
      canvas,
      ctx,
      get,
      present,
      animate,
      destroy,
      get maxY() { return maxY },
      load,
      onResize(fn) {
        draw = fn
      },
      skip: () => finish?.(),
    }
    current = view
    return view
  }

  // Preserve only the completed approach. Returning to it must not re-play
  // the swing or pay out a second daily reward.
  function backToResult() {
    if (!current?.present() || !current.get('.field-result:not([hidden])')) return
    const returnTo = current
    const nodes = [...popup.children]
    const focus = returnTo.root.contains(document.activeElement)
      ? document.activeElement
      : returnTo.get('.field-result button')
    return () => {
      popup.replaceChildren(...nodes)
      returnTo.resume()
      DailyActions.paint(returnTo.root)
      focus?.focus({ preventScroll: true })
    }
  }

  // Position the known green in the art independently of the device aspect.
  function landscape(c, image, focusX, focusY, anchorX, anchorY) {
    const w = c.canvas.width,
      h = c.canvas.height
    const scale = Math.max(w / image.width, h / image.height)
    const width = image.width * scale,
      height = image.height * scale
    const x = clamp(w * anchorX - width * focusX, w - width, 0)
    const y = clamp(h * anchorY - height * focusY, h - height, 0)
    c.drawImage(image, x, y, width, height)
    return [x + focusX * width, y + focusY * height]
  }
  function leave() {
    if (current && !current.present()) current.destroy()
    if (gesture && !gesture.present()) gesture.cancel()
  }
  // A backgrounded tab may deliver CSS or SVG completion on its next visible frame.
  let cueVersion = 0
  function cueAtEnd(element, cue, event = 'endEvent') {
    const version = ++cueVersion
    element?.addEventListener(event, () => {
      if (version === cueVersion && dialog.open && element.isConnected && !reducedMotion.matches) playCue(cue)
    }, { once: true })
  }
  window.addEventListener('blur', () => gesture?.cancel())
  const dialog = document.getElementById('popup')
  dialog.addEventListener('close', leave)
  new MutationObserver(leave).observe(dialog, { childList: true })
  document.addEventListener('visibilitychange', () => {
    cueVersion++
    if (document.hidden) {
      gesture?.cancel()
      current?.skip()
    }
  })
  return { slide, reporter, bind, impact, adjust, busy: () => !!gesture, guide, open, backToResult, landscape, header, dial, ruler, measure, metres, side, gap, clamp, cueAtEnd }
})()
