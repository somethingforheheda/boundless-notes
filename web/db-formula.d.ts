export function pageReference(id: string, name: string): any
export const functionNames: string[]
export function compileFormula(rawSource: string): (...args: any[]) => any
export function compileFormulaAstOnly(rawSource: string): (...args: any[]) => any
export function executeBytecode(program: any, readProp: (idx: number) => any, budget: { left: number }): any
export function parseFormulaAst(rawSource: string): { tokens: any[]; ast: any }
export function tokenizeFormula(rawSource: string): any[]
export function analyzeFormula(rawSource: string, ...args: any[]): any
export const functionCatalog: any[]
export function getFunctionMeta(name: string): any
export function registerFormulaFunction(...args: any[]): void
export function getFormulaGraph(db: any): any
export function getCachedComputed(...args: any[]): any
export function setCachedComputed(...args: any[]): void
export function invalidateFormulaRecord(...args: any[]): any
export function invalidateFormulaDatabase(db?: any): void
export function invalidateCrossDatabaseDependents(...args: any[]): any
export function inspectFormulaCaret(source: string, caretPos: number): any
export function getCompiledMeta(rawSource: string): any
export const FormulaDependencyGraph: any
