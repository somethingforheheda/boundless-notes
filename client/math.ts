import { renderToString } from 'katex'

// Emit only native MathML. Do not allow links, custom HTML or remote image loading.
export function renderFormula(formula: string) {
  if (!formula.trim() || formula.length > 2048) throw Error('公式长度需要在 1 到 2048 字符之间')
  return renderToString(formula, {
    output: 'mathml',
    trust: false,
    strict: 'error',
    throwOnError: true,
    maxSize: 12,
    maxExpand: 250,
    displayMode: false,
  })
}
