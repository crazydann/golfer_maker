// This module is loaded on demand, never during ordinary offline play.
import {
  initializeApp, initializeAuth, indexedDBLocalPersistence, browserLocalPersistence, browserPopupRedirectResolver,
  signInAnonymously, connectAuthEmulator, getFirestore, connectFirestoreEmulator,
  doc, getDocFromServer, serverTimestamp, runTransaction, onSnapshot,
} from './firebase-sdk.js'
import { firebaseConfig, emulator } from './firebase-config.js'

let auth, db
export function service() {
  if (!auth) {
    if (emulator && (!['127.0.0.1', 'localhost'].includes(location.hostname) ||
        firebaseConfig.projectId !== 'demo-golfer-maker')) throw Error('local-only')
    if (!firebaseConfig.apiKey) throw Error('setup')
    const app = initializeApp(firebaseConfig, 'golfer-maker')
    auth = initializeAuth(app, {
      persistence: [indexedDBLocalPersistence, browserLocalPersistence],
      // Firebase warms up the popup handler on mobile. Tests are local only.
      popupRedirectResolver: emulator ? undefined : browserPopupRedirectResolver,
    })
    auth.languageCode = 'ko'
    db = getFirestore(app)
    if (emulator) {
      connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true })
      connectFirestoreEmulator(db, '127.0.0.1', 8080)
    }
  }
  return { auth, db }
}

export async function connect() {
  const { auth, db } = service()
  await auth.authStateReady()
  const user = auth.currentUser || (await signInAnonymously(auth)).user
  const ref = key => doc(db, 'golfRooms', key)
  return {
    uid: user.uid,
    async read(key) {
      return (await getDocFromServer(ref(key))).data() ?? null
    },
    transact(key, edit) {
      return runTransaction(db, async tx => {
        const room = ref(key)
        const before = (await tx.get(room)).data() ?? null
        const after = edit(before)
        if (!before) tx.set(room, { ...after, createdAt: serverTimestamp() })
        else if (after !== before) tx.update(room, { players: after.players })
        return after
      })
    },
    watch(key, changed, failed) {
      return onSnapshot(ref(key), { includeMetadataChanges: true }, snap => {
        if (!snap.metadata.fromCache && !snap.metadata.hasPendingWrites) changed(snap.data() ?? null)
      }, failed)
    },
  }
}
