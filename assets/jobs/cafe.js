// A three-ticket shift at the turn. Each order remains visible while the tray is filled.
function cafe(root, api) {
  const labels = ['아이스 커피', '김밥', '수박', '라임 소다', '삶은 달걀', '핫도그']
  const pick = (list) => list[Math.floor(Math.random() * list.length)]
  const shuffled = (items) => {
    const a = [...items]
    for (let i = a.length - 1; i > 0; --i) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[a[i], a[j]] = [a[j], a[i]]
    }
    return a
  }
  const drink = pick([0, 3])
  const order = [
    api.round > 1 ? [drink, pick([1, 2, 4, 5])] : [0, 1],
    shuffled([3 - drink, pick([1, 5]), pick([2, 4])]),
    shuffled([drink, drink, pick([1, 2, 4, 5])]),
  ]
  let step = 0,
    tray = [order[0][0]],
    perfect = 0,
    retried = false,
    pending = false,
    timer,
    stopped = false
  const repeat = (n, fn) => Array.from({ length: n }, (_, i) => fn(i)).join('')
  function gradient(id, colors, radial = false) {
    const tag = radial ? 'radialGradient' : 'linearGradient'
    return `<${tag} id="cf-${id}" ${radial ? 'cx=".37" cy=".28" r=".72"' : 'x2=".9" y2=".45"'}>${colors
      .split(' ')
      .map((color, i, all) => `<stop offset="${i / (all.length - 1)}" stop-color="#${color}"/>`)
      .join('')}</${tag}>`
  }
  const plate = `
    <ellipse cx="62" cy="90" rx="48" ry="11" fill="url(#cf-shadow)"/>
    <ellipse cx="60" cy="70" rx="54" ry="27" fill="#aa9b85"/>
    <ellipse cx="60" cy="67" rx="55" ry="28" fill="url(#cf-porcelain)" stroke="#fffaeb"/>
    <ellipse cx="60" cy="66" rx="51.5" ry="25" fill="none" stroke="#aa863f" stroke-opacity=".6" stroke-width=".9"/>
    <ellipse cx="60" cy="66" rx="44" ry="21" fill="url(#cf-glaze)"/>
    <path d="M12 77Q28 96 74 93" stroke="#fff" fill="none" stroke-width="1.5" opacity=".75"/>`
  const cups = (soda) => `
    <ellipse cx="64" cy="97" rx="31" ry="7" fill="url(#cf-shadow)"/>
    <path d="M31 25L38 90C39 101 82 101 83 90L89 25" fill="#d3e6dc" stroke="white" stroke-width="1.4"/>
    <path d="M33 29L40 89C40 97 80 97 81 89L87 29" fill="url(#cf-${soda ? 'lime' : 'coffee'})"/>
    <ellipse cx="60" cy="30" rx="27" ry="7" fill="#${soda ? 'dafa9c' : 'b86c28'}"/>
    ${
      soda
        ? `<use href="#cf-wheel" transform="translate(56 66) rotate(21) scale(1 .81)"/>`
        : `<path d="M36 52Q44 36 55 43T84 42L80 80Q63 89 38 77Z" fill="#1d0d09" opacity=".45"/>`
    }
    ${repeat(soda ? 25 : 8, (i) => `<circle cx="${42 + ((i * 13) % 35)}" cy="${33 + ((i * 19) % 56)}" r="${0.45 + (i % 4) * 0.28}" fill="white" opacity=".58"/>`)}
    <g fill="#fff" opacity=".28" stroke="#fff" stroke-width=".8">${repeat(6, (i) => `<rect x="-7" y="-6" width="15" height="12" rx="3" transform="translate(${43 + 16 * (i % 3)} ${i < 3 ? 46 : 29}) rotate(${i * 31})"/>`)}</g>
    <path d="M31 25L38 90C39 101 82 101 83 90L89 25Z" fill="url(#cf-glass)" opacity=".35"/>
    <ellipse cx="60" cy="25" rx="29.5" ry="9.3" fill="#e0f7ed" fill-opacity=".3" stroke="#fffffc" stroke-width="1.3"/>
    <ellipse cx="60" cy="24" rx="26" ry="7.2" fill="#${soda ? 'c1e58a' : '814017'}"/>
    ${repeat(5, (i) => `<rect x="-6" y="-3" width="13" height="7" rx="2" fill="#e8f5fc" opacity=".68" stroke="white" transform="translate(${42 + i * 9} ${i % 2 ? 21 : 26}) rotate(${i * 24 - 36})"/>`)}
    <path d="M66 27L76 5" stroke="#0d3529" stroke-width="4.3" stroke-linecap="round"/>
    <path d="M65 27L75 5" stroke="#91b886" stroke-width="1.1"/>
    <path d="M36 34L41 86 M40 40L42 61 M84 35L80 67" stroke="white" stroke-width="1.45" stroke-linecap="round" stroke-opacity=".85"/>
    <path d="M45 91Q59 96 73 92" fill="none" stroke="#fffcde" opacity=".68"/>
    ${soda ? '<use href="#cf-wheel" transform="translate(39 23) rotate(-18) scale(.89)"/>' : ''}
    ${repeat(15, (i) => `<circle cx="${44 + ((i * 13) % 33)}" cy="${37 + ((i * 17) % 51)}" r="${0.65 + (i % 3) * 0.35}" fill="white" opacity=".43"/>`)}`
  const art = [
    cups(false),
    plate +
      `<path d="M19 70Q10 51 35 51Q37 30 66 49Q81 38 104 55Q76 87 19 70" fill="#4d7430"/>
    ${[
      [34, 52],
      [58, 47],
      [83, 51],
      [47, 65],
      [74, 64],
    ]
      .map(
        ([x, y], i) =>
          `<use href="#cf-roll" transform="translate(${x} ${y}) rotate(${i % 2 ? -10 : 10})"/>`,
      )
      .join('')}`,
    plate +
      `<use href="#cf-melon" transform="translate(45 54) rotate(-18) scale(.84)"/>
    <use href="#cf-melon" transform="translate(78 52) rotate(19) scale(.91)"/>
    <use href="#cf-melon" transform="translate(57 68) rotate(8) scale(.9)"/>`,
    cups(true),
    plate +
      `<path d="M19 68Q16 47 36 51Q51 19 69 47Q87 29 103 58Q88 97 19 68Z" fill="#729535"/>
    <use href="#cf-egg" transform="translate(42 53) rotate(-24)"/>
    <use href="#cf-egg" transform="translate(76 53) rotate(21)"/>
    <use href="#cf-egg" transform="translate(56 70) rotate(-12)"/>`,
    plate +
      `<g transform="rotate(-14 60 56)">
    <ellipse cx="61" cy="68" rx="42" ry="13" fill="#947150"/>
    <rect x="20" y="34" width="81" height="37" rx="17" fill="url(#cf-bread)"/>
    <path d="M19 50Q22 41 30 46T42 44Q45 36 53 44L76 46Q84 38 87 44Q99 39 103 52L82 65L27 65Z" fill="#7f9e25"/>
    <rect x="15" y="45" width="91" height="19" rx="9.5" fill="url(#cf-frank)"/>
    <path d="M22 50H85" stroke="#fda073" stroke-width="2.2" stroke-linecap="round"/>
    <rect x="20" y="55" width="82" height="22" rx="11" fill="url(#cf-bread)"/>
    <path d="M29 48L37 60L43 48L49 60L55 48L62 60L68 48L75 60L81 48L89 60" stroke="#ffdb44" stroke-width="3.1" stroke-linejoin="round" fill="none"/>
    ${repeat(10, (i) => `<ellipse cx="${32 + i * 6.5}" cy="${62 + (i % 3) * 2.5}" rx="1.6" ry=".8" fill="#fff4bd"/>`)}</g>`,
  ]
  const defs = `<svg aria-hidden="true" style="position:absolute;width:0;height:0;pointer-events:none"><defs>
    ${gradient('porcelain', 'fffffa fffef1 d4c8b2 fcf5de', true)}
    ${gradient('glaze', 'fffcea f0e6cf bba684', true)}
    ${gradient('coffee', '693210 381b0d 2a140c 683510 331405')}
    ${gradient('lime', '8aba45 eef9ad d8f7a5 8bc437')}
    ${gradient('glass', '739599 ffffff 384547 c6ecd9 ffffff 294042')}
    ${gradient('yolk', 'fff479 ffc32a e48b04', true)}
    ${gradient('bread', 'ffe9a8 f0a739 ad5c1e', true)}
    ${gradient('frank', 'f57438 b93716 772914', true)}
    ${gradient('rind', '759841 167447 82ae21 144d20')}
    ${gradient('sea', '161b14 3b4431 1d2318 070f0b 121b17')}
    ${gradient('flesh', 'ff8780 f5343c cb1129', true)}
    <radialGradient id="cf-shadow"><stop stop-color="#160805" stop-opacity=".65"/><stop offset="1" stop-color="#1a0d07" stop-opacity="0"/></radialGradient>
    <g id="cf-wheel"><circle r="17" fill="#9aba25" stroke="#5b8e22" stroke-width="2"/>
    <circle r="14.5" fill="#e3eb71" stroke="#ffffbf" stroke-width="2"/>
    ${repeat(8, (i) => `<path d="M0 0V-14" stroke="#fffdd7" stroke-width="1.6" transform="rotate(${i * 45})"/>`)}
    <circle r="3.4" fill="#f9fac5"/></g>
    <g id="cf-egg"><ellipse rx="22" ry="15" cy="3" fill="#ceb793"/><ellipse rx="22" ry="15" fill="url(#cf-porcelain)"/><ellipse rx="11" ry="9" cx="-2" fill="url(#cf-yolk)"/>
    <path d="M-6-4l1 1M6 4l1-1M3-6l-1 1" stroke="#75542a" stroke-width="1.25"/></g>
    <g id="cf-roll"><path d="M-14 1V11A14 10 0 0 0 14 11V1Z" fill="url(#cf-sea)"/>
    <ellipse rx="14.5" ry="11.8" fill="#172316"/>
    <ellipse rx="12.5" ry="9.5" fill="#fdf8de"/>
    <path d="M-8-1L-4-7L2-5L-1 1Z" fill="#dc6413"/>
    <path d="M2-7L8-4L6 1L0-1Z" fill="#ffbe18"/>
    <path d="M-9-2L0 0L-1 6L-7 5Z" fill="#397229"/>
    <path d="M0 0L8 0L6 5L1 7Z" fill="#e97558"/>
    <rect x="-3" y="-2" width="6" height="5" rx="1" fill="#895026"/>
    ${repeat(14, (i) => `<ellipse cy="-10.4" rx="1.45" ry=".64" fill="#dfc8a5" transform="scale(1 .78) rotate(${(i * 360) / 14})"/>`)}
    <path d="M-10 10l1 5M-7 11v3M-5 14v4 M7 10v4" fill="none" stroke="#657352" stroke-width=".65"/></g>
    <g id="cf-melon"><path d="M0 -34L31 6Q5 35 -29 9L-25 2Z" fill="url(#cf-rind)"/>
    <path d="M0 -34L31 1Q5 29 -29 4Z" fill="#eff798"/>
    <path d="M0 -34L27 -2Q3 23 -25 1Z" fill="url(#cf-flesh)"/>
    ${repeat(8, (i) => `<ellipse rx="1.15" ry="2.1" cx="${-17 + i * 5}" cy="${i % 2 ? -2 : -9}" fill="#4d1f0e"/>`)}
    <path d="M-21-2L0-33" stroke="#ff9485" stroke-width="1.7"/></g>
    ${art.map((item, i) => `<g id="cf-dish${i}">${item}</g>`).join('')}
  </defs></svg>`
  const dish = (id) => `<svg viewBox="0 0 120 108" aria-hidden="true"><use href="#cf-dish${id}"/></svg>`
  const wood = `<svg class="cf-wood" viewBox="0 0 370 145" preserveAspectRatio="none" aria-hidden="true">
    <defs>
      ${gradient('edge', '673216 9c663b 462716 7e4826 34190d')}
      ${gradient('oak', 'd99953 ae6b31 7a411d a5663f 754426')}
      ${gradient('walnut', 'e3ab63 b36a31 90532a 90542c 673319')}
      <pattern id="cf-grain" width="370" height="145" patternUnits="userSpaceOnUse">
      ${repeat(68, (i) => `<path d="M0 ${i * 2.2}q${40 + (i % 13)} ${(i % 11) - 6} 100 -.1t120 1T370 ${i * 2.2}" fill="none" stroke="${i % 4 ? '#4b2009' : '#f5e49f'}" opacity="${((i % 5) + 1) * 0.034}" stroke-width="${(i % 5) * 0.55 + 0.1}"/>`)}
      </pattern>
    </defs>
    <path d="M18 10H352Q361 10 361 23L370 121Q370 142 352 142H18Q0 142 0 121L9 23Q9 10 18 10Z" fill="url(#cf-edge)"/>
    <path d="M22 6H348Q359 6 360 17L369 113Q369 125 351 125H19Q1 125 1 113L10 17Q11 6 22 6Z" fill="url(#cf-oak)" stroke="#dea16d" stroke-width="1"/>
    <path d="M25 13H345Q352 13 353 23L360 107Q360 116 349 116H21Q10 116 10 107L17 23Q18 13 25 13Z" fill="url(#cf-walnut)" stroke="#562e14" stroke-width="3"/>
    <path d="M18 10H352Q361 10 361 23L370 121Q370 142 352 142H18Q0 142 0 121L9 23Q9 10 18 10Z" fill="url(#cf-grain)"/>
    <path d="M7 109Q8 122 20 122H347Q363 122 364 109" fill="none" stroke="#ffdf95" opacity=".51"/>
    <path d="M174 133H196" stroke="#e0bb73" stroke-width="3" stroke-linecap="round"/>
  </svg>`
  root.innerHTML = `${defs}
    <style>
      .cf-game{display:flex;flex-direction:column;flex:1;min-height:510px;background:#09231f;color:#fff8ea;container-type:size;letter-spacing:-.015em}
      .cf-game *{box-sizing:border-box}
      .cf-game button{touch-action:manipulation;-webkit-tap-highlight-color:transparent;cursor:pointer}
      .cf-game button:focus-visible{outline:3px solid #ffdf9e;outline-offset:2px}
      .cf-game button:disabled{cursor:default}
      .cf-scene{position:relative;display:flex;flex-direction:column;flex:1;min-height:0;isolation:isolate;overflow:hidden;background:#789763}
      .cf-scene::before,.cf-scene::after{content:"";position:absolute;inset:0;z-index:-2}
      .cf-scene::before{background:linear-gradient(180deg,#061b14a1,#ffdd9320 41%,#6243192b 74%),var(--course,linear-gradient(#64b4cf,#a6b583));background-position:center,center 22%;background-size:cover;filter:blur(1.2px);transform:scale(1.03)}
      .cf-scene::after{inset:56% 0 0;z-index:-1;background:linear-gradient(135deg,#fff2c573,#85512238 45%,#271e11a6),repeating-linear-gradient(177deg,#ffda9d15 0px 1px,transparent 2px 4px,#461e1226 5px 7px,transparent 8px 11px),linear-gradient(#9e6032,#60391d);border-top:4px solid #cf9860;box-shadow:inset 0 1px #e7bf90,0 -5px 0 #5a321d,0 -12px 14px #1d2b1744}
      .cf-ticket{align-self:center;position:relative;width:90%;margin-top:clamp(17px,3.8cqh,39px);padding:clamp(11px,2cqh,18px) 4% clamp(12px,2.35cqh,20px);border-radius:5px;background:linear-gradient(121deg,#fffbed,#f9f1d9);color:#163f33;box-shadow:0px 5px 12px #1d291944,0 1px 0 #a39680}
      .cf-ticket::before{content:"";background:linear-gradient(110deg,#8f6128,#ffe3a8 28%,#b7833e 65%,#ecc384);position:absolute;top:-8px;left:42%;width:16%;height:13px;border-radius:4px 4px 2px 2px;box-shadow:inset 0 2px #ffdf9aba,0 1px #8d581d,0 2px 2px #492e1e42}
      .cf-ticket::after{content:"";position:absolute;inset:auto 0 -3px;height:7px;background:radial-gradient(circle at 50% -34%,#faf1d9 5px,transparent 5.5px) 0 0 / 10px 7px}
      .cf-meta{display:flex;align-items:center;justify-content:space-between;padding-bottom:clamp(7px,1.5cqh,12px);border-bottom:1px dashed #8c805c80;font-size:clamp(14px,4.1cqw,16px);font-weight:650;line-height:1.2}
      .cf-meta svg{width:16px;height:18px;vertical-align:-4px;margin-right:5px}
      .cf-meta small{font-size:inherit;font-weight:550;font-variant-numeric:tabular-nums;color:#8d5d23}
      .cf-wants{display:flex;align-items:center;justify-content:space-around;margin-top:clamp(9px,1.85cqh,16px);gap:3px}
      .cf-wants>span{display:flex;align-items:center;gap:4px;white-space:nowrap;font-weight:720;font-size:clamp(15px,4.45cqw,19px);line-height:1.25;letter-spacing:-.04em}
      .cf-wants i{height:17px;width:17px;border-radius:99px;border:1.5px solid #c9ad70;display:grid;place-items:center}
      .cf-wants .cf-ok i{background:#1f7052;border-color:#1f7052}
      .cf-space{position:relative;flex:1;min-height:0;margin:0 4% 3%;display:flex;justify-content:center;align-items:flex-end;isolation:isolate}
      .cf-wood{width:100%;height:67%;position:absolute;bottom:0;left:0;filter:drop-shadow(0 8px 6px #301605af);z-index:-1}
      .cf-slots{width:90%;display:flex;align-items:flex-end;justify-content:space-evenly;position:absolute;top:4%;bottom:17%}
      .cf-slot{position:relative;width:33%;padding:0;flex:none;display:flex;align-items:flex-end;justify-content:center;background:none;border:none;margin:0;min-height:45px;color:#fffbeb;aspect-ratio:1/1;max-height:100%;border-radius:50%}
      .cf-slots.cf-pair .cf-slot{width:43%}
      .cf-slot>svg{width:100%;height:100%;overflow:visible;display:block}
      .cf-slot::after{content:"−";position:absolute;bottom:0;right:2%;width:25px;height:25px;display:grid;place-items:center;line-height:1;background:#152f26ef;border-radius:50%;border:1px solid #e3bf7b;color:#fff2cc;font-weight:540;font-size:20px;box-shadow:0 2px 4px #2e1d1277}
      .cf-slot.cf-vacant::after{content:none}
      .cf-slot.cf-vacant::before{content:"+";width:87%;height:52%;margin-bottom:10%;border-radius:50%;background:#7541153d;display:grid;place-items:center;font:400 27px/1 sans-serif;color:#fff2be;border:2px dashed #ffdf98db}
      .cf-panel{flex:none;padding:0 4.5% max(10px,env(safe-area-inset-bottom));background:linear-gradient(#11382e,#07241d);border-top:1px solid #c4ab6a76}
      .cf-message{display:grid;place-items:center;text-align:center;min-height:clamp(35px,6.8cqh,51px);font-size:clamp(14px,4.1cqw,16px);font-weight:540;line-height:1.3;color:#f8ebcf;word-break:keep-all}
      .cf-menu{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:clamp(6px,1.3cqh,10px)}
      .cf-game .cf-item{display:flex;flex-direction:column;justify-content:center;align-items:center;gap:0;min-height:0;height:clamp(67px,13.6cqh,112px);padding:2px 2px clamp(5px,1cqh,10px);border:1px solid #b9dbce42;background:radial-gradient(ellipse at 47% 42%,#38604d,#1c4137 78%);border-radius:15px;color:#fff9ed;font-size:clamp(14px,4.2cqw,17px);font-weight:600;line-height:1.1;position:relative;letter-spacing:-.025em;box-shadow:0 2px 0 #0b271e}
      .cf-game .cf-item>svg{width:100%;flex:1;min-height:0;margin-bottom:1px;filter:drop-shadow(0 2px 3px #06281e66)}
      .cf-game .cf-item.cf-placed{border-color:#d6bb7a;background:radial-gradient(ellipse at 45% 30%,#496e57,#1d4336)}
      .cf-game .cf-item:not(:disabled):active{transform:translateY(1px);background:#507e5e}
      .cf-item small{position:absolute;top:5px;right:5px;border-radius:20px;width:20px;height:20px;font-size:13px;display:grid;place-items:center;color:#123020;font-weight:740;background:#ffe2a9}
      .cf-panel .gold{margin-top:clamp(8px,2cqh,15px);width:100%;display:flex;justify-content:center;align-items:center;min-height:50px;font-size:17px;font-weight:700}
      .cf-panel .gold:disabled{opacity:.48}
      .cf-game.cf-motion .cf-arrive{animation:cf-land .29s ease-out}
      .cf-game.cf-motion .cf-sent{animation:cf-leave .56s .08s ease-in both}
      @keyframes cf-land{from{opacity:.6;transform:translateY(-19px) scale(1.08)}65%{transform:translateY(2px)}}
      @keyframes cf-leave{to{transform:translate(110%,-4%);opacity:.18}}
      @container (height < 570px){.cf-game .cf-panel{padding-bottom:9px}.cf-ticket{padding-block:12px;margin-top:17px}}
    </style>
    <section class="cf-game${api.reduced ? '' : ' cf-motion'}" aria-label="그늘집 주문">
      <div class="cf-scene">
        <div class="cf-ticket" data-cf-ticket aria-live="polite"></div>
        <div class="cf-space">${wood}<div class="cf-slots" role="group" aria-label="쟁반"></div></div>
      </div>
      <div class="cf-panel">
        <div class="cf-message" role="status"></div>
        <div class="cf-menu" role="group" aria-label="메뉴">${labels
          .map(
            (name, id) =>
              `<button type="button" class="cf-item" data-cf-add="${id}">${dish(id)}${name}</button>`,
          )
          .join('')}</div>
        <button type="button" class="gold" data-cf-submit>주문 내기</button>
      </div>
    </section>`
  const read = (s) => root.querySelector(s)
  const board = read('.cf-game')
  const submit = read('[data-cf-submit]')
  const slots = read('.cf-slots')
  const space = read('.cf-space')
  const ticket = read('.cf-ticket')
  const msg = read('.cf-message')
  const items = [...root.querySelectorAll('[data-cf-add]')]
  function paint(message = '', last = false) {
    const want = order[step]
    const list = [...tray]
    const requests = want.map((id) => {
      const pos = list.indexOf(id)
      const ok = pos !== -1
      if (ok) list.splice(pos, 1)
      return `<span class="${ok ? 'cf-ok' : ''}" data-cf-want="${id}"><i>${ok ? '<svg viewBox="0 0 16 16" width="14" height="14" aria-label="담음"><path d="M3 8l3 3 7-7" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>' : ''}</i>${labels[id]}</span>`
    })
    ticket.innerHTML = `<div class="cf-meta"><span><svg viewBox="0 0 16 18" aria-hidden="true"><path d="M3 17V1" stroke="currentColor" stroke-width="1.6"/><path d="M4 1L15 5L4 9Z" fill="#be663c"/><path d="M0 17H9" stroke="currentColor"/></svg>${[5, 9, 14][step]}번 홀 · 주문서</span><small>주문 ${step + 1} / 3</small></div><div class="cf-wants">${requests.join('')}</div>`
    slots.classList.toggle('cf-pair', want.length === 2)
    slots.innerHTML = want
      .map((_, i) =>
        tray[i] === undefined
          ? '<div class="cf-slot cf-vacant" aria-hidden="true"></div>'
          : `<button type="button" class="cf-slot${last && i === tray.length - 1 ? ' cf-arrive' : ''}" data-cf-remove="${i}" aria-label="${labels[tray[i]]} 빼기" ${pending ? 'disabled' : ''}>${dish(tray[i])}</button>`,
      )
      .join('')
    const full = tray.length === want.length
    items.forEach((b, id) => {
      b.disabled = full || pending
      const count = tray.filter((n) => id === n).length
      b.classList.toggle('cf-placed', !!count)
      b.querySelector('small')?.remove()
      if (count) b.insertAdjacentHTML('beforeend', `<small aria-hidden="true">${count}</small>`)
      b.setAttribute('aria-label', labels[id] + ' 담기' + (count ? `, ${count}개 담음` : ''))
    })
    msg.textContent =
      message ||
      (full
        ? list.length
          ? '주문과 달라요. 쟁반에서 눌러 빼세요.'
          : '준비 완료! 주문을 내 주세요.'
        : step === 2 && !tray.length
          ? '같은 메뉴는 두 번 눌러 담아요.'
          : '아래 메뉴로 담고, 쟁반을 눌러 빼세요.')
    submit.disabled = !full || pending
    submit.textContent = pending
      ? '서빙 완료'
      : full
        ? '주문 내기'
        : `주문 내기 · ${tray.length}/${want.length}`
  }
  function act(e) {
    const btn = e.target.closest('button')
    if (!btn || pending || stopped || btn.disabled) return
    const want = order[step]
    if (btn.hasAttribute('data-cf-add') && tray.length < want.length) {
      tray.push(Number(btn.dataset.cfAdd))
      api.record('cafe_add')
      api.sound('clink')
      paint('', true)
    } else if (btn.hasAttribute('data-cf-remove')) {
      tray.splice(Number(btn.dataset.cfRemove), 1)
      api.record('cafe_remove')
      api.sound('tick')
      paint()
    } else if (btn === submit && tray.length === want.length) {
      const missing = [...want]
      tray = tray.filter((id) => {
        const i = missing.indexOf(id)
        if (i < 0) return false
        missing.splice(i, 1)
        return true
      })
      if (missing.length) {
        retried = true
        api.record('cafe_retry')
        api.sound('oops')
        return paint('주문에 없는 메뉴는 뺐어요. 다시 담아 보세요.')
      }
      pending = true
      if (!retried) ++perfect
      api.record('cafe_serve')
      api.sound('good')
      paint(retried ? '정확히 준비했어요!' : '한 번에 성공!')
      space.classList.add('cf-sent')
      timer = setTimeout(
        () => {
          if (stopped) return
          if (++step === 3) {
            api.finish({
              score: 70 + perfect * 10,
              detail: `주문 3건 완료 · 첫 제출 성공 ${perfect}건`,
              title: perfect === 3 ? '완벽한 서빙!' : '서빙 완료!',
            })
            return
          }
          tray = []
          retried = false
          pending = false
          api.nextStep()
          space.classList.remove('cf-sent')
          paint()
        },
        api.reduced ? 350 : 695,
      )
    }
  }
  board.addEventListener('click', act)
  paint()
  return () => {
    stopped = true
    clearTimeout(timer)
    board.removeEventListener('click', act)
  }
}
