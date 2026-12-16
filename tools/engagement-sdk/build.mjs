import { build } from 'esbuild'
import { readFileSync } from 'node:fs'
const { version, license } = JSON.parse(readFileSync('node_modules/@amplitude/engagement-browser/package.json'))
if (license !== 'MIT' || version !== '1.0.13') throw Error('Check the updated SDK license before distribution')
await build({
  entryPoints: ['engage.mjs'], outfile: '../../vendor/amplitude/engage.js',
  bundle: true, platform: 'browser', target: 'es2020', minify: true, legalComments: 'inline',
  banner: { js: '/* ' + readFileSync('LICENSE.txt', 'utf8').trim() + ' */' },
})
