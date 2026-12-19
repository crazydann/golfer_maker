// A shared Firebase identity does not enroll anyone in the golf service.
// Requests for name availability reveal no membership number or user ID.
import { service } from './firebase-transport.js'
import { emulator } from './firebase-config.js'
import {
  GoogleAuthProvider, linkWithPopup, signInWithPopup, linkWithCredential,
  EmailAuthProvider, createUserWithEmailAndPassword, signInWithEmailAndPassword,
  sendEmailVerification, sendPasswordResetEmail, reload, getIdToken,
  signInWithCredential, signOut, doc, getDocFromServer, serverTimestamp,
  runTransaction, collection, query, where, onSnapshot,
} from './firebase-sdk.js'

// Another tab can switch Firebase's persisted identity. Never send the
// currently open season or social actions to that other account.
let account = null

// Read the persisted Firebase identity locally, even on an offline PWA launch.
// Network-dependent token refresh and account reads happen after this check.
export async function localAccount() {
  const { auth } = service()
  await auth.authStateReady()
  const user = auth.currentUser
  account = user?.isAnonymous ? null : user?.uid ?? null
  return account
}

export function sameAccount(uid) {
  const user = service().auth.currentUser
  return user?.uid === uid && !user.isAnonymous
}

export function watchAccount(uid, changed) {
  return service().auth.onAuthStateChanged(current => {
    if (current?.uid !== uid || current.isAnonymous) changed()
  })
}

export async function ready() {
  await localAccount()
  const user = service().auth.currentUser
  // A mail link can update the profile while this phone is away. After a
  // reload the cached token may still predate verification.
  if (account && user.emailVerified && user.providerData.some(p => p.providerId === 'password')
      && !(await user.getIdTokenResult()).claims.email_verified) {
    await getIdToken(user, true)
  }
  return account
}

// A Google account that already exists, kept in memory only while a guest
// decides whether to leave unfinished matches behind.
let held = null

// Call directly from the click handler, after ready() has initialized the SDK.
// guestSeats(uid) reports seats the anonymous user would leave behind.
export async function login(guestSeats = () => false) {
  const { auth } = service()
  held = null
  account = await signInGoogle(auth, guestSeats)
  return account
}

// The guest chose to leave their matches. Never use the credential after
// another tab or sign-in has replaced the anonymous user it was meant for.
export async function continueLogin() {
  const { auth } = service()
  const pending = held
  held = null
  const user = auth.currentUser
  if (!pending || !user?.isAnonymous || user.uid !== pending.uid) throw Error('identity')
  account = (await signInWithCredential(auth, pending.credential)).user.uid
  return account
}

export function cancelLogin() {
  held = null
}

// The anonymous user that holds this browser's online seats, if any.
export function guest() {
  const user = service().auth.currentUser
  return user?.isAnonymous ? user.uid : null
}

async function signInGoogle(auth, guestSeats) {
  const user = auth.currentUser
  if (user && !user.isAnonymous) throw Error('identity')
  let demo
  if (emulator) {
    // service() requires both a loopback origin and the isolated demo project.
    const sub = localStorage.getItem('gm-demo-user') || crypto.randomUUID()
    localStorage.setItem('gm-demo-user', sub)
    demo = GoogleAuthProvider.credential(JSON.stringify({
      sub, email: sub + '@example.test', email_verified: true,
    }))
  }
  const provider = new GoogleAuthProvider()
  provider.setCustomParameters({ prompt: 'select_account' })
  const signIn = () => demo ? signInWithCredential(auth, demo) : signInWithPopup(auth, provider)
  if (!user) return (await signIn()).user.uid
  try {
    // Upgrading a guest keeps the original UID and any seats already claimed.
    const result = await (demo ? linkWithCredential(user, demo) : linkWithPopup(user, provider))
    return result.user.uid
  } catch (error) {
    if (error.code !== 'auth/credential-already-in-use') throw error
    // An existing member selected their account on a second device. Never
    // migrate this device's guest data into that account without consent.
    const credential = demo || GoogleAuthProvider.credentialFromError(error)
    if (!credential) throw error
    // Signing in replaces the anonymous user, and its unfinished matches
    // cannot follow. Ask first instead of leaving empty seats behind.
    if (guestSeats(user.uid)) {
      held = { credential, uid: user.uid }
      throw Error('guest-seats')
    }
    return (await signInWithCredential(auth, credential)).user.uid
  }
}

