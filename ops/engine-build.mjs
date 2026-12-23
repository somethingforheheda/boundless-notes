#!/usr/bin/env node
// Compiles strictly typed TypeScript engine modules (engine/*.ts) into clean,
// zero-dependency ESM modules under public/db-*.js that strictly satisfy
// ops/standalone.py's single-line named import & export rules.

import { build } from 'esbuild'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const TARGETS = [
  { in: 'engine/formula-engine.ts', out: 'public/db-formula.js' },
  { in: 'engine/query.ts', out: 'public/db-query.js' },
  { in: 'engine/virtual.ts', out: 'public/db-virtual.js' },
  { in: 'engine/table-interaction.ts', out: 'public/db-interact.js' },
]

// Normalize esbuild ESM output to satisfy ops/standalone.py strictly:
//   IMPORT   = ^import \{([^{}]+)\} from '\./([a-z-]+\.js)'[ \t]*$
//   EXPORT   = ^export (?:async )?(?:function|class|const) ([$\w]+)
//   REEXPORT = ^export \{([^{}]+)\}[ \t]*$
function normalizeForStandalone(code, fileLabel) {
  let out = code
  // 1. Convert double-quoted single-line or multi-line named imports to single-line single-quoted without trailing semicolon
  out = out.replace(/^import\s*\{([^}]+)\}\s*from\s*["'](\.\/[a-z-]+\.js)["'];?/gm, (_, names, target) => {
    const clean = names
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .join(', ')
    return `import {${clean}} from '${target}'`
  })
  // 2. Convert trailing export { ... }; (possibly multi-line) into single-line export {...} without semicolon
  out = out.replace(/^export\s*\{([^}]+)\};?/gm, (_, names) => {
    const clean = names
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .join(', ')
    return `export {${clean}}`
  })
  // 3. Guard against forbidden closing script tags or unsupported import/export statements
  if (/<\/script/i.test(out)) {
    throw new Error(`Forbidden </script sequence in compiled ${fileLabel}`)
  }
  const lines = out.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (/^(import|export)\s/.test(line)) {
      const okImport = /^import \{[^{}]+\} from '\.\/[a-z-]+\.js'[ \t]*$/.test(line)
      const okExport = /^export (?:async )?(?:function|class|const) [$\w]+/.test(line)
      const okReexport = /^export \{[^{}]+\}[ \t]*$/.test(line)
      if (!okImport && !okExport && !okReexport) {
        throw new Error(`Standalone-incompatible module syntax in ${fileLabel}:${i + 1}: ${line}`)
      }
    }
  }
  return out
}

async function main() {
  for (const item of TARGETS) {
    const entry = path.join(ROOT, item.in)
    if (!fs.existsSync(entry)) continue
    const result = await build({
      entryPoints: [entry],
      bundle: true,
      write: false,
      format: 'esm',
      target: ['es2022', 'safari16.4'],
      external: ['./*.js'],
      minify: false,
      keepNames: true,
      legalComments: 'none',
    })
    const raw = result.outputFiles[0].text
    const banner = `// Auto-generated from ${item.in} by ops/engine-build.mjs. Do not edit directly.\n`
    const normalized = banner + normalizeForStandalone(raw, item.out)
    fs.writeFileSync(path.join(ROOT, item.out), normalized, 'utf-8')
    console.log(`built ${item.out} (${(Buffer.byteLength(normalized) / 1024).toFixed(1)} KB)`)
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
