'use strict'

// A scorecard travels in the URL fragment. The first golfer is the host.
// Version 1: version, count, up to four seats, then a two-byte checksum.
const FriendlyLink = (() => {
  const game = typeof module === 'undefined' ? Golf : require('../engine.js')
  const version = 1
  const prefix = '#friends='
  const published = 'https://crazydann.github.io/golfer_maker/'
  const utf8 = new TextEncoder()
  const reader = new TextDecoder('utf-8', { fatal: true })
  const integer = (n, min, max) => Number.isInteger(n) && n >= min && n <= max

  function validSeat(seat, allowPartial = false) {
    if (!seat || typeof seat !== 'object') return false
    const { id, name, gender, look, body, level, scores, picks, focus } = seat
    if (
      !integer(id, 1, 0xffffffff) ||
      typeof name !== 'string' || name.length > 6 || game.normalizePlayer({ name }).name !== name ||
      !['female', 'male'].includes(gender) || !integer(look, 0, 3) || !integer(body, 0, 2) ||
      !integer(level, 1, 12) ||
      !Array.isArray(scores) || !integer(scores.length, allowPartial === true ? 0 : 3, 3) ||
      !Array.isArray(picks) || picks.length !== scores.length ||
      !integer(focus, -1, scores.length - 1)
    ) return false
    for (let i = 0; i < scores.length; i++)
      if (!integer(scores[i], -1, 1) || !integer(picks[i], 0, 1)) return false
    return true
  }

  // CRC-16 catches copying mistakes. It cannot authenticate a player's score.
  function checksum(bytes) {
    let crc = 0xffff
    for (const byte of bytes) {
      crc ^= byte << 8
      for (let bit = 0; bit < 8; bit++)
        crc = ((crc << 1) ^ (crc & 0x8000 ? 0x1021 : 0)) & 0xffff
    }
    return crc
  }

  function encode(players) {
    if (!Array.isArray(players) || !integer(players.length, 1, 4)) return null
    const ids = new Set()
    const bytes = [version, players.length]
    for (const seat of players) {
      if (!validSeat(seat) || ids.has(seat.id)) return null
      // Explicit fields only. Never include the golfer's age, stats, odds or save.
      const { id, name, gender, look, body, level, scores, picks, focus } = seat
      ids.add(id)
      const text = utf8.encode(name)
      const flags = (gender === 'male' ? 64 : 0) | (look << 4) | (body << 2) | (focus + 1)
      // Each hole has six outcomes (three scores for each of two choices).
      const holes = scores.reduce((n, score, i) => n * 6 + (score + 1) * 2 + picks[i], 0)
      bytes.push(id >>> 24, (id >>> 16) & 255, (id >>> 8) & 255, id & 255)
      bytes.push(flags, level, holes, text.length, ...text)
    }
    const crc = checksum(bytes)
    bytes.push(crc >>> 8, crc & 255)
    return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
  }

  function decode(code) {
    // Four seats of 8 bytes plus up to 18 UTF-8 bytes each, 4 more for the envelope.
    if (typeof code !== 'string' || code.length > 144 || !/^[A-Za-z0-9_-]{18,}$/.test(code))
      return null
    try {
      const binary = atob(code.replaceAll('-', '+').replaceAll('_', '/'))
      const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0))
      const view = new DataView(bytes.buffer)
      const end = bytes.length - 2
      if (bytes[0] !== version || !integer(bytes[1], 1, 4) ||
          checksum(bytes.subarray(0, end)) !== view.getUint16(end)) return null
      const players = []
      let offset = 2
      for (let i = 0; i < bytes[1]; i++) {
        if (offset + 8 > end) return null
        const id = view.getUint32(offset)
        const flags = bytes[offset + 4]
        const level = bytes[offset + 5]
        let holes = bytes[offset + 6]
        const size = bytes[offset + 7]
        offset += 8
        if (!integer(size, 1, 18) || offset + size > end) return null
        const name = reader.decode(bytes.subarray(offset, offset + size))
        offset += size
        const gender = flags & 64 ? 'male' : 'female'
        const look = (flags >> 4) & 3
        const body = (flags >> 2) & 3
        const focus = (flags & 3) - 1
        const scores = [], picks = []
        for (let hole = 2; hole >= 0; hole--) {
          scores[hole] = Math.floor((holes % 6) / 2) - 1
          picks[hole] = holes % 2
          holes = Math.floor(holes / 6)
        }
        players.push({ id, name, gender, look, body, level, scores, picks, focus })
      }
      // Reapply all domain checks and reject noncanonical flags, names and padding bits.
      return offset === end && encode(players) === code ? players : null
    } catch {
      return null
    }
  }

  function parse(text) {
    if (typeof text !== 'string' || text.length > 512) return null
    const value = text.trim()
    const split = value.indexOf(prefix)
    if (split < 0) return decode(value)
    const base = value.slice(0, split)
    if (base && base !== published && base !== published + 'index.html') {
      const here = globalThis.location
      if (!here || !['http:', 'https:'].includes(here.protocol) ||
          base !== here.origin + here.pathname) return null
    }
    return decode(value.slice(split + prefix.length))
  }

  return { encode, decode, parse, validSeat }
})()
if (typeof module !== 'undefined') module.exports = FriendlyLink
