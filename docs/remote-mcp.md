# 用 Codex 或其他 AI 客户端连接无界笔记

团队版提供两种连接方式。日常使用可选择远程 MCP，在浏览器里登录自己的无界笔记账号并确认授权。已有本机脚本或 SSH 工作流可以继续使用个人令牌和 [本地工具桥](agents.md)。

工作区所有者、管理员和正式成员可以授权。页面访客和匿名游客不能建立 MCP 连接。每个人单独登录，每台设备单独授权。共享客户端的凭据会让使用者以同一个笔记账号操作，建议为不同使用者分开配置。

## 在 Codex 中连接

1. 登录无界笔记，打开 **设置与成员 → MCP**，复制站点的远程 MCP 地址。示例中的 `notes.example.com` 代表你的部署域名。
2. 在使用 Codex 的电脑上运行以下命令。若已有同名的本地工具桥，可换个名字，比如 `boundless_web`，并在后续命令中沿用新名字。

```sh
codex mcp add boundless-remote --url https://notes.example.com/mcp
codex mcp login boundless-remote
```

也可以在 Codex 的 `config.toml` 中手动添加下面的配置，保存后只运行登录命令。两种配置方式任选其一。

```toml
[mcp_servers.boundless-remote]
url = "https://notes.example.com/mcp"
```

3. 在浏览器里核对当前笔记账号、应用名称和回调地址。应用名称由客户端自行填写。只有在自己发起了这次登录且认得回调地址时才继续。Codex 可能用带随机端口的 `127.0.0.1` 或 `localhost` 接收结果。
4. 首次试用可只选一个示例页面，保留默认的读取、搜索权限。确认后返回 Codex，按客户端提示重新打开会话。

可以先向 Codex 发送一句话验证。

> 用 boundless-remote 找到我刚授权的示例页面，告诉我页面标题和第一段内容。不要修改笔记。

在没有浏览器的终端上，可使用支持该参数的 Codex CLI 运行 `codex mcp login boundless-remote --no-browser`。按提示在同一个浏览器窗口完成登录和授权，将回调地址只粘贴回启动登录的终端。不要把授权链接、回调地址或令牌发送给别人。

## 在其他客户端连接

选择远程 MCP 或 Streamable HTTP，填入同一个 `https://notes.example.com/mcp`，选择 OAuth。客户端需要支持授权服务器发现、动态客户端注册、授权码流程及 PKCE S256。服务使用公开客户端，无需填写客户端密钥。云端客户端需要能从其所在网络访问站点。只支持本地 stdio 的客户端可使用下方的个人令牌方案。

## 选哪些笔记和操作

每次调用都会检查账号当前的权限、连接授权和笔记的 AI 限制。把一个页面分享给别人不会同时分享自己的 MCP 凭据。外部客户端可能会把读取的笔记发送给自己的模型服务，授权前请考虑这些内容能否交给该客户端处理。

- **范围** 可以选特定页面、数据库或账号有权访问的全部内容。开启包含子页后，请留意子页面和页内数据库也可能进入范围。只选数据库时，可读取获准查看的记录，其所在页面的其他正文不会随之开放。
- **操作** 读取和搜索是默认选择。需要时再增加创建、修改、删除或上传。向已有页面追加文字需要修改权限。批量调用逐项检查。即使勾选修改，也不能写入账号只有查看权限的页面。
- **确认** 逐次确认会把修改送到网站等待审批。审核模式可以直接执行低风险修改，删除、批量操作等仍需确认。看到 `pending: true` 时，笔记尚未写入。回到 **设置与成员 → MCP** 查看目标和变更，选择批准或拒绝。审批和撤销均有时间限制，通常为 30 分钟。原文、权限或协作状态发生变化时，请重新读取再提交。
- **管理** 在同一个设置页查看连接和操作记录，按连接缩小范围、收紧权限或撤销。需要扩大授权时，请重新连接。丢失设备时请从网站撤销对应连接，删除本机配置不能代替服务端撤销。

## 本地脚本和个人令牌

在 **设置与成员 → MCP** 创建单独的个人令牌，按需选择范围和权限。令牌只显示一次，有效期 90 天。旧版令牌可能覆盖账号能访问的全部内容，建议检查后替换为限定范围的新令牌并撤销旧令牌。

用客户端的秘密存储向本地进程传入 `BOUNDLESS_TEAM_TOKEN`，并让 `BOUNDLESS_TEAM_PORT` 与本机回环端口、命令中的 `--port` 保持一致。假设本机服务或 SSH 转发监听 `29664`，在源码目录运行以下命令启动 stdio 工具桥。

```sh
BOUNDLESS_TEAM_PORT=29664 python3 boundless.py --port 29664 mcp
```

