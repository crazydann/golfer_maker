// A 24-unit grid keeps the controls, stat symbols and course markers aligned.
const icon = (() => {
  const line = (d) => `<path d="${d}"/>`
  const tint = (d) => `<path d="${d}" fill="currentColor" fill-opacity=".13"/>`
  const solid = (d) => `<path d="${d}" fill="currentColor" stroke="none"/>`
  const circle = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r}"/>`
  const dot = (x, y, r = 1.35) =>
    `<circle cx="${x}" cy="${y}" r="${r}" fill="currentColor" stroke="none"/>`

  const icons = {
    // Navigation and club services
    pair:
      circle(8, 7, 3.3) +
      circle(17.5, 8, 2.6) +
      line('M2 20v-2.1a6 6 0 0 1 12 0V20M16 13a5.5 5.5 0 0 1 6 5.5V20'),
    menu: line('M2 8h20 M2 16h20'),
    home: line('M2 11.5 12 3l10 8.5M4.5 10.3V21h5v-7h5v7H19.5V10.3'),
    shop: line('M4.8 8h14.4l1.6 13h-17.6L4.8 8ZM8.6 10V6a3.4 3.4 0 0 1 6.8 0v4'),
    records: line('M4 3h16v18H4zM8 3v18 M11.5 8H17M11.5 11H15'),
    book: line(
      'M12 6.8C8.7 4 5.4 4.1 1.8 4.6v14.2c3.7-.7 6.6-.6 10.2 1.6 3.6-2.2 6.5-2.3 10.2-1.6V4.6c-3.6-.5-6.9-.6-10.2 2.2Zm0 0v13.5',
    ),
    moon: line('M21 14a9.5 9.5 0 1 1-11-11A8 8 0 0 0 21 14Z'),
    pinFlag: line(
      'M11 18V2.5l9 3.1-9 3.4M15.5 15.7c2.5.53 4.5 1.5 4.5 2.7 0 1.9-3.9 3.1-9 3.1S2 20.3 2 18.4c0-1.2 1.9-2.22 4.5-2.7',
    ),
    coin: circle(12, 12, 9.5) + line('M15.5 8a5.2 5.2 0 1 0 .7 7.4V12H13'),
    settings:
      line(
        'M9.9 2h4.2l.9 2.8 2.1 1.3 2.9-.6 2 3.5-2 2.1v2l2 2.1-2 3.5-2.9-.6-2.1 1.2-.9 2.7H9.9L9 19.3l-2.1-1.2-2.9.6-2-3.5 2-2.1v-2L2 9l2-3.5 2.9.6L9 4.8Z',
      ) + circle(12, 12, 3.25),
    sound: line('M2.5 9h4l5-4.5v15l-5-4.5h-4Z M15 8.5a5.3 5.3 0 0 1 0 7 M18.3 5a10 10 0 0 1 0 14'),
    muted: line('M2.5 9h4l5-4.5v15l-5-4.5h-4Z M16 9l6 6m0-6-6 6'),
    online: circle(12,12,9.4) + line('M3 12h18 M12 2.6q-8 9.4 0 18.8 8-9.4 0-18.8Z'),
    relay: line('M3 10a9 9 0 0 1 16-4l1 2m0-5v5h-5 M21 14a9 9 0 0 1-16 4l-1-2m0 5v-5h5') + circle(12,12,2),
    clock: circle(12, 12, 9.3) + line('M12 6.5V12l4 2.5'),
    calendar: line(
      'M5.5 5h13q2 0 2 2v12q0 2-2 2h-13q-2 0-2-2V7q0-2 2-2Z M8 2v5m8-5v5 M4 10h16 M8 14h2m4 0h2m-8 3.5h2',
    ),
    sun:
      circle(12, 12, 4.75) +
      line(
        'M12 1.5v2.3m0 16.4v2.3M1.5 12h2.3m16.4 0h2.3M4.6 4.6l1.6 1.6m11.6 11.6 1.6 1.6m0-14.8-1.6 1.6M6.2 17.8l-1.6 1.6',
      ),
    sunrise: line(
      'M2 16h20M6 20h12M6.6 16a5.4 5.4 0 0 1 10.8 0 M3.7 9.4l1.8 1.4m13 0 1.8-1.4 M12 7V2m-3 3 3-3 3 3',
    ),
    wind: line(
      'M3 8.5h9a3 3 0 1 0-3-3 M1.8 12.5H19a3 3 0 1 0-3-3 M4.5 16.5h7a2.5 2.5 0 1 1-2.5 2.5',
    ),
    map: line('M2.5 6.5 9 3l6 3.5L21.5 3v14.5L15 21l-6-3.5L2.5 21Z M9 3v14.5 M15 6.5V21'),
    pin:
      line('M19.5 10c0 5-7.5 12-7.5 12S4.5 15 4.5 10a7.5 7.5 0 1 1 15 0Z') + circle(12, 9.8, 2.6),

    // Player attributes and practice
    heart: tint(
      'M12 21C8 17.6 2 13.5 2 8.9A5.5 5.5 0 0 1 12 5.6a5.5 5.5 0 0 1 10 3.3c0 4.6-6 8.7-10 12.1Z',
    ),
    power: tint('M14 2 4 13.4h7.1L10 22l10-11.4h-7.1Z'),
    aim: circle(12, 12, 7.8) + dot(12, 12, 2.2) + line('M12 1.5v5m0 11v5M1.5 12h5m11 0h5'),
    target: circle(12, 12, 9.6) + circle(12, 12, 5.5) + dot(12, 12, 1.9),
    putt:
      tint('M9 11V2l10.5 4.5Z') +
      line('M9 10v7 M5.5 14.6C-1 16.7 2.7 21 11.9 21q5.2 0 7.5-1.2') +
      dot(18, 15.6, 2.1),
    fitness: line(
      'M7 5 5 3l-2 2 2 2m12 12 2 2 2-2-2-2 M8.5 2.5l3 3-6 6-3-3Z M18.5 12.5l3 3-6 6-3-3Z M7.5 9.5l7 7m-5-9 7 7',
    ),
    activity: line('M1.8 12h5L10 3l4.1 18 3.2-9h4.9'),
    driver:
      line('M5 2.5 11 15M3 16h2m-3 4h4') +
      tint('M10.5 14.8q10.8-4.4 11 1.4Q21 21 15 21h-3q-2.2 0-2.2-2.2t.7-4Z') +
      line('M12.8 17v1.2'),
    iron:
      line('M2.5 2.5 11 17') +
      tint('M11 17 20 12q1.5-.6 1.5 1v6q0 2-2 2H12q-3 0-1-4Z') +
      line('M14 18l4.4-2'),
    rest: line(
      'M3 9h13v4.5q0 5.5-5.5 5.5h-2Q3 19 3 13.5ZM16 9h2.7a3.1 3.1 0 1 1 0 6.2H16 M2 22h17 M6 6q1-.9 0-1.9t0-2.2 M11 6q1-.9 0-1.9t0-2.2',
    ),
    ball:
      circle(12, 9, 6.8) +
      line('M7.5 16.5q4.5 1 4.5 5 0-4 4.5-5') +
      dot(9.1, 9.7, 1) +
      dot(12, 12, 1),
    bag: line('M5 8h12l-1.5 14h-9Z M7.5 8 5 3.5H2M12 8V2h4M16 8l3-4h3 M17 11q7 2 2 9 M6 13h6v5H7'),
    golf:
      dot(11.7, 4.2, 2.6) +
      line('M2.5 21.5 5.2 13 9 8l4.6 5.6 M5.2 13l5.1 2.9-.8 5.6 M13.6 13.6l4.3 7h-3') +
      dot(21.7, 20.4, 1.3),
    flag: line('M6 21V2 M3 21h6') + tint('M6 3q4-2 7 .1t7 0v9q-3.8 2-7-.1t-7 0Z'),
    trophy:
      tint('M6 3h12v5c0 3.9-2.6 7-6 7s-6-3.1-6-7Z') +
      line('M6 5H2q0 7 5.5 7 M18 5h4q0 7-5.5 7 M12 15v4 M7 21h10m-8 0 2-2h2l2 2'),
    medal:
      line('M6.7 11.6 2.5 2H8l3 6.7 M13 8.7l3-6.7h5.5l-4.2 9.6') +
      circle(12, 15.3, 6.3) +
      line('M11 14l1.5-1v4.5'),

    // Traits
    bold:
      tint(
        'M12 2q5.4 3.3 5.4 8.1l2.4-2q2.7 8-2.6 12a8.7 8.7 0 0 1-12.8-3.4Q2.1 12 7.1 7l.5 4.5C11.4 9.2 12 5.5 12 2Z',
      ) + line('M9.6 21.4q-2-4.4 3.6-8.2-.2 2.1 1.4 4.2 1 1.8-.2 4'),
    calm: line(
      'M12 19Q5 11 12 3q7 8 0 16Z M12 19Q2 18 2 8.5q4 0 7 4 M12 19q10-1 10-10.5-4 0-7 4 M4 20q5 2.8 8-1 3 3.8 8 1',
    ),
    sunny: circle(12, 12, 9.5) + dot(8.5, 10) + dot(15.5, 10) + line('M8 14q4 5.5 8 0'),
    lean: line(
      'M2 22 16.5 7.5 M6 18l.5-6.5q0-1.5 1.4-3L13 3.4a5.4 5.4 0 0 1 7.6 7.6l-2 2h-4l2 2-2 2q-1 1-3.5 1Z',
    ),
    balanced: line(
      'M12 3v18M7 21h10M3.5 6h17 M5.5 6 2 14a4.4 4.4 0 0 0 7 0Zm-3 8h6 M18.5 6 15 14a4.4 4.4 0 0 0 7 0Zm-3 8h6',
    ),
    strong: line(
      'M10.8 14.5a6 6 0 0 1 10.8-.1q1.4 4.8-3.6 5.6h-7c-3.5 0-8-.8-8-4Q3 9 7 4l4-1 2.5 3.5-3 2L9 7.3l-1 6.2m0 2.1q2-3.5 6-1',
    ),

    // Controls and indicators
    star: tint('m12 2 3.1 6.4 7 1-5.1 5 .9 6.9-5.9-3.2-6 3.2 1.1-6.9-5.2-5 7-1Z'),
    wand: line(
      'M2.5 18.5 15 6l3 3L5.5 21.5Z M11.8 9.2l3 3 M6 2v5M3.5 4.5h5 M19 13v5m-2.5-2.5h5 M20 2v2m-1-1h2',
    ),
    sparkle: tint('M10 4q.5 8.5 8 9-7.5.5-8 9-.5-8.5-8-9 7.5-.5 8-9Z') + line('M19 2v6m-3-3h6'),
    trend: line('m2.5 17 6.8-6.8 4.3 4.3 7.9-8 M14.5 6.5h7v7'),
    reset: line('M3 4v6h6 M3.5 10A8.8 8.8 0 1 1 5 17'),
    play: solid('M6 4.6q0-2.6 2.2-1.3l12 7.4q2.2 1.3 0 2.6l-12 7.4Q6 22 6 19.4Z'),
    dice:
      line('M6 3h12q3 0 3 3v12q0 3-3 3H6q-3 0-3-3V6q0-3 3-3Z') +
      dot(7.5, 7.5) +
      dot(16.5, 7.5) +
      dot(12, 12) +
      dot(7.5, 16.5) +
      dot(16.5, 16.5),
    pencil: line('M3 21l1.4-5.8L16.8 2.8q1-1 2 0l2.4 2.4q1 1 0 2L8.8 19.6Z M14.5 5l4.5 4.5'),
    male: circle(9, 15, 6.5) + line('M13.6 10.4 21 3h-7m7 0v7'),
    female: circle(12, 8.5, 6.5) + line('M12 15v7m-3.8-3.5h7.6'),
    text: line(
      'M1.5 19 7 5l5.5 14 M4 14h6 M15.5 11.3Q17 10 19 10q3 0 3 3v6m0-5q-7-.8-7 2.6c0 3.6 5.6 3 7 .4',
    ),
    info: circle(12, 12, 9.5) + dot(12, 7.7) + line('M11 11.5h1v5h1'),
    chevron: line('m9 5 7 7-7 7'),
    down: line('m5 9 7 7 7-7'),
    up: line('m5 15 7-7 7 7'),
    left: line('m15 5-7 7 7 7'),
    arrow: line('M3 12h18m-7-7 7 7-7 7'),
    check: line('m4 12 5 5L20 6'),
    plus: line('M4 12h16M12 4v16'),
    minus: line('M4 12h16'),
    close: line('m5 5 14 14M19 5 5 19'),
  }
  return (name, size = 24) =>
    `<svg class="glyph" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg">${icons[name] || ''}</svg>`
})()
