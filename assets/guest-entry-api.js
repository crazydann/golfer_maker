// A guest entry is independent of the Firebase user holding the player's
// match seats. The game can link that other user to a member on sign-in.
import { firebaseConfig, emulator } from './firebase-config.js'

const root = 'services/golfer-maker'
let client, session
let pending = Promise.resolve()

function checkProject() {
  if (emulator) {
    if (!['127.0.0.1', 'localhost'].includes(location.hostname) ||
        firebaseConfig.projectId !== 'demo-golfer-maker') throw Error('local-only')
  } else if (location.origin !== 'https://crazydann.github.io' ||
      !['/golfer_maker/', '/golfer_maker/index.html'].includes(location.pathname) ||
      firebaseConfig.projectId !== 'golfer-maker-mvp') throw Error('site')
  if (!firebaseConfig.apiKey) throw Error('setup')
}

function connect(sdk) {
  const app = sdk.initializeApp(firebaseConfig, 'golfer-guest-entry')
  // No persistence providers or popup resolver. An anonymous session lives
  // only in this page and cannot replace or be linked to a game login.
  const auth = sdk.initializeAuth(app, {})
  const db = sdk.getFirestore(app)
  if (emulator) {
    sdk.connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true })
    sdk.connectFirestoreEmulator(db, '127.0.0.1', 8080)
  }
  return { auth, db }
}

async function write(key, valid) {
  if (valid() !== true) throw Error('cancelled')
  const sdk = await import('./firebase-sdk.js')
  if (valid() !== true) throw Error('cancelled')
  const { auth, db } = client ??= connect(sdk)
  function check() {
    if (valid() !== true) throw Error('cancelled')
    if (auth.currentUser !== (session?.user ?? null) ||
        (session && !session.user.isAnonymous)) throw Error('identity')
  }
  await auth.authStateReady()
  check()
  if (session && session.key !== key) {
    await sdk.signOut(auth)
    session = null
    check()
  }
  if (!session) {
    const { user } = await sdk.signInAnonymously(auth)
    session = { key, user }
    check()
  }
  const entry = sdk.doc(db, root, 'guestEntries', key)
  const receipt = sdk.doc(db, root, 'guestReceipts', session.user.uid)
  await sdk.runTransaction(db, async tx => {
    check()
    const existing = await tx.get(entry)
    check()
    // An earlier page or tab may have committed before losing its reply.
    if (existing.exists()) return
    const createdAt = sdk.serverTimestamp()
    tx.set(receipt, { key, createdAt })
    tx.set(entry, { createdAt })
    check()
  })
  check()
  return true
}

// Serialize attempts so a later consent window cannot change the anonymous
// identity during a retry, even if the previous attempt was cancelled.
export async function recordVisit(key, valid) {
  if (typeof key !== 'string' || !/^[0-9a-f]{32}$/.test(key)) throw Error('key')
  if (valid() !== true) throw Error('cancelled')
  checkProject()
  const attempt = pending.then(() => write(key, valid))
  pending = attempt.catch(() => {})
  return attempt
}