// Creating a new account can retain a guest's match seats. Signing in to an
// existing account never attaches a password to a different Firebase UID.
export async function emailLogin(email, password, create) {
  const { auth } = service()
  const current = auth.currentUser
  if (current && !current.isAnonymous) throw Error('identity')
  let result
  if (!create) result = await signInWithEmailAndPassword(auth, email, password)
  else if (current) result = await linkWithCredential(current, EmailAuthProvider.credential(email, password))
  else result = await createUserWithEmailAndPassword(auth, email, password)
  account = result.user.uid
  return account
}

export async function resetPassword(email) {
  try { await sendPasswordResetEmail(service().auth, email) }
  catch (error) { if (error.code !== 'auth/user-not-found') throw error }
}

function currentUser() {
  const { auth } = service()
  const current = auth.currentUser
  if (!account || current?.uid !== account) throw Error('identity')
  return current
}

export function pendingEmail() {
  const user = currentUser()
  return !user.emailVerified && user.providerData.some(p => p.providerId === 'password')
    ? user.email : null
}

export async function sendVerification() {
  if (!pendingEmail()) return
  await sendEmailVerification(currentUser())
}

export async function checkVerification() {
  const user = currentUser()
  await reload(user)
  if (!currentUser().emailVerified) throw Error('verify-email')
  // Firestore reads the ID token, which may still have email_verified=false.
  await getIdToken(user, true)
  return currentUser().uid
}

export async function logout() {
  const { auth } = service()
  if (auth.currentUser && auth.currentUser.uid !== account) throw Error('identity')
  await signOut(auth)
  account = null
}

const golfPath = 'services/golfer-maker'
const golfDoc = (db, name, id) => doc(db, golfPath, name, id)
const validId = id => typeof id === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(id)
const validNumber = s => typeof s === 'string' && /^[0-9]{8}$/.test(s)
const validRoom = s => typeof s === 'string' && /^[0-9a-f]{32}$/.test(s)
const reserved = new Set(['admin', 'administrator', 'manager', '운영자', '관리자', '골퍼메이커', 'system', 'official', 'gm', '공식'])
export function validName(name) {
  if (typeof name !== 'string' || !/^[가-힣a-zA-Z0-9]{2,8}$/.test(name)) return false
  const key = name.toLowerCase()
  return !reserved.has(key) && !/(시발|씨발|병신|개새끼|좆|씨팔|fuck)/.test(key)
}

export function member() {
  const { auth, db } = service()
  const user = auth.currentUser
  if (!user || user.isAnonymous) throw Error('login')
  if (user.uid !== account) throw Error('identity')
  if (pendingEmail()) throw Error('verify-email')
  return { db, uid: user.uid }
}

export function verifiedMember(uid) {
  return !emulator && member().uid === uid
}

export function verifiedEmail(uid) {
  if (!verifiedMember(uid)) return null
  const user = currentUser()
  return user.emailVerified === true ? user.email : null
}

function profile(uid, value) {
  if (!value) return null
  const { nickname, key, number, changes, accepts } = value
  if (!validName(nickname) || key !== nickname.toLowerCase() || !validNumber(number) ||
      ![0, 1].includes(changes) || typeof accepts !== 'boolean') throw Error('invalid')
  return { uid, nickname, key, number, changes, accepts }
}

export async function getProfile(uid) {
  if (!validId(uid)) throw Error('invalid')
  const { db } = member()
  return profile(uid, (await getDocFromServer(golfDoc(db, 'members', uid))).data())
}

