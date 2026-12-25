import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'

const root = fileURLToPath(new URL('..', import.meta.url))

await build({
  entryPoints: { team: resolve(root, 'client/entry.ts'), math: resolve(root, 'client/math.ts') },
  outdir: resolve(root, 'team/static'),
  external: ['/math.js'],
  bundle: true,
  format: 'esm',
  target: ['es2022', 'safari16.4'],
  legalComments: 'eof',
  minify: true,
  logLevel: 'info',
})
