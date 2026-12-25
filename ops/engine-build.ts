#!/usr/bin/env node
// Compiles strictly typed TypeScript engine modules (engine/*.ts) into clean,
// zero-dependency ESM modules under public/db-*.js that strictly satisfy
// ops/standalone.py's single-line named import & export rules.

import { build } from 'esbuild'
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { buildWeb } from './web-build.ts'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

interface Target {
  in: string
  out: string
}

const TARGETS: Target[] = [
  { in: 'engine/formula-engine.ts', out: 'public/db-formula.js' },
  { in: 'engine/query.ts', out: 'public/db-query.js' },
  { in: 'engine/virtual.ts', out: 'public/db-virtual.js' },
  { in: 'engine/table-interaction.ts', out: 'public/db-interact.js' },
]

function normalizeForStandalone(code: string, fileLabel: string): string {
  let out = code
  out = out.replace(/^import\s*\{([^}]+)\}\s*from\s*["'](\.\/[a-z-]+\.js)["'];?/gm, (_, names: string, target: string) => {
    const clean = names
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .join(', ')
    return `import {${clean}} from '${target}'`
  })
  out = out.replace(/^export\s*\{([^}]+)\};?/gm, (_, names: string) => {
    const clean = names
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .join(', ')
    return `export {${clean}}`
  })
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

async function main(): Promise<void> {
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
    const banner = `// Auto-generated from ${item.in} by ops/engine-build.ts. Do not edit directly.\n`
    const normalized = banner + normalizeForStandalone(raw, item.out)
    fs.writeFileSync(path.join(ROOT, item.out), normalized, 'utf-8')
    console.log(`built ${item.out} (${(Buffer.byteLength(normalized) / 1024).toFixed(1)} KB)`)
  }
  const tscBin = path.join(ROOT, 'node_modules/.bin/tsc')
  execFileSync(tscBin, ['-p', 'tsconfig.web.json'], { cwd: ROOT, stdio: 'inherit' })
  await buildWeb()
  execFileSync(tscBin, ['-p', 'tsconfig.scripts.json'], { cwd: ROOT, stdio: 'inherit' })
}

main().catch((err: unknown) => {
  console.error(err)
  process.exit(1)
})
