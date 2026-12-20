'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const html = readFileSync(require.resolve('./index.html'), 'utf8')

const setup = 'window.experimentConfig={instanceName:"golfer-maker",consentOptions:{consentRequired:true,consentStatus:"denied"}}'
const signature = "sha256-" + require("node:crypto").createHash("sha256").update(setup).digest("base64")

test('production CSP restricts scripts, frames and requests without exposing the local emulators', () => {
  const csp = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)
  assert.ok(csp && csp.index < html.search(/<(link|script)\b/))
  const rules = csp[1].split(';').map(rule => rule.trim())
  for (const name of ['default-src', 'base-uri', 'object-src', 'form-action']) {
    assert.ok(rules.includes(name + " 'none'"))
  }
  for (const name of ['worker-src', 'manifest-src', 'font-src', 'media-src']) {
    assert.ok(rules.includes(name + " 'self'"))
  }
  assert.ok(rules.includes("script-src 'self' https://apis.google.com https://cdn.amplitude.com https://app.amplitude.com '" + signature + "'"))
  assert.ok(rules.includes("frame-src 'self' https://golfer-maker-mvp.firebaseapp.com"))
  assert.ok(rules.includes("img-src 'self' data: blob: https://engagement-static.amplitude.com"))
  assert.ok(rules.includes("connect-src 'self' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com https://api2.amplitude.com https://api.eu.amplitude.com https://sr-client-cfg.amplitude.com https://api-sr.amplitude.com https://flag.lab.amplitude.com https://api.lab.amplitude.com https://gs.amplitude.com"))
  assert.doesNotMatch(csp[1], /localhost|127\.0\.0\.1|unsafe-eval|script-src-(?:attr|elem)/)
  assert.doesNotMatch(html.replace('<script>' + setup + '</script>', ''), /<script(?![^>]*\ssrc=)[^>]*>|\son[a-z]+\s*=/i)
})