async function lookup(index, key) {
  const { db } = member()
  const uid = (await getDocFromServer(golfDoc(db, index, key))).data()?.uid
  if (!uid) return null
  const card = await getProfile(uid)
  return card?.[index === 'numbers' ? 'number' : 'key'] === key ? card : null
}

export async function nicknameAvailable(name) {
  if (!validName(name)) throw Error('nickname')
  const { db } = member()
  const ref = golfDoc(db, 'takenNames', name.toLowerCase())
  return !(await getDocFromServer(ref)).exists()
}

export async function findNickname(name) {
  if (!validName(name)) throw Error('nickname')
  return lookup('nicknames', name.toLowerCase())
}

export async function findNumber(number) {
  if (!validNumber(number)) throw Error('number')
  return lookup('numbers', number)
}

export async function register(nickname) {
  const { uid, db } = member()
  if (!validName(nickname)) throw Error('nickname')
  const key = nickname.toLowerCase()
  const own = golfDoc(db, 'members', uid)
  const nameMarker = golfDoc(db, 'takenNames', key)
  // Check only occupancy before enrollment. The profile, searchable indexes
  // and occupancy markers commit together even if two devices race.
  for (let attempt = 0; attempt < 5; attempt++) {
    const number = String(10000000 + crypto.getRandomValues(new Uint32Array(1))[0] % 90000000)
    const numberMarker = golfDoc(db, 'takenNumbers', number)
    const result = await runTransaction(db, async tx => {
      const [ownDoc, nameDoc, numberDoc] = await Promise.all([
        tx.get(own), tx.get(nameMarker), tx.get(numberMarker),
      ])
      // A second tab may have enrolled first. Its save must be reconciled.
      if (ownDoc.exists()) return { profile: profile(uid, ownDoc.data()), created: false }
      if (nameDoc.exists()) throw Error('taken')
      if (numberDoc.exists()) return null
      const card = { nickname, key, number, changes: 0, accepts: true }
      tx.set(own, card)
      tx.set(golfDoc(db, 'nicknames', key), { uid })
      tx.set(golfDoc(db, 'numbers', number), { uid })
      tx.set(nameMarker, { taken: true })
      tx.set(numberMarker, { taken: true })
      return { profile: { uid, ...card }, created: true }
    })
    if (result) return result
  }
  throw Error('retry')
}

async function editProfile(changes) {
  const { uid, db } = member()
  const own = golfDoc(db, 'members', uid)
  const publicCard = golfDoc(db, 'golfers', uid)
  // v50 has no directory. Keep edits working during the rules rollout.
  // update() cannot recreate a listing withdrawn by a concurrent request.
  const published = await getDocFromServer(publicCard).then(d => d.exists(), error => {
    if (error.code === 'permission-denied') return false
    throw error
  })
  return runTransaction(db, async tx => {
    const old = profile(uid, (await tx.get(own)).data())
    if (!old) throw Error('register')
    const next = { ...old, ...changes }
    const mirror = published && (await tx.get(publicCard)).exists()
    // The private challenge card contains only an alias and this switch.
    // During the rules rollout v57 cannot read the owner's mapping.
    let duelCard
    if (!mirror && old.accepts !== next.accepts) {
      const key = await tx.get(golfDoc(db, 'duelKeys', uid)).catch(error => {
        if (error.code !== 'permission-denied') throw error
        return null
      })
      if (key?.exists()) {
        const ref = golfDoc(db, 'duelHandles', key.data().handle)
        if ((await tx.get(ref)).exists()) duelCard = ref
      }
      if (member().uid !== uid) throw Error('identity')
    }
    if (next.nickname !== old.nickname) {
      if (old.changes) throw Error('changed')
      next.changes = 1
      if (old.key !== next.key) {
        const nameMarker = golfDoc(db, 'takenNames', next.key)
        if ((await tx.get(nameMarker)).exists()) throw Error('taken')
        tx.delete(golfDoc(db, 'nicknames', old.key))
        tx.delete(golfDoc(db, 'takenNames', old.key))
        tx.set(golfDoc(db, 'nicknames', next.key), { uid })
        tx.set(nameMarker, { taken: true })
      }
      tx.update(own, { ...changes, changes: 1 })
    } else if (old.accepts !== next.accepts) tx.update(own, changes)
    if (mirror && (next.nickname !== old.nickname || next.accepts !== old.accepts)) {
      tx.update(publicCard, { nickname: next.nickname, accepts: next.accepts, updatedAt: serverTimestamp() })
    }
    if (duelCard) tx.update(duelCard, { accepts: next.accepts })
    return next
  })
}

