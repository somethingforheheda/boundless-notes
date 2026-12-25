declare module '*.js'
declare module 'playwright-core'
declare module 'ai'
declare module '@ai-sdk/openai'
declare module '@ai-sdk/openai-compatible'
declare module 'zod'

interface Window {
  __E2E__?: any
  __BOUNDLESS__?: any
  __BENCH_LONGTASKS__?: any
  runRenderPrototypes?: (...args: any[]) => any
  runQueryPrototypes?: (...args: any[]) => any
  copiedPrompt?: string
}

interface Performance {
  memory?: {
    usedJSHeapSize: number
    totalJSHeapSize: number
    jsHeapSizeLimit: number
  }
}
