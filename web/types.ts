export type Dict<T = any> = Record<string, T>

export interface MediaRef {
  asset?: string
  url?: string
  name?: string
  mime?: string
  size?: number
  width?: number
  height?: number
  poster?: string
}

export interface Block {
  id: string
  type: string
  html?: string
  depth?: number
  checked?: boolean
  closed?: boolean
  emoji?: string
  color?: string
  language?: string
  page?: string
  db?: string
  linked?: boolean
  views?: View[]
  url?: string
  name?: string
  caption?: string
  media?: MediaRef
  header?: boolean
  cells?: string[][]
  merges?: Dict
  widths?: number[]
  columns?: Block[][]
  columnWidths?: number[]
  [key: string]: any
}

export interface ColumnOption {
  name: string
  color: string
}

export interface Column {
  id: string
  type: string
  name: string
  width?: number
  options?: ColumnOption[]
  format?: string
  formula?: string
  target?: string
  reverse?: string
  relation?: string
  prop?: string
  agg?: string
  prefix?: string
  [key: string]: any
}

export interface View {
  id: string
  name: string
  layout: string
  filters?: any[]
  sorts?: any[]
  hidden?: string[]
  widths?: Record<string, number>
  wrap?: Record<string, boolean>
  calc?: Record<string, string>
  group?: string
  date?: string
  start?: string
  end?: string
  cover?: string
  cardSize?: string
  frozen?: number
  order?: string[]
  [key: string]: any
}

export interface Database {
  id: string
  page: string
  title: string
  columns: Column[]
  order: string[]
  seq: number
  templates: string[]
  trash?: number
  removed?: { block: Block; index: number; rows: string[] }
  locked?: boolean
  subitems?: boolean
  [key: string]: any
}

export interface Page {
  id: string
  title: string
  parent: string | null
  blocks: Block[]
  props: Dict
  icon?: string
  cover?: any
  full?: boolean
  small?: boolean
  font?: string
  database?: boolean
  locked?: boolean
  template?: boolean
  db?: string
  num?: number
  trash?: number
  removedAt?: number
  created: number
  updated: number
  comments?: any[]
  [key: string]: any
}

export interface NotebookDoc {
  schema: number
  name: string
  home: string | null
  favorites: string[]
  pages: Record<string, Page>
  dbs: Record<string, Database>
  [key: string]: any
}

declare global {
  interface Window {
    boundlessPath?: string
    boundlessActor?: string
    boundlessPref?: string
    boundlessName?: (id: string) => string
    showSaveFilePicker?: (opts?: any) => Promise<any>
  }
}

export interface AppState {
  doc: NotebookDoc | null
  store: any
  team?: any
  editSerial: number
  rev: number
  base: NotebookDoc | null
  pageId: string | null
  peekId: string | null
  peekMode: string
  peekFrom: any
  expanded: any
  render: (...args: any[]) => any
  navigate: (...args: any[]) => any
  openRow: (...args: any[]) => any
  newPage: (...args: any[]) => any
  search: (...args: any[]) => any
  emoji: (...args: any[]) => any
  media: (...args: any[]) => any
  export: (...args: any[]) => any
  status: string
  error?: string
  disconnected?: boolean
  query: Record<string, any>
  rows: Map<string, any>
  cell: any
  drag: any
  month: Record<string, any>
  limits: Record<string, any>
  showFilters: Map<string, any>
  collapsed: Set<string>
  pageLocked: boolean
  [key: string]: any
}
