import test from 'node:test'
import assert from 'node:assert/strict'
import { scanControls } from './control-scan.mjs'

test('copy, styling, attribute order and repeated controls retain stable keys and multiplicity', () => {
  const before = '<button class="big" data-do="trainStart">시작</button>'
  const after = '<button data-do="trainStart" disabled class="small">훈련</button>'
  assert.deepEqual(scanControls(before + after), ['do:trainStart', 'do:trainStart'])
  assert.deepEqual(scanControls('<button id="changing" data-analytics-id="start" data-do="act">'), ['analytics:start'])
})

test('Baro data controls, routes, forms and interactive roles have identifiers', () => {
  const html = '<button data-continue-workout="123" data-from="home"> <a href="#stats" data-r="stats">' +
    '<FORM id="membership"> <input type="hidden" id="token"> <select id=level> ' +
    '<div role="tab" id="weekly"> <div role="status"> <button> <summary> <div onclick="save()">'
  assert.deepEqual(scanControls(html), [
    'data:continue-workout', 'id:level', 'id:membership', 'id:weekly', 'route:stats',
    'unkeyed:button', 'unkeyed:div', 'unkeyed:summary',
  ])
})

test('template values and selectors do not become identifiers', () => {
  const source = 'querySelector("[data-do=ignored]"); <button class="${n > 0 ? active : off}" data-do="${key}">' +
    '<button ${rad(x)} data-${attr}="${amount}"><button id="preview${i}" data-ex="${h.id}">'
  assert.deepEqual(scanControls(source), ['data:ex', 'dynamic:data', 'dynamic:do'])
})

test('new handlers, dynamic button creation and direct gestures are reviewed', () => {
  const source = "const b = document.createElement('button'); b.onclick = go; b.onpointerup = finish; " +
    "b.oninput = b.onclick = null; b.onclick === go; addEventListener('click', onTap); " +
    "document.addEventListener('input', update); addEventListener('load', init)"
  assert.deepEqual(scanControls(source), ['create:button', 'handler:click', 'handler:pointerup', 'listener:click', 'listener:input'])
})

test('never include labels, form values, invite URLs or arbitrary data values', () => {
  const source = '<button data-scan="private" aria-label="hidden data-do=private">private</button>' +
    '<input value="private" type="email"><a href="#friends=private"><a href="https://example.org/secret">'
  assert.deepEqual(scanControls(source), ['data:scan', 'unkeyed:a', 'unkeyed:a', 'unkeyed:input'])
})

test('comparisons and nested templates in attributes preserve controls', () => {
  const source = '<button data-do="edit" ${d < start ? locked : ""}>' +
    '<button id="slow" aria-pressed="${rate < 1}"><button data-log-date="${day}"${i === 0 ? ` style="left: ${left}"` : ""}>'
  assert.deepEqual(scanControls(source), ['data:log-date', 'do:edit', 'id:slow'])
})
