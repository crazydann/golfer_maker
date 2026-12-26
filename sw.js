// Only handle this game's files. Other projects on the same Pages origin are independent.
const root = self.registration.scope
const prefix = 'golfer-maker:' + root + ':'
const version = 80
const cacheName = prefix + version
const shell = [
  './',
  'style.css',
  'icons.js',
  'vendor/amplitude/totals.js',
  'vendor/amplitude/client.js',
  'vendor/amplitude/consent.js',
  'vendor/amplitude/consent.css',
  'vendor/amplitude/privacy.html',
  'vendor/amplitude/replay.js',
  'vendor/amplitude/engage.js',
  'vendor/amplitude/analytics.js',
  'vendor/amplitude/flags.js',
  'assets/control-views.js',
  'assets/portfolio.js',
  'engine.js',
  'app.js',
  'assets/jobs/gear.js',
  'assets/player-stats.js',
  'assets/arena-book.js',
  'assets/arena-view.js',
  'assets/arena.js',
  'assets/ghost.js',
  'assets/directory.js',
  'assets/guest-entry.js',
  'assets/guest-entry-api.js',
  'assets/lounge.js',
  'assets/arena-api.js',
  'assets/player-stats.css',
  'assets/rival.css',
  'assets/arena.css',
  'assets/ghost.css',
  'assets/directory.css',
  'assets/lounge.css',
  'assets/jobs/cafe.js',
  'assets/jobs/classic.png',
  'assets/jobs/clubs.png',
  'assets/jobs/driveJob.js',
  'assets/jobs/holeJob.js',
  'assets/jobs/host.js',
  'assets/jobs/index.html',
  'assets/jobs/main.js',
  'assets/jobs/ocean.png',
  'assets/jobs/picker.js',
  'assets/jobs/puttJob.js',
  'assets/jobs/rose.png',
  'assets/jobs/shifts.png',
  'assets/jobs/style.css',
  'assets/jobs/wedge.js',
  'assets/audio.js',
  'assets/sound/birdie.wav',
  'assets/sound/clubhouse.mp3',
  'assets/sound/confirm.wav',
  'assets/sound/cup.wav',
  'assets/sound/driver.wav',
  'assets/sound/fairway.mp3',
  'assets/sound/grass.wav',
  'assets/sound/green.mp3',
  'assets/sound/iron.wav',
  'assets/sound/match.mp3',
  'assets/sound/podium.mp3',
  'assets/sound/practice.mp3',
  'assets/sound/putt.wav',
  'assets/sound/reward.wav',
  'assets/sound/sand.wav',
  'assets/sound/start.wav',
  'assets/sound/water.wav',
  'assets/sound/wood.wav',
  'vendor/auto-update.js',
  'pwa.js',
  'manifest.webmanifest',
  'assets/fonts/archivo.woff2',
  'assets/fonts/dm-sans.woff2',
  'assets/green.js',
  'assets/field.js',
  'assets/field-player.js',
  'assets/putt-model.js',
  'assets/approach-model.js',
  'assets/approach-scene.js',
  'assets/approach.js',
  'assets/field.css',
  'assets/approach.css',
  'assets/field/lake.webp',
  'assets/field/green.webp',
  'assets/swing-mesh.js',
  'assets/swing-motion.js',
  'assets/swing-head.js',
  'assets/swing-shoes.js',
  'assets/swing-player.js',
  'assets/swing-cpu.js',
  'assets/swing-gpu.js',
  'assets/swing.js',
  'assets/life.js',
  'assets/range-lessons.js',
  'assets/checkin.js',
  'assets/daily-actions.js',
  'assets/invite.js',
  'assets/invite-view.js',
  'assets/invite.css',
  'assets/home.css',
  'assets/odds.css',
  'assets/friendly.js',
  'assets/friendly-link.js',
  'assets/friendly-book.js',
  'assets/relay.js',
  'assets/field-duel.js',
  'assets/tour-match.js',
  'assets/tour-book.js',
  'assets/tour-play.js',
  'assets/tour-review.js',
  'assets/tour-view.js',
  'assets/friendly-view.js',
  'assets/online-book.js',
  'assets/online-sync.js',
  'assets/online-view.js',
  'assets/cloud-season.js',
  'assets/member-view.js',
  'assets/social-view.js',
  'assets/invite-gate.js',
  'assets/induction.js',
  'assets/members-api.js',
  'assets/member.css',
  'assets/social.css',
  'assets/invite-gate.css',
  'assets/induction.css',
  'assets/firebase-config.js',
  'assets/firebase-transport.js',
  'assets/firebase-sdk.js',
  'assets/friendly.css',
  'assets/relay.css',
  'assets/field-duel.css',
  'assets/tour-play.css',
  'assets/tour-review.css',
  'assets/tour-view.css',
  'assets/clubhouse.css',
  'assets/odds-view.js',
  'assets/play-styles.js',
  'assets/training.js',
  'assets/training-view.js',
  'assets/training.css',
  'assets/markers/6.svg',
  'assets/club.js',
  'assets/clubhouse.js',
  'assets/signature.js',
  'assets/shot-book.js',
  'assets/shot-book.css',
  'assets/studio.js',
  'assets/return-shot.js',
  'assets/journey.js',
  'assets/golf-story.js',
  'assets/studio.css',
  'assets/return-shot.css',
  'assets/golf-story.css',
  'assets/escape-0.svg',
  'assets/escape-1.svg',
  'assets/escape-2.svg',
  'assets/club.css',
  ...Array.from({ length: 6 }, (_, i) => 'assets/markers/' + i + '.webp'),
  'assets/daily/range.webp',
  'assets/routine.js',
  'assets/routine.css',
  ...['morning', 'daytime', 'night', ...Array.from({ length: 12 }, (_, i) => i)].map(
    (name) => 'assets/daily/' + name + '.webp',
  ),
  ...Array.from({ length: 3 }, (_, i) => 'assets/holes/' + i + '.webp'),
  ...Array.from({ length: 24 }, (_, i) => `assets/players/${Math.floor(i / 6)}-${i % 6}.webp`),
  ...Array.from({ length: 6 }, (_, i) => 'assets/item-' + i + '.webp'),
  ...[2, 5, 7, 10].map((week) => 'assets/events/' + week + '.webp'),
  'assets/putt.js',
  'assets/putt.css',
  'assets/putting.webp',
  'assets/fonts/PretendardVariable.woff2',
  'assets/app/icon-192.png',
  'assets/app/icon-512.png',
  'assets/app/apple-touch-icon.png',
].map((path) => new URL(path, root).href)

