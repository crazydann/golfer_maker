// The browser only needs user sign-in and document APIs. No admin credentials.
export { initializeApp } from 'firebase/app'
export {
  initializeAuth, indexedDBLocalPersistence, browserLocalPersistence, browserPopupRedirectResolver,
  signInAnonymously, GoogleAuthProvider, signInWithPopup, linkWithPopup,
  EmailAuthProvider, createUserWithEmailAndPassword, signInWithEmailAndPassword,
  sendEmailVerification, sendPasswordResetEmail, reload, getIdToken,
  linkWithCredential, signInWithCredential, signOut, connectAuthEmulator,
} from 'firebase/auth'
export {
  getFirestore, connectFirestoreEmulator, doc, getDocFromServer, serverTimestamp, runTransaction,
  onSnapshot, collection, query, where, orderBy, limit, startAfter,
} from 'firebase/firestore'
