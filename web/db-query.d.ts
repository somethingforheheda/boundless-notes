export function queryDatabase(...args: any[]): any[]
export function groupRows(...args: any[]): any[]
export function groupRowsNested(...args: any[]): any[]
export function aggregateValues(...args: any[]): any
export function evaluateFilterMatch(...args: any[]): boolean
export function getTableIndex(db: any): any
export function invalidateDatabaseIndex(db?: any): void
export function invalidateRecordIndex(...args: any[]): any
export const QuerySession: any
export const UNARY_FILTERS: readonly string[]
export function isEmptyValue(v: unknown): boolean
export function stringifyValue(v: unknown): string
export function extractDayRange(v: unknown): [string, string]
export function localDayKey(date?: any): string
export function shiftDaysKey(n: number, base?: any): string