export async function rename(nickname) {
  if (!validName(nickname)) throw Error('nickname')
  return editProfile({ nickname, key: nickname.toLowerCase() })
}

export async function setInvites(accepts) {
  if (typeof accepts !== 'boolean') throw Error('invalid')
  return editProfile({ accepts })
}

// Shared preferences have their own revision, independent of cloud game saves.
const consentVersion = '20261219-pilot-v3'
const consentError = code => Object.assign(Error(code), { code })
function consentChoice({ golf, baro, link } = {}) {
  if (![golf, baro].every(level => level === 0 || level === 15) ||
      typeof link !== 'boolean' || (link && (golf !== 15 || baro !== 15))) throw consentError('consent/invalid')
  return { golf, baro, link }
}

function consentDates(choice, since) {
  const { golf, baro } = since ?? {}
  const valid = (level, start) => Number.isSafeInteger(start) && (level ? start > 0 : start === 0)
  if (!valid(choice.golf, golf) || !valid(choice.baro, baro)) throw consentError('consent/invalid')
  return { golf, baro }
}

function consentSnapshot(snap) {
  if (!snap.exists()) return null
  const data = snap.data()
  const { version, revision, updatedAt } = data
  if (!Number.isSafeInteger(revision) || revision < 1 ||
      typeof updatedAt?.toMillis !== 'function') throw consentError('consent/invalid')
  const time = Math.floor(updatedAt.toMillis())
  // Prior notices did not cover email IDs, or the notice screen, device
  // details, location and visible labels. Keep only the revision and receipt time.
  if (version === '20261216' || version === '20261216-pilot-v1' || version === '20261217-pilot-v2')
    return { golf: 0, baro: 0, link: false, revision, time, legacy: true }
  if (version !== consentVersion) throw consentError('consent/invalid')
  const choice = consentChoice(data)
  return { ...choice, revision, time, since: consentDates(choice, data.since) }
}

export async function readConsent() {
  const { uid, db } = member()
  const result = await getDocFromServer(doc(db, 'analyticsConsents', uid))
  if (member().uid !== uid) throw Error('identity')
  return consentSnapshot(result)
}

export async function saveConsent(expectedRevision, value, since) {
  const { uid, db } = member()
  const check = () => { if (member().uid !== uid) throw Error('identity') }
  const choice = consentChoice(value ?? {})
  const ref = doc(db, 'analyticsConsents', uid)
  const revision = expectedRevision + 1
  if (!Number.isSafeInteger(revision) || revision < 1) throw consentError('consent/invalid')
  await runTransaction(db, async tx => {
    check()
    const previous = consentSnapshot(await tx.get(ref))
    check()
    if ((previous?.revision ?? 0) !== expectedRevision) throw consentError('consent/conflict')
    // A withdrawal may omit dates. Never infer a new grant from a previous notice.
    const dates = consentDates(choice, since ?? {
      golf: choice.golf ? previous?.since?.golf : 0, baro: choice.baro ? previous?.since?.baro : 0,
    })
    const next = { ...choice, since: dates, version: consentVersion, revision, updatedAt: serverTimestamp() }
    tx.set(ref, next)
    tx.set(doc(db, 'analyticsConsents', uid, 'receipts', String(revision)), next)
  })
  check()
  const saved = await readConsent()
  if (saved?.revision !== revision || saved.legacy) throw consentError('consent/conflict')
  return saved
}