只把标准输入输出连接到 MCP 客户端。个人令牌用于本地工具桥，远程 `/mcp` 使用 OAuth 访问令牌。不要将个人令牌写进命令历史、仓库、公开配置或模型提示词。模型供应商的 API Key 用于调用模型，不能用来登录笔记。

## 自部署检查清单

先按 [团队版部署说明](team.md) 初始化账号和团队版服务。为外网访问配置独立 HTTPS 域名，启动时传入匹配的站点源地址，例如 `--origin https://notes.example.com`。地址只含协议、域名及必要的端口。保持团队服务监听回环地址，由反向代理提供公网访问。

远程 MCP 默认在受支持的 HTTPS 站点和本机回环环境开启。给团队版服务设置环境变量 `BOUNDLESS_REMOTE_MCP=0` 并重启该服务可以关闭远程入口。关闭入口不会主动删除已授权的连接。需要作废授权时请在网站撤销。

除原有网页、会话和协作路径外，请将下列路径原样转发给团队版应用。

| 路径 | 方法 | 用途 |
| --- | --- | --- |
| `/mcp` | POST，保留 GET 和 DELETE 的应用响应 | 无状态 Streamable HTTP，JSON-RPC 调用 |
| `/.well-known/oauth-protected-resource/mcp`、`/.well-known/oauth-protected-resource` | GET | 发现受保护资源 |
| `/.well-known/oauth-authorization-server` | GET | 发现 OAuth 服务 |
| `/oauth/register` | POST | 动态注册客户端 |
| `/oauth/authorize` | GET | 浏览器登录和授权 |
| `/oauth/token`、`/oauth/revoke` | POST | 换取、刷新或撤销令牌 |

- 代理需保留原始 Host、查询参数、Authorization、MCP-Protocol-Version 和响应的 WWW-Authenticate、Location、Set-Cookie。检查隐藏文件拦截规则是否误拦 `/.well-known/` 下的上述路径。
- 避免将这些端点重定向到站外登录页、改写成网页 HTML 或缓存响应。访问日志不要记录认证请求头、完整授权查询串或请求体。保留浏览器侧同源校验。旧版 `/api/v1/` 和本地命令端口应继续限制在私有网络入口。
- 客户端使用 `mcp` 作用域，资源地址为站点的完整 `/mcp` URL。浏览器授权请求有效期 10 分钟，授权码 90 秒内只能兑换一次。访问令牌最长 1 小时，刷新令牌每次轮换，连接的令牌最长使用 30 天，之后重新登录。重复兑换已使用的凭据可能导致连接失效。
- 客户端回调使用注册的 HTTPS 地址或本机回环 HTTP 地址。原生客户端的回环 HTTP 端口可以变化，主机、路径和查询参数仍需匹配。远程工具支持单次最多 8 MiB 的附件上传，实际还受站点和代理限制。大文件可以使用网页上传。

### 验证与排障

```sh
curl -i https://notes.example.com/mcp
curl -fsS https://notes.example.com/.well-known/oauth-protected-resource/mcp
curl -fsS https://notes.example.com/.well-known/oauth-authorization-server
```

第一个请求没有凭据，预期返回 HTTP 401 和指向资源元数据的 WWW-Authenticate。后两项应返回 JSON，域名与浏览器访问地址一致。

| 现象 | 检查方法 |
| --- | --- |
| Codex 提示找不到服务 | 运行 `codex mcp list` 核对名称和 URL。确认所用版本支持远程 OAuth。 |
| 发现端点返回 404 或 HTML | 核对团队版版本、启用开关、反向代理和站点根路径。 |
| 浏览器显示授权请求失效 | 重新运行登录命令。在发起授权的浏览器里允许站点 Cookie，完整走完流程。 |
| 授权后仍然返回 401 | 在网站检查连接是否过期或已撤销。必要时运行 `codex mcp logout boundless-remote`，再执行登录命令。 |
| 能读取却不能写入 | 检查账号编辑权限、AI 限制、连接授权和待审批列表。多人协作保护生效时，稍后重试。 |
| 找不到某个数据库 | 检查是否仅选了包含链接的页面，按需重新授权实际的数据源。 |

开发者可在安装了 Codex CLI 的本机隔离环境运行 `BOUNDLESS_TEST_CODEX=1 python -m pytest -q tests/team/test_oauth.py`。可选用例使用临时账号与临时文件凭据存储。

协议参考：[MCP 授权规范](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization)、[OAuth 安全最佳实践](https://www.rfc-editor.org/rfc/rfc9700.html)、[原生应用回环回调](https://www.rfc-editor.org/rfc/rfc8252.html#section-7.3)。
