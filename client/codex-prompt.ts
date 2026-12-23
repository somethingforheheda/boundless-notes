export type CodexTarget = 'desktop' | 'cli'

// The same server URL can have distinct OAuth stores in the app and the terminal.
// Use the configured site origin, never an account, a share URL or a credential.
export function codexPrompt(target: CodexTarget, endpoint: string) {
  const url = new URL(endpoint)
  if (
    url.pathname !== '/mcp' ||
    !['https:', 'http:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw new Error('请检查 MCP 服务地址')
  const desktop = target === 'desktop'
  const client = desktop ? 'Codex 桌面端（含 ChatGPT 中的 Codex）' : 'Codex 命令行（CLI）'
  const store = desktop
    ? '优先用桌面应用自己的 MCP 登录入口。若需借助终端，优先用应用自带的 Codex，先确认版本和凭据存储。在使用 secrets 的桌面版上，检查、登录和验证都要为本次进程指定 --enable secret_auth_storage。不要先用默认 CLI 登录，也不要永久修改全局存储设置。若无法确定存储方式，请引导我从桌面应用登录。'
    : '使用我日常终端中的 Codex CLI、当前 CODEX_HOME 和原有凭据存储。检查、登录和验证都用同一环境。无需给桌面应用另做授权。'
  return [
    `请在这台电脑上帮我为${client}配置无界笔记的全局 MCP，并实际验证连接。`,
    `服务名为 boundless，使用 Streamable HTTP 和 OAuth，站点为 ${url.origin} ，请在站点根地址后拼接 /mcp 作为服务地址。`,
    store,
    '先检查目标环境的配置。同一地址已有连接就复用，包括旧名 boundless-remote。同名却指向其他地址或旧版桥接时，先问我再替换。缺少连接时，直接在全局 config.toml 中添加 [mcp_servers.boundless] 及其 url，保留其他设置。不要再执行会自动触发登录的添加命令。',
    '配置后在目标环境的新会话中检查工具列表并调用 workspace_info。能读取就报告可用工具并结束，不再授权。仅在明确未登录或授权失效时发起一次 OAuth，让我在浏览器选择权限并确认。已有登录流程就等待完成，不重复发起。遇到网络或权限错误请报告原因，不要反复登录。',
    '授权后用同一环境的新会话复查 workspace_info 和工具列表，告诉我能否读取和新建页面。不要改动笔记，不要索取、复制或输出密码、令牌和授权链接。',
  ].join('\n\n')
}
