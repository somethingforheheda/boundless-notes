export type Data = Record<string, any>
export type IDMap<T> = Record<string, T>
export type Person = {
  portrait?: string
  id: string
  name: string
  kind: string
  username?: string
  disabled?: boolean
}
export type Space = {
  id: string
  name: string
  role: number
  kind: string
  visibility: string
  default_role: number
  owner: string
  admin: boolean
  users: IDMap<number>
  requests: string[]
  requested: boolean
}
export type Block = Data & { id: string; type: string; html: string }
export type Page = Data & { id: string; title: string; blocks: Block[]; props: Data }
export type Notebook = {
  schema: number
  pages: IDMap<Page>
  dbs: IDMap<Data>
  name: string
  home: string | null
  favorites: string[]
}
export type Version = { pages: IDMap<number>; dbs: IDMap<number> }
export type WorkspaceSummary = {
  id: string
  name: string
  icon?: string
  kind?: string
  members: number
  isPrimary: boolean
  current?: boolean
  url: string
}
export type State = {
  user: Person
  workspace?: WorkspaceSummary
  workspaces?: WorkspaceSummary[]
  roles: IDMap<number>
  aiBlocked: IDMap<boolean>
  records: IDMap<boolean>
  dbRoles: IDMap<number>
  owners: IDMap<boolean>
  rules: IDMap<Data>
  schemaLocked: IDMap<boolean>
  readOnly: IDMap<string[]>
  areas: IDMap<string>
  outgoing?: IDMap<boolean>
  published?: IDMap<number>
  upcoming?: {pid: string; due: number; msg: string}[]
  people: Person[]
  spaces: Space[]
  inbox: Data[]
  notifyPrefs?: Record<string, boolean>
  upload: boolean
  public: boolean
  canCreate: boolean
  share: null | { records: boolean; children: boolean }
}
export type Snapshot = State & {
  doc: Notebook
  versions: Version
  rev: number
  access: number
  full: boolean
}
export class Issue extends Error {
  constructor(
    public status: number,
    message: string,
    public data: Data = {},
  ) {
    super(message)
  }
}
export const workspaceBase = location.pathname.match(/^\/w\/[\w-]+/)?.[0] || ''
export const shareBase = location.pathname.match(/^(?:\/w\/[\w-]+)?(\/s\/[\w-]+)/)?.[1] || ''
export const base = workspaceBase + shareBase
export const isPublicPath = Boolean(shareBase)
export const config: Data = {}
export function headers() {
  const result: Record<string, string> = { 'Content-Type': 'application/json', 'X-Boundless': '1' }
  if (config.actor) result['X-Actor'] = config.actor.id
  return result
}
export async function receive(response: Response) {
  if (!response.ok) {
    const data = await response.json().catch(() => ({}))
    if (
      config.actor &&
      (response.status === 401 || (isPublicPath && response.status === 410)) &&
      data.error !== '账号或密码不正确'
    )
      expire(data.error)
    throw new Issue(response.status, data.message || data.error || '请求未完成，请重试', data)
  }
  return response
}
let expired = false
export function expire(message = '登录已过期或分享已结束') {
  if (expired) return
  expired = true
  document.body.replaceChildren()
  document.title = '无界笔记'
  const main = document.createElement('div')
  main.className = 'bl-gate'
  const action = document.createElement('button')
  action.className = 'btn border'
  action.textContent = '重新打开'
  action.onclick = () => location.reload()
  main.append(message, action)
  document.body.append(main)
  window.dispatchEvent(new Event('bl:end'))
}
export async function send<T = Data>(
  action: string,
  body: Data = {},
  endpoint = '/api/team',
  signal?: AbortSignal,
): Promise<T> {
  const result = await fetch(base + endpoint, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify({ ...body, action }),
    signal,
  })
  return (await receive(result)).json()
}
export const ai = <T = Data>(action: string, data: Data = {}, signal?: AbortSignal) =>
  send<T>(action, data, '/api/ai', signal)

// Inline AI results use the regular editor commit path. Check live presence
// before mutating the editor, then check again on the server at commit time.
export async function checkAiWrite(...pages: string[]) {
  await ai('check-ai-write', { pages: [...new Set(pages)] })
}
