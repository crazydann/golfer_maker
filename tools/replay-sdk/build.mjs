import { build } from 'esbuild'
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

const out = '../../vendor/amplitude'
mkdirSync(out, { recursive: true })
const { metafile } = await build({
  entryPoints: ['replay.js'], outfile: out + '/replay.js',
  bundle: true, minify: true, platform: 'browser', target: 'es2020',
  legalComments: 'inline', metafile: true,
  banner: { js: '/* Amplitude Session Replay 1.55.6 | See LICENSES.txt | Rebuild via tools/replay-sdk */' },
})
const packages = new Set()
for (const file of Object.keys(metafile.inputs)) {
  const name = file.match(/^node_modules\/((?:@[^/]+\/)?[^/]+)/)?.[1]
  if (name) packages.add(name)
}
const licenses = [...packages].sort().map(name => {
  const dir = join('node_modules', name)
  const license = readdirSync(dir).find(file => /^LICENSE(?:\.txt|\.md)?$/i.test(file))
  const { version } = JSON.parse(readFileSync(join(dir, 'package.json')))
  const notice = name === 'safe-json-stringify'
    ? readFileSync(join(dir, 'README.md'), 'utf8').split('\nLicense\n-------\n')[1]
    : readFileSync(join(dir, license), 'utf8')
  return name + '@' + version + '\n\n' + notice.trim().replace(/\r\n?/g, '\n')
})
writeFileSync(out + '/LICENSES.txt', licenses.join('\n\n') + '\n')