export async function readSave() {
  const { uid, db } = member()
  const save = (await getDocFromServer(golfDoc(db, 'saves', uid))).data()
  if (!save) return null
  if (!Number.isSafeInteger(save.rev) || save.rev < 1 || typeof save.data !== 'string')
    throw Error('invalid')
  return { rev: save.rev, data: save.data, updatedAt: save.updatedAt.toMillis() }
}

export async function writeSave(data, expectedRev) {
  const { uid, db } = member()
  if (typeof data !== 'string' || !data.length || new TextEncoder().encode(data).byteLength > 700000)
    throw Error('save-size')
  if (!Number.isSafeInteger(expectedRev) || expectedRev < 0) throw Error('conflict')
  const ref = golfDoc(db, 'saves', uid)
  return runTransaction(db, async tx => {
    const before = await tx.get(ref)
    if (expectedRev === 0 ? before.exists() : before.data()?.rev !== expectedRev) throw Error('conflict')
    const rev = expectedRev + 1
    tx.set(ref, { data, rev, updatedAt: serverTimestamp() })
    return rev
  })
}

function pairFor(uid, other) {
  if (!validId(other) || uid === other) throw Error('other')
  return [uid, other].sort()
}

export async function relation(other, action) {
  const { db, uid } = member()
  const pair = pairFor(uid, other)
  const ref = golfDoc(db, 'relations', pair.join('~'))
  return runTransaction(db, async tx => {
    const old = (await tx.get(ref)).data()
    if (old?.status === 'blocked' && old.from !== uid) throw Error('unavailable')
    switch (action) {
      case 'request': {
        if (old) throw Error('requested')
        const target = profile(other, (await tx.get(golfDoc(db, 'members', other))).data())
        if (!target?.accepts) throw Error('unavailable')
        tx.set(ref, { pair, from: uid, status: 'pending' })
        break
      }
      case 'accept':
        if (old?.status !== 'pending' || old.from !== other) throw Error('request-ended')
        tx.update(ref, { status: 'accepted' })
        break
      case 'delete':
        if (old) tx.delete(ref)
        break
      case 'block':
        tx.set(ref, { pair, from: uid, status: 'blocked' })
        break
      default:
        throw Error('invalid')
    }
  })
}

export async function challenge(to, room) {
  const { db, uid } = member()
  if (!validRoom(room)) throw Error('invalid')
  const pair = pairFor(uid, to)
  const ref = golfDoc(db, 'challenges', room + '~' + to)
  return runTransaction(db, async tx => {
    const relation = (await tx.get(golfDoc(db, 'relations', pair.join('~')))).data()
    if (relation?.status !== 'accepted') throw Error('not-friends')
    const card = profile(to, (await tx.get(golfDoc(db, 'members', to))).data())
    if (!card?.accepts) throw Error('unavailable')
    if ((await tx.get(ref)).exists()) throw Error('invited')
    tx.set(ref, { from: uid, to, room, status: 'pending', createdAt: serverTimestamp() })
  })
}

// The host can read an individual sent invitation, never list the outbox.
// A local write or offline cache hit is not a reply from another golfer.
export function watchChallenge(to, room, changed, failed) {
  const { db, uid } = member()
  if (!validRoom(room) || !validId(to) || uid === to) throw Error('invalid')
  const ref = golfDoc(db, 'challenges', room + '~' + to)
  return onSnapshot(ref, { includeMetadataChanges: true }, snap => {
    if (snap.metadata.fromCache || snap.metadata.hasPendingWrites) return
    if (account !== uid || service().auth.currentUser?.uid !== uid) return failed(Error('identity'))
    const invitation = snap.data()
    if (!invitation) return changed('absent')
    if (invitation.from !== uid || invitation.to !== to || invitation.room !== room ||
        !['pending', 'accepted', 'declined'].includes(invitation.status)) return failed(Error('invalid'))
    changed(invitation.status)
  }, failed)
}

