// Only the APIs used by the optional shared scoreboard.
export { initializeApp } from 'firebase/app'
export { initializeAuth, indexedDBLocalPersistence, browserLocalPersistence, signInAnonymously, connectAuthEmulator } from 'firebase/auth'
export { getFirestore, connectFirestoreEmulator, doc, getDocFromServer, serverTimestamp, runTransaction, onSnapshot } from 'firebase/firestore'
