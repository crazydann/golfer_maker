// Served only by product-standards/browser.py in an isolated page. A guest
// tries to log in to an account that already exists, so Firebase would
// replace the anonymous user that holds this browser's online seats.
const guestUid = 'qa-guest'

export const ready = async () => null
export async function login(guestSeats) {
  if (guestSeats(guestUid)) throw Error('guest-seats')
  return new Promise(() => {})
}
export const guest = () => guestUid
export const cancelLogin = () => {}
export const continueLogin = () => new Promise(() => {})
export const errorText = () => '연결할 수 없어요.'