// Before joining only the invitation preview is readable. Its Firestore rule
// checks the room's creation time, closure and blocks. Time passing alone does
// not change a document, so renew active listeners to recheck the server rule.
export function watchPreview(room, changed) {
  if (!validRoom(room)) throw Error('invalid')
  const { db, uid } = member()
  const ref = golfDoc(db, 'roomInvites', room)
  let stop, timer, active = true
  function finish() {
    active = false
    clearTimeout(timer)
    stop?.()
  }
  function listen() {
    stop = onSnapshot(ref, { includeMetadataChanges: true }, snap => {
      if (!active || snap.metadata.fromCache || snap.metadata.hasPendingWrites) return
      const preview = account === uid && sameAccount(uid) && snap.data()
      if (!preview || preview.count >= 4) finish()
      else {
        clearTimeout(timer)
        timer = setTimeout(() => {
          stop()
          listen()
        }, 60000)
      }
      changed(preview || null)
    }, () => {
      if (!active) return
      finish()
      changed(null)
    })
  }
  listen()
  return finish
}

export async function respond(room, status) {
  if (!validRoom(room) || !['accepted', 'declined'].includes(status)) throw Error('invalid')
  const { db, uid } = member()
  const ref = golfDoc(db, 'challenges', room + '~' + uid)
  return runTransaction(db, async tx => {
    const old = (await tx.get(ref)).data()
    if (old?.status === status) return
    if (old?.status !== 'pending') throw Error('request-ended')
    tx.update(ref, { status })
  })
}

function relatedTo(r, uid) {
  return Array.isArray(r.pair) && r.pair.length === 2 && r.pair.every(validId) &&
    r.pair.includes(uid) && r.pair.includes(r.from) && ['pending', 'accepted', 'blocked'].includes(r.status)
}

export function watchSocial(onChange, onError) {
  let current
  try { current = member() }
  catch (error) {
    queueMicrotask(() => onError(error))
    return () => {}
  }
  const { db, uid } = current
  const updates = {}
  let active = true
  function observe(field, filters, valid) {
    const source = query(collection(db, golfPath, field), ...filters)
    return onSnapshot(source, { includeMetadataChanges: true }, snap => {
      // Don't show an unacknowledged friend acceptance as a completed action.
      if (!active || snap.metadata.fromCache || snap.metadata.hasPendingWrites) return
      if (account !== uid || service().auth.currentUser?.uid !== uid) return onError(Error('identity'))
      updates[field] = snap.docs.map(d => d.data()).filter(valid)
      if (updates.relations && updates.challenges) onChange({ ...updates })
    }, error => { if (active) onError(error) })
  }
  const stopRelations = observe('relations',
    [where('pair', 'array-contains', uid)], r => relatedTo(r, uid))
  const stopInbox = observe('challenges',
    [where('to', '==', uid), where('status', '==', 'pending')],
    c => c.to === uid && validId(c.from) && validRoom(c.room) && c.status === 'pending')
  return () => {
    active = false
    stopRelations()
    stopInbox()
  }
}

// Setup failures cannot be repaired by repeatedly signing in. Keep the
// corresponding client messages independent of the operator's console.
const setupMessages = {
  'auth/operation-not-allowed': '이 로그인 방법은 아직 준비 중이에요. 다른 방법을 선택해 주세요.',
  'auth/configuration-not-found': '이 로그인 방법은 아직 준비 중이에요. 다른 방법을 선택해 주세요.',
  'auth/unauthorized-domain': '이 주소에서는 로그인을 이용할 수 없어요.',
  'auth/invalid-api-key': '온라인 멤버십을 준비하고 있어요.',
  'auth/app-not-authorized': '온라인 멤버십을 준비하고 있어요.',
  'auth/auth-domain-config-required': '온라인 멤버십을 준비하고 있어요.',
  'failed-precondition': '아직 온라인 기록을 불러올 수 없어요.',
  'not-found': '아직 온라인 기록을 불러올 수 없어요.',
  'permission-denied': '현재 계정으로는 이 기록에 접근할 수 없어요.',
}
export function setupIssue(error) {
  return Object.hasOwn(setupMessages, error?.code)
}

