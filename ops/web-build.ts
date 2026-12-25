#!/usr/bin/env node
// Compiles TypeScript web sources (web/*.ts -> public/*.js, web/access.ts -> access.js,
// lab/paint.ts -> lab/paint.js, tests/ts/browser-*.ts -> tests/browser-*.js) using esbuild.transform.
// Preserves 1-to-1 ESM module boundaries and enforces ops/standalone.py compatibility.

import { transform } from 'esbuild'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const STORAGE_MODE_LINE = "const config=await fetch('/mode.json',{cache:'no-store'}).then(r=>r.json())"

function normalizeForStandalone(code: string, fileLabel: string): string {
  let out = code
  // 1. Single-line single-quoted named imports without semicolon
  out = out.replace(/^import\s*\{([^}]+)\}\s*from\s*["'](\.\/[a-z-]+\.js)["'];?/gm, (_, names: string, target: string) => {
    const clean = names
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .join(', ')
    return `import {${clean}} from '${target}'`
  })
  // 2. Single-line named re-exports without semicolon
  out = out.replace(/^export\s*\{([^}]+)\};?/gm, (_, names: string) => {
    const clean = names
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .join(', ')
    return `export {${clean}}`
  })
  // 3. Preserve ops/standalone.py's exact /mode.json fetch line in public/storage.js
  if (fileLabel === 'public/storage.js') {
    out = out.replace(
      /const config\s*=\s*await fetch\(["']\/mode\.json["'],\s*\{\s*cache:\s*["']no-store["']\s*\}\)\.then\(\(?r\)?\s*=>\s*r\.json\(\)\);?/,
      STORAGE_MODE_LINE,
    )
    if (!out.includes(STORAGE_MODE_LINE)) {
      throw new Error(`Missing exact standalone /mode.json line in ${fileLabel}`)
    }
  }
  // 4. Reject closing script tags
  if (/<\/script/i.test(out)) {
    throw new Error(`Forbidden </script sequence in compiled ${fileLabel}`)
  }
  // 5. Validate every top-level import/export line against ops/standalone.py regexes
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

interface BuildItem {
  inRel: string
  outRel: string
  standalone: boolean
}

function collectTargets(): BuildItem[] {
  const targets: BuildItem[] = []
  const webDir = path.join(ROOT, 'web')
  for (const name of fs.readdirSync(webDir).sort()) {
    if (!name.endsWith('.ts') || name.endsWith('.d.ts') || name === 'types.ts') continue
    if (name === 'access.ts') {
      targets.push({ inRel: 'web/access.ts', outRel: 'access.js', standalone: false })
      continue
    }
    const base = name.slice(0, -3)
    targets.push({ inRel: `web/${name}`, outRel: `public/${base}.js`, standalone: true })
  }
  if (fs.existsSync(path.join(ROOT, 'lab/paint.ts'))) {
    targets.push({ inRel: 'lab/paint.ts', outRel: 'lab/paint.js', standalone: false })
  }
  for (const name of ['browser-motion', 'browser-storage', 'browser-uploads']) {
    const inRel = `tests/${name}.ts`
    if (fs.existsSync(path.join(ROOT, inRel))) {
      targets.push({ inRel, outRel: `tests/${name}.js`, standalone: false })
    }
  }
  return targets
}

export async function buildWeb(): Promise<void> {
  const targets = collectTargets()
  let totalBytes = 0
  for (const item of targets) {
    const src = fs.readFileSync(path.join(ROOT, item.inRel), 'utf-8')
    const result = await transform(src, {
      loader: 'ts',
      target: ['es2022', 'safari16.4'],
      format: 'esm',
      legalComments: 'none',
    })
    let out = result.code
    if (item.standalone) {
      out = normalizeForStandalone(out, item.outRel)
    }
    const banner = `// Auto-generated from ${item.inRel} by ops/web-build.ts. Do not edit directly.\n`
    const finalText = banner + out
    fs.writeFileSync(path.join(ROOT, item.outRel), finalText, 'utf-8')
    totalBytes += Buffer.byteLength(finalText)
  }
  console.log(`built ${targets.length} web/browser JS modules (${(totalBytes / 1024).toFixed(1)} KB)`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  buildWeb().catch((err: unknown) => {
    console.error(err)
    process.exit(1)
  })
}
