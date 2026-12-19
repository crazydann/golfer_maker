import { build } from 'esbuild'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const out = '../../vendor/amplitude'
const pinned = {
  '@amplitude/analytics-browser': '2.55.1',
  '@amplitude/analytics-core': '2.68.0',
  '@amplitude/experiment-js-client': '1.25.1',
  '@amplitude/plugin-autocapture-browser': '1.34.1',
  '@amplitude/plugin-network-capture-browser': '1.11.9',
  '@amplitude/plugin-web-vitals-browser': '1.2.17',
}
const packages = new Set()
for (const [entry, file, name] of [['analytics.mjs', 'analytics.js', 'ProductAnalytics'], ['flags.mjs', 'flags.js', 'ProductFlags']]) {
  const { metafile } = await build({
    entryPoints: [entry], outfile: join(out, file), bundle: true, minify: true,
    platform: 'browser', target: 'es2020', format: 'iife', globalName: name,
    legalComments: 'inline', metafile: true,
    banner: { js: `/* ${name}: official Amplitude SDK | See ${file.replace('.js', '')}-licenses.txt | Rebuild via tools/analytics-sdk */` },
    // Node tests load the same bundle as the page.
    footer: { js: `if(typeof module!=='undefined')module.exports=${name};` },
  })
  const used = new Set()
  for (const input of Object.keys(metafile.inputs)) {
    const pkg = input.match(/^node_modules\/((?:@[^/]+\/)?[^/]+)/)?.[1]
    if (pkg) used.add(pkg)
  }
  const notices = [...used].sort().map(pkg => {
    const dir = join('node_modules', pkg)
    const meta = JSON.parse(readFileSync(join(dir, 'package.json')))
    if (pinned[pkg] && meta.version !== pinned[pkg]) throw Error(`${pkg} must be ${pinned[pkg]}`)
    if (!['MIT', 'Apache-2.0', 'ISC', '0BSD', 'BSD-3-Clause'].includes(meta.license)) throw Error(`Review the license of ${pkg}`)
    const license = readdirSync(dir).find(name => /^LICEN[CS]E(?:\.txt|\.md)?$/i.test(name))
    const text = license ? readFileSync(join(dir, license), 'utf8') : meta.license + ' License (see package metadata)'
    packages.add(pkg)
    return pkg + '@' + meta.version + '\n\n' + text.trim().replace(/\r\n?/g, '\n')
  })
  writeFileSync(join(out, file.replace('.js', '-licenses.txt')), notices.join('\n\n') + '\n')
}
console.log('bundled', [...packages].sort().join(', '))