self.addEventListener('message', (event) => {
  if (event.data !== 'golfer-maker:check-assets') return
  event.waitUntil(
    (async () => {
      const cache = await caches.open(cacheName)
      const saved = new Set((await cache.keys()).map((request) => request.url))
      event.source?.postMessage({
        type: 'golfer-maker:assets',
        version,
        ready: shell.every((url) => saved.has(url)),
      })
    })(),
  )
})

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(cacheName)
      await cache.addAll(shell.map((url) => new Request(url, { cache: 'reload' })))
      await self.skipWaiting()
    })(),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key.startsWith(prefix) && key !== cacheName) await caches.delete(key)
      }
      await self.clients.claim()
    })(),
  )
})

// Switch the installed shell together. A newer network file must not replace
// one module in an older, still playable release.
async function load(request, key) {
  const cache = await caches.open(cacheName)
  return (await cache.match(key)) || fetch(request, { cache: 'no-cache' })
}

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return
  // Offline standalone launches cannot load the remote tag. Do not persist
  // an assignment or a stub. The bridge can retry online after consent.
  if (request.destination === 'script' && self.navigator?.onLine === false &&
      request.url === 'https://cdn.amplitude.com/script/da419d99c2ebd6c415ee694048de5b20.experiment.js') {
    event.respondWith(new Response('', { headers: { 'Content-Type': 'application/javascript', 'Cache-Control': 'no-store' } }))
    return
  }
  const url = new URL(request.url)
  url.search = ''
  const key = url.href === root + 'index.html' ? root : url.href
  if (shell.includes(key)) event.respondWith(load(request, key))
})
