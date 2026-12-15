'use strict'

// One item per opportunity, even when several menus lead to it.
// Reading availability never claims a reward or advances a golfer's schedule.
const DailyActions = (() => {
  const game = typeof module === 'undefined' ? Golf : require('../engine.js')
  const club = typeof module === 'undefined' ? Club : require('./club.js')
  const shots = typeof module === 'undefined' ? ReturnShot : require('./return-shot.js')
  const event = typeof module === 'undefined' ? Invite : require('./invite.js')
  const training = typeof module === 'undefined' ? Training : require('./training.js')
  const L = game.life

  function read(s, now) {
    if (s.phase !== 'plan') return { items: [], routes: {} }
    const day = L.koreaDay(now)
    const d = L.today(s)
    const k = L.cursor(s)
    const plan = L.calendar(s)[d]
    const id = L.cell(s, d, plan, k)
    const p = game.preview(s, d, k)
    const at = s.checkin?.readyAt || 0
    const ready = now >= at
    const step = ready && !!p.stats
    const repair = !p.stats && (ready || L.planDay(s, d, now) === day)
    const invite = event.available(s, day)
    const near = !(s.near?.day >= day)
    const answer = !(s.lesson?.day >= day)
    const coach = s.lesson?.day === day && shots.canCoach(s)
    const lesson = answer || coach
    const signature = !(s.signature?.savedOn >= day)
    const putt = !s.practice?.[s.week]
    const session = training.read(s, now)
    const items = [
      session.job?.ready && 'training',
      step && 'toSlot',
      repair && 'repairSlot',
      near && 'near',
      invite && 'invite',
      !session.job && session.available && 'training',
      answer && 'lesson',
      coach && 'coach',
      signature && 'signature',
      putt && 'putt',
    ].filter(Boolean)
    const completed = club.tasks(s)
    const markers =
      !s.introPaid && [near, step || repair, answer].some((open, i) => open && !completed[i])
    const journey = near && s.journey?.focus === 'record'
    const routes = {
      home: items.length > 0,
      todayTasks: items.length > 0,
      schedule: step || repair || lesson || putt || session.available,
      growth: session.available,
      training: session.available,
      trainStart: !session.job && session.available,
      trainClaim: !!session.job?.ready,
      dayTab: step || repair || lesson,
      weekTab: putt || (repair && plan.training === k),
      step,
      toSlot: step,
      near,
      invite,
      invitePlay: invite,
      answer,
      coach,
      lesson,
      signature,
      shotBook: signature,
      putt,
      practice: putt,
      markers,
      journey,
      records: signature || markers || journey || invite || session.available,
    }
    return { day, d, k, id, at, p, ready, repair, session, items, routes }
  }

  // Try the candidate in the same simulation used when confirming a slot.
  function fixes(s, pending, data) {
    const { d, k } = pending
    if (!pending.repair || d !== Number(data.day)) return false
    const copy = { ...s, plan: [...s.plan] }
    if (data.do === 'set') copy.plan[d] = Number(data.n)
    else {
      const slots = L.calendar(s)[d].slots
      slots[k] = data.field
      if (k !== Number(data.n) || !L.set(copy, d, { slots })) return false
    }
    return !!game.preview(copy, d, k).stats
  }

  function active(s, pending, data) {
    if (!pending.items.length) return false
    if (data.taskDay && Number(data.taskDay) !== pending.day) return false
    const key = data.task || data.do
    const { d, k, repair, routes } = pending
    switch (key) {
      case 'lifeSlot':
      case 'repairSlot':
        return repair && d === Number(data.day) && k === Number(data.n)
      case 'selectDay':
        return repair && d === Number(data.n)
      case 'edit':
        return repair && d === Number(data.n) && L.calendar(s)[d].training === k
      case 'set':
      case 'pickLife':
        return fixes(s, pending, data)
      case 'storyPage':
      case 'storyPlay':
        return data.field === 'record' && routes.near
      default:
        return routes[key] === true
    }
  }

  function mark(button, on) {
    const dot = button.querySelector('i.bang')
    if (!on || button.disabled) {
      dot?.remove()
      if (button.getAttribute('aria-describedby') === 'task-hint')
        button.removeAttribute('aria-describedby')
      return
    }
    if (dot) return
    const target =
      button.querySelector('nav button > span, .club-row b, .shot-link b, .club-mission b, .invite-link b, .training-link b') ||
      button
    target.insertAdjacentHTML('beforeend', '<i class="bang" aria-hidden="true"></i>')
    button.setAttribute('aria-describedby', 'task-hint')
  }

  function paint(root, pending = read(state, Date.now())) {
    for (const b of root.querySelectorAll('button[data-do], button[data-task]'))
      mark(b, active(state, pending, b.dataset))
  }
  return { read, active, mark, paint }
})()
if (typeof module !== 'undefined') module.exports = DailyActions