export function errorText(error) {
  if (setupIssue(error)) return setupMessages[error.code]
  if (error?.code === 'unavailable') return '서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.'
  const messages = {
    'auth/invalid-email': '이메일 주소를 확인해 주세요.',
    'auth/invalid-credential': '로그인 정보를 확인해 주세요. 처음이라면 이메일로 가입할 수 있어요.',
    'auth/wrong-password': '이메일 또는 비밀번호를 확인해 주세요.',
    'auth/user-not-found': '이메일 또는 비밀번호를 확인해 주세요.',
    'auth/weak-password': '더 안전한 비밀번호를 입력해 주세요.',
    'auth/password-does-not-meet-requirements': '영문 대소문자와 숫자, 기호를 섞어 더 긴 비밀번호를 만들어 주세요.',
    'auth/email-already-in-use': '이 주소로 가입할 수 없어요. 기존 로그인 방법을 사용하거나 비밀번호를 재설정해 주세요.',
    'auth/credential-already-in-use': '이미 연결된 계정이에요. 기존 방법으로 로그인해 주세요.',
    'auth/account-exists-with-different-credential': '가입할 때 사용한 방법으로 로그인해 주세요. 다른 계정과 자동으로 합쳐지지 않아요.',
    'verify-email': '메일 속 인증 링크를 먼저 누른 뒤 다시 확인해 주세요.',
    'auth/popup-blocked': '팝업이 차단됐어요. Safari나 Chrome에서 팝업을 허용한 뒤 다시 로그인해 주세요.',
    'auth/popup-closed-by-user': '로그인 창을 닫았어요. 언제든 다시 시작할 수 있어요.',
    'auth/cancelled-popup-request': '로그인 창이 이미 열려 있어요.',
    'auth/too-many-requests': '요청이 많아요. 잠시 후 다시 시도해 주세요.',
    'auth/network-request-failed': '로그인 중 연결이 끊겼어요. 인터넷 연결을 확인해 주세요.',
    'resource-exhausted': '이용 요청이 많아요. 잠시 후 다시 시도해 주세요.',
    identity: '다른 창에서 로그인 계정이 바뀌었어요. 게임을 다시 열어 주세요.',
    'guest-seats': '게스트로 진행 중인 온라인 경기가 있어요. 경기를 마친 뒤 다시 로그인해 주세요.',
    login: '먼저 로그인해 주세요.',
    register: '먼저 닉네임을 등록해 주세요.',
    number: '회원번호 여덟 자리를 입력해 주세요.',
    nickname: '한글, 영문, 숫자로 2~8자의 사용 가능한 닉네임을 입력해 주세요.',
    taken: '이미 사용 중인 닉네임이에요. 다른 이름을 골라 주세요.',
    changed: '닉네임 변경 기회를 이미 사용했어요.',
    'save-size': '저장할 기록이 너무 커서 기기에만 보관하고 있어요.',
    conflict: '다른 기기에서 골퍼 기록이 변경됐어요. 두 기록을 확인해 주세요.',
    other: '나에게는 신청할 수 없어요.',
    requested: '이미 신청한 상대예요. 친구 목록을 확인해 주세요.',
    'request-ended': '이미 처리된 요청이에요. 목록을 다시 확인해 주세요.',
    'not-friends': '서로 친구가 된 후 초대해 주세요.',
    invited: '이 경기에 이미 초대한 친구예요.',
    unavailable: '지금은 이 골퍼에게 요청을 보낼 수 없어요.',
    invalid: '기록을 확인할 수 없어요. 다시 열어 주세요.',
    setup: '온라인 서비스를 준비하고 있어요.',
  }
  return messages[error?.code] || messages[error?.message] ||
    '요청을 완료하지 못했어요. 연결 상태를 확인하고 다시 시도해 주세요.'
}
