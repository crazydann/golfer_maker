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

  // Native range semantics with a calibrated scale and larger end targets.
  function ruler(id, label, lo, hi, step, minus, plus) {
    return `<div class="field-dial">
      <button ${minus} aria-label="${label} 줄이기">${icon('minus', 18)}</button>
      <div class="field-scale">
        <i></i>
        <input id="${id}" type="range" min="${lo}" max="${hi}" step="${step}" aria-label="${label}">
      </div>
      <button ${plus} aria-label="${label} 늘리기">${icon('plus', 18)}</button>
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
    let frame,
      stopSound,
      draw,
      finish,
      alive = true
    const present = () => alive && root.isConnected && popup.open
    function resize() {
      if (!present() || !canvas.clientWidth) return
      const w = canvas.clientWidth,
        h = canvas.clientHeight
      const ratio = Math.min(2.5, Math.max(1.6, devicePixelRatio), 1920 / h, 1250 / w)
      canvas.width = Math.round(w * ratio)
      canvas.height = Math.round(h * ratio)
      draw?.()
    }
    const resizeObserver = new ResizeObserver(resize)
    resizeObserver.observe(canvas)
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
      resizeObserver.disconnect()
      if (current?.root === root) current = null
    }
    const animate = (duration, renderFrame, done) => {
      stop()
      function end() {
        stop()
        if (present()) done()
      }
      if (reducedMotion.matches) return end()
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
    function drag(move, currentAim) {
      let startAim
      const point = (e) => {
        const rect = canvas.getBoundingClientRect()
        move(clamp((e.clientX - rect.x) / rect.width), clamp((e.clientY - rect.y) / rect.height))
      }
      canvas.onpointerdown = (e) => {
        if (!finish && e.isPrimary && e.button === 0) {
          canvas.setPointerCapture(e.pointerId)
          startAim = currentAim()
          point(e)
        }
      }
      canvas.onpointermove = (e) => {
        if (!finish && canvas.hasPointerCapture(e.pointerId)) point(e)
      }
      canvas.onpointerup = (e) => {
        if (!finish && canvas.hasPointerCapture(e.pointerId) && currentAim() !== startAim)
          shotSetupChanged()
      }
    }
    function load(name, ready) {
      const image = new Image()
      image.onload = () => {
        if (present()) ready(image)
      }
      image.onerror = () => {
        if (present()) {
          get('.field-error').hidden = false
          usage.record('practice_load_failed')
        }
      }
      image.src = 'assets/field/' + name + '.webp'
    }
    function resume() {
      current?.destroy()
      alive = true
      current = view
      resizeObserver.observe(canvas)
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
      drag,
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
  }
  // A backgrounded tab may deliver CSS or SVG completion on its next visible frame.
  let cueVersion = 0
  function cueAtEnd(element, cue, event = 'endEvent') {
    const version = ++cueVersion
    element?.addEventListener(event, () => {
      if (version === cueVersion && dialog.open && element.isConnected && !reducedMotion.matches) playCue(cue)
    }, { once: true })
  }
  const dialog = document.getElementById('popup')
  dialog.addEventListener('close', leave)
  new MutationObserver(leave).observe(dialog, { childList: true })
  document.addEventListener('visibilitychange', () => {
    cueVersion++
    if (document.hidden) current?.skip()
  })
  return { open, backToResult, landscape, header, dial, ruler, measure, metres, side, gap, clamp, cueAtEnd }
})()
