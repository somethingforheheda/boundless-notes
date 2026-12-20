# 部署和恢复

[项目首页](../README.md) · [使用指南](guide.md) · [安全说明](../SECURITY.md)

个人使用可以只部署私有服务。只想提供一个人人可打开的网页时，可以发布单文件浏览器版。两种服务的笔记互相独立。

## 1. 本地运行与 SSH 访问

Python 需要包含 SQLite、HTTP 服务和压缩模块。用以下命令检查。

```sh
python3 -c "import sqlite3, http.server, gzip; print(sqlite3.sqlite_version)"
python3 -B server.py private --port 18644 --data ./data
```

私有服务固定监听 `127.0.0.1`。在相同电脑上打开 [私有入口](http://127.0.0.1:18644/)。第一次打开会写入示例工作区。`data/notebook.sqlite3` 保存笔记、版本和附件索引。图片放在 `data/images/`，视频放在 `data/videos/`，音频及其他文件放在 `data/files/`。中断的分片上传暂存在 `data/uploads/`。请将这些子目录放在同一个支持硬链接的本地文件系统中。

从另一台电脑使用时，在这台电脑运行下方命令。用服务器的 SSH 别名或 `用户@地址` 替换 `user@your-server`。

```sh
ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:18644:127.0.0.1:18644 user@your-server
```

如果本机端口已占用，可以把第一个 `18644` 换成 `19644`，然后访问 [本机 19644](http://127.0.0.1:19644/)。对应的 AI 客户端命令为 `python3 -B boundless.py --port 19644 info`。

macOS 和 Linux 还可运行下面的辅助程序。它使用已有 SSH 权限和受信任主机记录，连接成功后返回网址。`--open` 允许它打开浏览器。连接信息只保存在本项目的 `.local` 目录里。

```sh
python3 -B ops/tunnel.py user@your-server --open --reconnect
python3 -B ops/tunnel.py user@your-server --stop
```

以上两行分别用于打开和断开连接。平时只运行第一行。可选的 `--reconnect` 会在本机启动一个仅管理这次 SSH 转发的进程。连接意外退出后最多重试 12 次，间隔逐步延长到 60 秒。`--stop` 会取消重试。电脑重新启动或重试耗尽后，请重新运行第一行。使用普通 SSH 命令时需要自行恢复连接。

## 2. 单文件网页

```sh
python3 -B ops/standalone.py
```

发布 `dist/boundless.html` 即可。建议托管到支持 HTTPS 的静态站点。网页通过浏览器本地数据库保存笔记。单文件仅包含程序，转交该文件不会一起转交笔记。浏览器对直接打开 `file://` 的存储权限有差异，长期使用建议固定域名并定期导出。

如果要使用内置的静态服务，在项目根目录执行以下命令。

```sh
python3 -B server.py browser --port 18643
```

默认仅本机可用。如需让外部访问静态网页，可在适合的网络环境下为此命令添加 `--public-bind 0.0.0.0`。此参数只作用于 `browser` 模式。内置服务使用 HTTP，适合个人和小规模使用。面向公网长期提供程序时，可以将单文件交给带 HTTPS 的静态服务。Python 的 [http.server 说明](https://docs.python.org/3/library/http.server.html)介绍了内置实现的适用范围。

## 3. Linux 独立目录部署

`ops/deploy.py` 适用于已有 SSH、Python 3、systemd 和 `nobody` 账户的 Linux 服务器。部署账户需要在 `/opt/boundless-notes` 下创建文件并启动该项目服务的权限。脚本不会自动获取密码或创建新用户。

```sh
python3 -B ops/deploy.py user@your-server --mode private
```

- 默认 `private` 只启动本机回环地址的私有服务。
- `browser` 只启动监听所有 IPv4 地址的静态浏览器服务。
- `both` 同时运行两个进程。只有静态服务对外监听。

脚本将白名单文件打包，在远端校验摘要，并将版本解压到独立发布目录。首次部署时，目标目录必须为空或尚未创建。后续只接受带本项目标记的目录。两个服务使用固定名称。发现同名的其他服务或端口冲突时，脚本会停止。

```text
/opt/boundless-notes/
  .boundless-project
  current -> releases/<版本摘要>
  releases/
    <版本摘要>/
  data/
    notebook.sqlite3
    images/
    videos/
    files/
    uploads/
    backups/
```

工作区与发布目录分开。重新发布不会覆盖现有的笔记数据库。更新上线失败时，部署程序会尝试切回上一版。旧版本目录会保留，便于回退。应用使用现有的低权限用户运行。

在服务器上进入 `/opt/boundless-notes` 后，可按已选择的模式查看状态、启动或停止服务。没有部署浏览器版时将 `both` 换成 `private`。

```sh
cd /opt/boundless-notes
python3 -B current/ops/linux.py status both
python3 -B current/ops/linux.py start both
python3 -B current/ops/linux.py stop both
```

部署助手使用 [systemd-run 临时服务](https://www.freedesktop.org/software/systemd/man/latest/systemd-run.html)。SSH 断开后进程继续运行，进程故障时由 systemd 尝试重启。临时服务定义不会跨主机重启保留。主机重启后重新执行上面的 `start`，或在本机使用 `python3 -B ops/tunnel.py user@your-server --ensure both --open`。仅部署私有服务时使用 `--ensure private`。

## 4. 可选的常驻部署

管理员可以自行选择以下方案。同一端口只运行一套服务。

### Linux Docker Compose

需要现有 Docker 和 Compose。首次构建会使用官方 Python 基础镜像。如有依赖安装或镜像拉取限制，先按运行环境的要求取得授权。

```sh
docker compose config --quiet
docker compose up -d --build private
docker compose ps
```

私有容器使用 Linux [主机网络](https://docs.docker.com/engine/network/drivers/host/)，应用进程固定绑定主机的回环地址。数据库位于命名卷 `notebook`。应用以 UID 65534 运行。Compose 管理的进程使用 `restart: unless-stopped`。

需要附加静态浏览器入口时执行 `docker compose --profile browser up -d --build`。该入口默认映射到 `127.0.0.1:18643`。部署者可以显式设置 `INK_BROWSER_BIND` 和 `INK_BROWSER_PORT`。升级时请确认 Compose 项目名和卷名称。更换项目名时，请通过 `-p` 指定原项目名，或显式挂载原有的 `notebook` 卷，备份后再做存储变更。

### systemd 服务示例

`ops/boundless-private.service` 和 `ops/boundless-browser.service` 是供主机管理员审阅的模板。默认假设源码直接位于 `/opt/boundless-notes`，私有服务需要可写的 `data` 子目录。使用版本化发布目录时，先把执行路径改为 `/opt/boundless-notes/current/server.py`。模板只用于手动配置的长期部署，`ops/deploy.py` 不会安装它们。

### 让第 3 节的私有服务开机自启

适用于已经用 `ops/deploy.py` 部署到 `/opt/boundless-notes` 的服务器。部署脚本只上传运行文件，请从本地克隆的源码中取出 [systemd 模板](../ops/boundless-notes-private.service)。不要把整份源码或笔记备份放进系统配置目录。

1. 先核对服务器上的 `current/server.py`、`data/`、Python 路径和服务用户。确认运行用户能读写自己的数据目录。保留模板中的 `Description` 和 `WorkingDirectory`，部署脚本用它们识别服务。
2. 有域名时把模板中的 `notes.example.com` 替换为实际主机名，按第 7 节配置 HTTPS。只使用 SSH 时，从 `ExecStart` 移除 `--web-host notes.example.com --web-port 18645`，保留其余参数。
3. 在服务器执行 `systemctl show boundless-notes-private.service -p FragmentPath -p WorkingDirectory -p Description`。若已有正式服务，先核对并备份配置，复用原服务。若是本项目的临时服务，先在项目目录执行 `python3 -B current/ops/linux.py stop private`。遇到其他服务占用同名或同端口时停止操作。
4. 经授权后，将调整好的模板安装到 `/etc/systemd/system/boundless-notes-private.service`。在服务器上以有相应权限的账户执行以下命令。已经运行的正式服务如变更了启动参数，还需重启该服务。

```sh
cd /opt/boundless-notes
systemctl daemon-reload
systemctl enable --now boundless-notes-private.service
systemctl is-enabled boundless-notes-private.service
systemctl is-active boundless-notes-private.service
python3 -B current/ops/linux.py status private
```

确认结果包含 `enabled`、`active` 和 `"healthy": true`。在自己的电脑上执行下面的命令，将 `user@your-server` 替换为已有 SSH 目标。保持转发窗口打开。

```sh
ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:18644:127.0.0.1:18644 user@your-server
```

只使用 SSH 时打开[私有工作区](http://127.0.0.1:18644/)。启用 HTTPS 时从[首次设置页](http://127.0.0.1:18644/setup)设置密码。确认能通过域名登录后，浏览器日常使用就可以断开 SSH 转发。

## 5. 容量和配置

| 环境变量 | 默认值 | 作用 |
| --- | --- | --- |
| `INK_MAX_FILE_BYTES` | `0` | 单个文件大小。0 表示不设应用层单文件上限 |
| `INK_MAX_WORKSPACE_BYTES` | `67108864` | 笔记与数据库元数据请求上限，不包含附件。0 表示取消该保护值 |
| `INK_DISK_RESERVE_BYTES` | `134217728` | 上传时保留的磁盘余量 |
| `BOUNDLESS_PORT` | `18644` | CLI 和 MCP 客户端连接的本机私有端口 |

这些变量由应用进程读取。手动运行时可以先设置环境变量。Compose 文件也提供相应设置。临时服务助手按默认值启动。

附件以内容的 SHA-256 摘要命名并去重。笔记保留原始文件名。索引 `assets.path` 记录相对路径。扩展名根据文件类型确定，未知格式使用 `.bin`。请勿直接重命名或修改文件。视频播放器支持 HTTP Range 分段读取。大于 4 MiB 的文件在受支持的私有网页中分成 4 MiB 的片段上传，重新选择相同文件时会查询进度。服务器检查剩余空间，校验完成后用硬链接将文件放入目标目录，提交索引后移除临时文件名。七天以上的未完成片段会在后续新上传时清理。

删除媒体块不会立即抹掉服务器存储中的二进制文件。历史版本和其他页面可能仍引用它。每次导出的 `.ink` 只包含当前工作区引用的附件。长期大量使用媒体时，可通过验证后的 `.ink` 在新目录恢复一份精简副本。确认副本可用后再决定旧库的保留方式。

## 6. 备份、验证、恢复

### 从 1.0.x 升级到分目录存储

1. 保留原程序和独立备份。确认没有正在写入的客户端或上传，暂停私有服务。使用部署助手时，先用 `ops/deploy.py 主机 --mode both --stage-only` 仅上传新代码。旧库直接启动新版会被拒绝。
2. 用服务原有的运行用户执行新版脚本。传入旧数据目录时会一并复制并校验未完成的 `.part`。传入旧版单个 SQLite 备份时只转换已入库数据。目标目录必须尚不存在。

```sh
python3 -B ops/backup.py restore ./data ./recovered
python3 -B server.py private --port 18648 --data ./recovered
```

3. 检查返回的版本数、附件数、总字节数、续传文件数。打开[恢复检查入口](http://127.0.0.1:18648/)核对页面、历史与视频。工具会检查所有历史引用、文件大小和 SHA-256，只在新副本中移除旧分块表。请为数据库副本、校验和压缩预留空间。
4. 停止检查服务。确认旧库没有新增写入后，把旧 `data` 目录改名保留，再把 `recovered` 改名为 `data`。使用新版程序启动。版本化部署时，步骤 2 中的脚本路径须加上 `releases/<新版本摘要>/` 前缀。目录切换完成后再次运行部署助手，去掉 `--stage-only`。需要回退时先保留切换后的新数据，再配对恢复旧程序和旧目录。

### 便携备份

在左下角工作区菜单导出 `.ink`。它包含当前页面、回收站、数据库、视图与已上传的附件。外部嵌入只保存链接。很大的工作区可以在服务端流式导出。

```sh
python3 -B ops/backup.py export --data ./data workspace.ink
python3 -B ops/backup.py check workspace.ink
python3 -B ops/backup.py restore workspace.ink recovered
python3 -B server.py private --port 18648 --data recovered
```

最后一条命令启动独立恢复副本。打开 [恢复检查入口](http://127.0.0.1:18648/) 核对页面与媒体。`restore` 拒绝写入已存在的目录。`.ink` 不含旧版本。

### 连同历史版本完整复制

```sh
python3 -B server.py backup --data ./data
```

命令在 `data/backups/` 下创建以时间命名的目录。目录中有在线备份的 SQLite 数据库、历史和全部已入库附件的独立副本。工具会校验每个附件。快照不包含未完成上传或以前的备份。请将整个输出目录复制到独立存储。执行 `python3 -B ops/backup.py restore data/backups/时间目录 recovered-full` 恢复，路径换成实际目录。单独复制新版 SQLite 文件会缺少附件，也可能漏掉 WAL 日志里的最新更改。

版本化部署的源码在 `current`。请从项目顶层使用 `python3 -B current/server.py backup --data ./data`，或 `python3 -B current/ops/backup.py export --data ./data workspace.ink`。服务端备份与导出的文件均包含笔记内容，请妥善保存。

### 版本保留

服务端在例行压缩时保留最近 64 次写入，并尽量保留近一周每小时、近一个月每天的一个版本。浏览器版按单份数据量保留最近 4 到 48 个版本。历史版本与当前数据保存在同一设备上，另存备份可以防止整个存储丢失。


## 7. 从其他设备直接访问私有笔记

将域名的 A 记录指向服务器。给该域名签发证书并配置自动续期。如果已经按第 4 节配置了带域名的常驻服务，跳过下面的启动命令。手动运行时，在源码目录使用下面的命令同时提供本机与受保护的网页入口。把示例域名改为你的实际域名。

```sh
python3 -B server.py private --data ./data --web-host notes.example.com --web-port 18645
```

1. 在可信主机或首次 SSH 本地转发中打开[初始设置页](http://127.0.0.1:18644/setup)，设置至少 12 个字符的独立密码。首次设置后此表单关闭。公网不能设置密码。
2. 参考 [Nginx 站点模板](../ops/boundless-nginx.conf.example)。替换域名、证书路径和验证目录。代理仅指向 `127.0.0.1:18645`。保留浏览器原始 Origin，传递固定 Host 和 HTTPS 协议。禁止将 18644 直接暴露到公网。
3. 检查配置再平滑重载。未登录时，访问 `/api/state` 和附件应得到 401，公网 `/setup` 应得到 404。通过域名打开登录页并验证保存和退出。无需在使用笔记的设备上启动 SSH。
4. 版本化部署可用 [开机启动模板](../ops/boundless-notes-private.service)。替换域名并核对运行用户和数据目录。已有临时同名服务时先停止该项目的临时私有服务，再启用正式单元。

密码验证信息和登录会话在 `data/web-access.sqlite3`。笔记快照和导出包不包含此文件。普通会话最多 12 小时，勾选保持登录后最多 30 天。可在左下角工作区菜单退出。遗忘密码时，管理员应先关闭公网代理并停止无界笔记服务，将访问数据库单独移至私密备份位置。保留 `notebook.sqlite3` 和附件目录。重启后从私有入口重新设置，再恢复代理。旧会话随访问库的更换而失效。

