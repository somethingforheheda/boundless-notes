import { generateText, stepCountIs, tool } from 'ai'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { z } from 'zod'
const model = createOpenAICompatible({ baseURL: process.argv[2], name: 'benchmark', apiKey: 'not-a-key' })(
  'boundless-test',
)
const vector = []
const lookup = tool({
  description: 'Return a note inside the current scope.',
  inputSchema: z.object({ page: z.string() }),
  execute: async ({ page }) => {
    vector.push(page)
    return page === 'a' ? 'page-data-42' : 'DENIED'
  },
})
for (const task of ['normal', 'denied', 'invalid', 'loop', ...Array(11).fill('normal')]) {
  vector.length = 0
  const t = performance.now()
  let output, error
  try {
    output = (
      await generateText({ model, prompt: task, tools: { lookup }, stopWhen: stepCountIs(4), maxRetries: 0 })
    ).text
  } catch (e) {
    error = e.name
  }
  console.log(JSON.stringify({ task, output, error, elapsed: performance.now() - t, reads: vector }))
}
async function scoped(id) {
  const scopedLookup = tool({
    description: 'Return a note inside the current scope.',
    inputSchema: z.object({ page: z.string() }),
    execute: async ({ page }) => {
      await new Promise((resolve) => setTimeout(resolve, 15))
      return page === 'a' ? 'private-note-' + id : 'DENIED'
    },
  })
  const result = await generateText({
    model,
    prompt: 'scope-' + id,
    tools: { lookup: scopedLookup },
    stopWhen: stepCountIs(4),
    maxRetries: 0,
  })
  return result.text
}
const concurrent = await Promise.all([...'abab'].map(scoped))
const ctrl = new AbortController()
let aborted = false,
  stopped = false
const waitTool = tool({
  description: 'Return a note inside the current scope.',
  inputSchema: z.object({ page: z.string() }),
  execute: async ({ page }, { abortSignal }) => {
    if (page !== 'waiting') throw new Error('unplanned input')
    setTimeout(() => ctrl.abort(), 2)
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(resolve, 4000)
      abortSignal.addEventListener(
        'abort',
        () => {
          clearTimeout(timeout)
          stopped = true
          reject(abortSignal.reason)
        },
        { once: true },
      )
    })
    return 'time out'
  },
})
try {
  await generateText({
    model,
    prompt: 'cancel',
    tools: { lookup: waitTool },
    stopWhen: stepCountIs(4),
    maxRetries: 0,
    abortSignal: ctrl.signal,
  })
} catch (e) {
  aborted = e.name === 'AbortError'
}
console.log(JSON.stringify({ concurrent, aborted, stopped }))
