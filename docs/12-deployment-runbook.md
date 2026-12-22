# 12. 部署实操：命令、日常运维与裸机信息采集

**状态**：v1.2 ｜ **更新日期**：2026-12-22 ｜ **当前部署机**：`linux-openan-0002`（`192.168.1.155`，登录用户 `h00971836`，仓库 `/home/h00971836/openan-operation-insights`）
**关联文档**：[10-deployment-plan.md](./10-deployment-plan.md)（**部署方案**：机器角色、写入规则、部署形态与调度、数据风险与备份）、[11-commands.md](./11-commands.md)（全部 npm 命令）、[08-lan-deployment-guide.md](./08-lan-deployment-guide.md)（**已废除**，仅作原理 / 排障参考）
**本文档用途**：只回答**「怎么敲」**——① 部署机上的可复制命令（§2）；② 日常运维、**现有部署机 `data/` 出库的一次性迁移（§3.0）**与数据恢复（§3）；③ 拿到一台新裸机后第一步的只读信息采集（§4）。**规则与理由一律在 `10`**，本文不重复论证。

> ⚠️ **前置阅读**：`data/` **整体不入 git**，部署机是唯一写入者（`10` §2）。因此 §2.2 clone 之后**仓库里没有 `data/`**，必须按 §2.5 初始化；§3.1 的 `git pull` 不会碰数据。

---

## 目录

1. [本机事实与预检](#1-本机事实与预检)
2. [部署步骤](#2-部署步骤)
3. [日常运维](#3-日常运维)
4. [拿到裸机后的信息采集清单](#4-拿到裸机后的信息采集清单)
5. [版本记录](#5-版本记录)

---

## 1. 本机事实与预检

### 1.1 本机实测事实（linux-openan-0002）

| 项 | 实测值 | 对部署的影响 |
| --- | --- | --- |
| 系统 | Debian 12 bookworm / x86_64 / glibc 2.36 / systemd 252 | 与 08 文档假设一致 |
| 资源 | 4 vCPU / 7.4G 内存 / 200G 磁盘（/ 用 2%） | 远超最低规格 |
| node | 原装 v18.20.4、**无 npm** → 已换装 Node 20 LTS | 仓库 `engines: node >= 20`，18 不达标 |
| nginx | 1.22.1 已安装且运行中；标准 Debian 布局（`sites-enabled` 存在）；80 被默认站点占用 | 不用装；部署时删 `sites-enabled/default` 软链 |
| 防火墙 | ufw / firewalld / nft / iptables 全无，unit 全 inactive | 整步跳过，**不要装防火墙** |
| 网络 | DHCP 获取 192.168.1.155/24（**未做保留**） | 部署不阻塞；重启后 IP 可能变 |
| 代理 | 全机走 `http://172.16.0.134:32081`（`/etc/profile.d/proxy.sh`） | apt 需单独配代理；npm/git 自动用 shell 环境变量 |
| 直连出网 | `curl --noproxy '*' https://api.github.com` → **200** | 采集器零改动；systemd unit 不需要代理变量 |
| Confluence | 真实地址待补，连通性未验 | 拿到地址后先 curl 探活再填 `.env` |
| `data/` 体积 | 开发机实测 **0.61 MB / 18 个文件**（其中 `source/confluence` 抽取快照 0.17 MB / 4 个） | 每日全量 `tar` 备份成本可忽略，14 份约 10 MB |

### 1.2 代码前置

`HOST` 环境变量支持（`main.ts` / `configuration.ts` / `env.validation.ts` / `.env.example` 共 4 文件）需先 commit + push，否则 VM clone 的代码不认 `HOST`（未识别变量被静默忽略，照旧绑 `0.0.0.0`，功能不受影响但 3000 端口局域网裸露）。

### 1.3 登录方式（一次性配好，之后免密）

**不需要为部署机单独生成密钥**——SSH 密钥是一对：私钥（`~/.ssh/id_ed25519*`，**永不离开本机**）+ 公钥（`.pub`，可公开）。登录时服务器用 `authorized_keys` 里的公钥出题、客户端用私钥签名，所以只要把**任意一把现有公钥**追加到部署机的 `authorized_keys` 即可；同一把公钥同时登记在 GitHub 和部署机上互不影响。

**顺序很重要：先写 config，再用别名连接**——别名块里的 `StrictHostKeyChecking accept-new` 会自动接受首次连接的主机指纹；直接用 IP 连会弹出 `Are you sure you want to continue connecting (yes/no)?`，**没答 `yes` 就会 `Host key verification failed`，命令根本没执行**（公钥没装上）。

```text
# 1. 追加到 C:\Users\h00971836\.ssh\config（与已有的 sit-vm 块并列）
Host openan-kanban-deploy-vm
    HostName 192.168.1.155
    User h00971836
    IdentityFile ~/.ssh/id_ed25519_sit
    IdentitiesOnly yes
    StrictHostKeyChecking accept-new
    ConnectTimeout 10
```

```powershell
# 2. 把现有公钥装到部署机（只有这一步要输一次密码；首次连接会提示指纹，答 yes）
type $env:USERPROFILE\.ssh\id_ed25519_sit.pub | ssh openan-kanban-deploy-vm "mkdir -p ~/.ssh && chmod 700 ~/.ssh && cat >> ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys"

# 3. 验证（此后不再需要密码）
ssh openan-kanban-deploy-vm "hostname; whoami"
scp -r openan-kanban-deploy-vm:~/openan-operation-insights/data ./data      # 开发机取数据
```

逐段解释第 2 步那条命令：

| 片段 | 作用 |
| --- | --- |
| `type $env:USERPROFILE\.ssh\id_ed25519_sit.pub` | `type` 是 PowerShell 里 `Get-Content` 的别名，把**公钥文件**内容打印出来（一行文本：`ssh-ed25519 AAAA... 注释`）。**公钥可以公开，私钥 `id_ed25519_sit`（无 `.pub`）绝不能外发** |
| `\|` | 管道：把左边输出的这行文本作为**标准输入**喂给右边的 `ssh` |
| `ssh openan-kanban-deploy-vm "..."` | 用别名（= `h00971836@192.168.1.155`）登录部署机并执行引号里的命令；此时还**没有**免密，所以走**密码**认证；ssh 会把管道来的 stdin 转交给远端命令 |
| `mkdir -p ~/.ssh` | 建目录；`-p` = 已存在也不报错 |
| `chmod 700 ~/.ssh` | 目录只允许本人读写进入。**sshd 会拒绝权限过宽的 `~/.ssh`** |
| `cat >> ~/.ssh/authorized_keys` | `cat` 从 stdin 读内容，`>>` **追加**到文件末尾（⚠️ 写成 `>` 是**覆盖**，会清掉里面已有的其它公钥） |
| `chmod 600 ~/.ssh/authorized_keys` | 文件只允许本人读写。权限过宽时 sshd 直接忽略这个文件，表现为「配了公钥还是要输密码」 |

> ⚠️ **别名不是可选项，裸 IP 直连会失败**：这把私钥叫 `id_ed25519_sit`，**不是 ssh 默认会尝试的名字**（默认只试 `id_ed25519` / `id_rsa` / `id_ecdsa` 等）。只有 config 里 `IdentityFile` 指向它的 `Host` 块才会提供这把钥匙，所以 `ssh h00971836@192.168.1.155`（不匹配任何块）会 `Permission denied (publickey,password)`——**这不代表公钥没装上**。想让 IP 也能免密，就再追加一个 `Host 192.168.1.155` 块（同样的 `User` / `IdentityFile` / `IdentitiesOnly`）。
>
> 验证是否真的免密（不会弹密码提示）：`ssh -o BatchMode=yes openan-kanban-deploy-vm "hostname"`。
>
> 为什么不用 `ssh-copy-id`：Windows 自带的 OpenSSH 客户端**没有**这条命令，上面是等价写法。重复执行会追加重复行（无害）；想确认可 `ssh openan-kanban-deploy-vm "grep -c ssh-ed25519 ~/.ssh/authorized_keys"`。
>
> 想先核对主机指纹防中间人：在部署机上跑 `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub`，与客户端首次提示的 `SHA256:...` 比对一致再继续。
>
> 什么时候才该单独生成一把：想让部署机与 GitHub 的凭据**互相隔离**（这把 key 泄露会同时影响两处）、公司要求部署机用独立密钥、或现有私钥带 passphrase 而你不想每次解锁。生成用 `ssh-keygen -t ed25519 -C "openan-kanban-deploy-vm"`，再把新公钥按第 2 步装上去、config 里换 `IdentityFile`。**私钥内容不要贴进任何对话或仓库。**

---

## 2. 部署步骤

> 步骤内不含「执行状态」标记：本篇是**可重复执行的操作手册**，不是进度看板。命令按 `10` §2 的规则裁剪（`data/` 出库、开发机只读）。

### 2.1 换装 Node 20（apt 走代理）

```bash
printf 'Acquire::http::Proxy "http://172.16.0.134:32081";\nAcquire::https::Proxy "http://172.16.0.134:32081";\n' | sudo tee /etc/apt/apt.conf.d/00proxy
sudo apt update
sudo apt remove -y nodejs                      # 先卸 Debian 的 node 18，避免与 NodeSource 冲突
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs
node -v && npm -v                              # 期望 v20.x / npm 10.x
```

### 2.2 拉代码

```bash
cd ~
git clone "https://x-access-token:<GITHUB_TOKEN>@github.com/huang2001junjie-rgb/openan-operation-insights.git"
cd openan-operation-insights
git remote set-url origin https://github.com/huang2001junjie-rgb/openan-operation-insights.git   # 清掉 URL 里的 token
```

> ⚠️ **clone 之后仓库里没有 `data/`**（`.gitignore` 整目录忽略）。数据初始化见 §2.5；在此之前启动 API 会看到「数据自检未通过 / 文件缺失」类 WARN，属预期。

### 2.3 配置 `.env`

```bash
cp apps/api/.env.example apps/api/.env
chmod 600 apps/api/.env
nano apps/api/.env
```

```ini
NODE_ENV=production
PORT=3000
HOST=127.0.0.1                                  # 收敛回环，只由本机 nginx 反代访问（依赖 1.2 的 HOST 代码前置）
DATA_DIR=/home/h00971836/openan-operation-insights/data   # 必须绝对路径
CORS_ORIGINS=                                   # 必须留空（同域部署不挂 CORS）
CACHE_TTL_SECONDS=300
LOG_LEVEL=log
ADMIN_TOKEN=<≥8 字符，自定>                     # 留空 = 写接口整体禁用（40301）
GITHUB_TOKEN=<只读 PAT>
GITHUB_ORGS=<从开发机 .env 原样抄>
GITHUB_REPOS=<从开发机 .env 原样抄>
CONFLUENCE_BASE_URL=<真实地址，确认连通后填>
CONFLUENCE_TOKEN=<token>
CONFLUENCE_SPACES=<空间 key，逗号分隔>
```

> `.env` 强制 `chmod 600` 且不入库。**开发机的同名文件三项凭据留空**（`10` §2.3 规则 1）。

### 2.4 装依赖 + 构建

```bash
cd ~/openan-operation-insights
npm ci && npm run build
```

- 预期：`added N packages` + `nest build` 静默通过 + `vite build ✓ built`。
- `warn deprecated` 与 `npm audit` 漏洞告警为预期输出，**禁止** `npm audit fix --force`（会改坏 lock，见 08 文档步骤 1）。

### 2.5 数据初始化

`data/` 不在仓库里，二选一：

**方式 A：从开发机 / 已有环境 `scp` 一份**（保留既有自然人与认领边，**推荐**）

```bash
# 在开发机执行
scp -r data h00971836@192.168.1.155:/home/h00971836/openan-operation-insights/
```

**方式 B：从零采集**（仅当没有可继承的数据时）

```bash
cd ~/openan-operation-insights
npm run collect:wiki:probe -w @openan/api      # Confluence 只读探针，不落盘业务数据
npm run collect:github:check -w @openan/api    # GitHub 连通 + token 校验
npm run collect:github -w @openan/api          # 首次全量 GitHub（无游标即全量）
npm run collect:wiki -w @openan/api            # 首次全量 Confluence（恒全量）
npm run collect:meetings -w @openan/api        # 需先放好 data/source/meetings.xlsx
```

> 方式 B **不会**产出 `persons.json` / `identity-claims.json` / `organizations.json` / `summits.json` / `home.json` 的内容 —— 它们是人工档案，只能人工重建或从别处拷贝。采集器只写自己那几份派生 JSON。

### 2.6 前台手动验证

```bash
cd ~/openan-operation-insights/apps/api
node dist/main.js
```

启动日志必须含：`数据自检通过`、`API 已启动：http://127.0.0.1:3000/api`（显示 127.0.0.1 = HOST 生效；若是 0.0.0.0 说明代码前置未到位）、`数据目录：/home/h00971836/...`。

另开终端验证后 `Ctrl+C`：

```bash
curl -sS http://127.0.0.1:3000/api/home/summary | head -c 150 ; echo   # 期望 {"code":0,...}
```

> 注：响应中的 `externalDeveloperCount` 为接口读时派生字段（ADR-0017），数据文件里本就没有，属正常。

### 2.7 systemd 常驻 API

```bash
pkill -f 'node dist/main.js' ; sleep 1         # 先释放 3000，否则 EADDRINUSE
sudo tee /etc/systemd/system/openan-api.service > /dev/null <<'UNIT'
[Unit]
Description=OpenAN Operation Insights API (NestJS)
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=h00971836
Group=h00971836
WorkingDirectory=/home/h00971836/openan-operation-insights/apps/api
ExecStart=/usr/bin/node dist/main.js
Restart=on-failure
RestartSec=3
KillSignal=SIGINT
StandardOutput=journal
StandardError=journal
SyslogIdentifier=openan-api

[Install]
WantedBy=multi-user.target
UNIT
sudo systemctl daemon-reload
sudo systemctl enable --now openan-api
for i in $(seq 1 20); do curl -s -o /dev/null http://127.0.0.1:3000/api/home/summary && { echo "就绪 ${i}s"; break; }; sleep 1; done
sudo ss -ltnp | grep ':3000'                   # 必须只看到 127.0.0.1:3000
sudo journalctl -u openan-api -n 40 --no-pager
```

### 2.8 发布前端 + nginx 站点

```bash
sudo mkdir -p /var/www/openan
sudo cp -a ~/openan-operation-insights/apps/web/dist/. /var/www/openan/
sudo chown -R www-data:www-data /var/www/openan
sudo chmod -R a+rX /var/www/openan
sudo -u www-data cat /var/www/openan/index.html | head -c 80 ; echo   # 输出 doctype 即通过

sudo tee /etc/nginx/sites-available/openan > /dev/null <<'NGINX'
server {
    listen 80;
    listen [::]:80;
    server_name 192.168.1.155;

    root  /var/www/openan;
    index index.html;

    location /assets/ {
        expires 7d;
        add_header Cache-Control "public";
    }

    location / {
        try_files $uri $uri/ /index.html;
    }

    location /api/ {
        proxy_pass http://127.0.0.1:3000;      # 无尾斜杠 = 前缀原样透传（带尾斜杠会 404）
        proxy_http_version 1.1;
        proxy_set_header Host              $host;
        proxy_set_header X-Real-IP         $remote_addr;
        proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 60s;
    }
}
NGINX
sudo ln -sf /etc/nginx/sites-available/openan /etc/nginx/sites-enabled/openan
sudo rm -f /etc/nginx/sites-enabled/default    # 摘掉默认站点，让出 80
sudo nginx -t && sudo systemctl reload nginx
```

一键重发布脚本（以后改前端只跑它）：

```bash
cat > ~/openan-operation-insights/publish-web.sh <<'SCRIPT'
#!/usr/bin/env bash
set -euo pipefail
REPO=/home/h00971836/openan-operation-insights
cd "$REPO"
npm run build:web
sudo rm -rf /var/www/openan/*
sudo cp -a "$REPO/apps/web/dist/." /var/www/openan/
sudo chown -R www-data:www-data /var/www/openan
echo "已发布到 /var/www/openan"
SCRIPT
chmod +x ~/openan-operation-insights/publish-web.sh
```

### 2.9 采集 timer（GitHub 6h / Confluence 12h）

> 频率与模式的理由见 `10` §3.2；改频率只改 `OnUnitActiveSec`。

```bash
sudo tee /etc/systemd/system/openan-collect-github.service > /dev/null <<'UNIT'
[Unit]
Description=OpenAN GitHub collector (incremental)
[Service]
Type=oneshot
User=h00971836
Group=h00971836
WorkingDirectory=/home/h00971836/openan-operation-insights
ExecStart=/usr/bin/npm run collect:github -w @openan/api
StandardOutput=journal
StandardError=journal
SyslogIdentifier=openan-collect-github
UNIT

sudo tee /etc/systemd/system/openan-collect-github.timer > /dev/null <<'UNIT'
[Unit]
Description=GitHub collector every 6h
[Timer]
OnBootSec=5min
OnUnitActiveSec=6h
Unit=openan-collect-github.service
[Install]
WantedBy=timers.target
UNIT

sudo tee /etc/systemd/system/openan-collect-confluence.service > /dev/null <<'UNIT'
[Unit]
Description=OpenAN Confluence collector (full)
[Service]
Type=oneshot
User=h00971836
Group=h00971836
WorkingDirectory=/home/h00971836/openan-operation-insights
ExecStart=/usr/bin/npm run collect:wiki -w @openan/api
StandardOutput=journal
StandardError=journal
SyslogIdentifier=openan-collect-confluence
UNIT

sudo tee /etc/systemd/system/openan-collect-confluence.timer > /dev/null <<'UNIT'
[Unit]
Description=Confluence collector every 12h
[Timer]
OnBootSec=10min
OnUnitActiveSec=12h
Unit=openan-collect-confluence.service
[Install]
WantedBy=timers.target
UNIT

sudo systemctl daemon-reload
sudo systemctl enable --now openan-collect-github.timer openan-collect-confluence.timer
systemctl list-timers | grep openan
```

### 2.10 备份 timer（每日全量 `tar`，保留 14 份）

> 方案与理由见 `10` §3.3 / §4.1。

```bash
sudo tee /etc/systemd/system/openan-backup-data.service > /dev/null <<'UNIT'
[Unit]
Description=OpenAN data/ 每日全量备份（tar，保留最近 14 份）

[Service]
Type=oneshot
User=h00971836
Group=h00971836
ExecStart=/bin/bash -lc 'set -euo pipefail; B=/home/h00971836/backups; R=/home/h00971836/openan-operation-insights; mkdir -p "$B"; chmod 700 "$B"; F="$B/data-$(date +%%F).tar.gz"; tar czf "$F.tmp" -C "$R" data; tar tzf "$F.tmp" > /dev/null; mv "$F.tmp" "$F"; ls -1t "$B"/data-*.tar.gz | tail -n +15 | xargs -r rm --; du -sh "$B"'
StandardOutput=journal
StandardError=journal
SyslogIdentifier=openan-backup-data
UNIT

sudo tee /etc/systemd/system/openan-backup-data.timer > /dev/null <<'UNIT'
[Unit]
Description=OpenAN data/ 备份，每日 03:30
[Timer]
OnCalendar=*-*-* 03:30
Persistent=true
Unit=openan-backup-data.service
[Install]
WantedBy=timers.target
UNIT

sudo systemctl daemon-reload
sudo systemctl enable --now openan-backup-data.timer
systemctl list-timers | grep openan
sudo systemctl start openan-backup-data.service      # 手动跑一次验证
sudo journalctl -u openan-backup-data -n 20 --no-pager
ls -lh /home/h00971836/backups
```

设计要点：

- **备份目录在仓库外**（`/home/h00971836/backups`，`chmod 700`）：不能放 `data/` 里（会被自己打包覆盖），也不放仓库目录（避免与 git 纠缠）。
- **先写 `.tmp` 再 `mv`**：避免把半截归档当成有效备份。
- **`tar tzf` 自检**：归档能列出内容才算成功，否则 `set -e` 让单元失败，出现在 `systemctl --failed`。
- **按份数保留**（`ls -1t | tail -n +15 | xargs rm`）：永远留最新 **14 个成功的**备份；按 `-mtime +14` 删会在 timer 失败的日子留下空洞。
- ⚠️ **手工备份若想长期保留，放 `~/backups/manual/`**：淘汰只匹配 `~/backups/data-*.tar.gz`，放在子目录里的不会被轮转掉（例如 2026-12-17「`data/` 出库」迁移前的那份 `pre-out-of-git` 备份）。
- `Persistent=true`：VM 关机错过 03:30 时开机后补跑。
- `%%F`：systemd 会先展开 `%%` → `%`，bash 才看到 `date +%F`。
- `tar czf` = 打包（`tar`）+ gzip 压缩（`z`）；**全量**指每次整目录打包，不做增量。

### 2.11 端到端验收

```bash
# VM 本机
curl -sSI http://127.0.0.1/ | head -1
curl -sS  http://127.0.0.1/api/home/summary | head -c 150 ; echo
curl -sSI http://127.0.0.1/logos/huawei.png | head -1
curl -sS -o /dev/null -w 'SPA /summits -> %{http_code}\n' http://127.0.0.1/summits   # 期望 200（验 try_files）
```

Windows 客户端：`Test-NetConnection 192.168.1.155 -Port 80`，浏览器开 `http://192.168.1.155/` 逐页点一遍。

---

## 3. 日常运维

### 3.0 一次性迁移：让**现有部署机**的 `data/` 出库（⚠️ 有数据丢失风险，只做一次）

> 适用：**已经在跑、数据还被 git 跟踪**的部署机（本项目当前这台）。新克隆的机器不存在这个问题（clone 完本来就没有 `data/`）。
>
> ⚠️ **不要直接 `git pull`**：那个提交**删除了被跟踪的 `data/*`**。工作区这些文件若是干净的会被 git **直接删掉**；若是脏的（采集 / 控制台刚改过，几乎必然）则 pull 会中止报错。**必须先备份 + 先把 `data/` 移出仓库目录。**

```bash
# 1. 停写：API 与两个采集 timer 都停，避免迁移期间有写入
sudo systemctl stop openan-api
sudo systemctl stop openan-collect-github.timer openan-collect-confluence.timer

# 2. 整目录备份（本次迁移的安全网；备份目录在仓库外）
mkdir -p ~/backups && chmod 700 ~/backups
tar czf ~/backups/data-pre-out-of-git-$(date +%F-%H%M).tar.gz -C ~/openan-operation-insights data
tar tzf ~/backups/data-pre-out-of-git-*.tar.gz > /dev/null && echo "备份 OK"

# 3. 把 data/ 移出仓库目录（这样 pull 时工作区已无这些文件，不会冲突也不会被删）
mv ~/openan-operation-insights/data ~/data-migrate-safe

# 4. 拉取含「data/ 出库」的提交
cd ~/openan-operation-insights
git pull                      # 这次会把仓库里的 data/* 从版本控制中移除
git status --short            # 期望：干净

# 5. 把数据放回原位（此时 .gitignore 已忽略 data/，git 不会再跟踪）
mv ~/data-migrate-safe data
ls data | head
git status --short            # 期望：仍然干净（data/ 不出现）

# 6. 恢复服务并验证
sudo systemctl start openan-api
sudo systemctl start openan-collect-github.timer openan-collect-confluence.timer
curl -sS http://127.0.0.1:3000/api/home/summary | head -c 150 ; echo
```

验收标准：`git status` 干净、`data/` 文件**一个不少**（与第 2 步备份的 `tar tzf` 清单条数一致）、`/api/home/summary` 返回 `{"code":0,...}`。若中途出错，直接 `tar xzf ~/backups/data-pre-out-of-git-*.tar.gz -C ~/openan-operation-insights` 回滚。

> **本次（2026-12-17）实际执行记录**：部署机 `linux-openan-0002` 从 `main@c2b363b` 切到 `docs/data-single-writer@dd3d26e`（分支尚未合并回 `main`，合并后需在部署机 `git checkout main`，`data/` 仍保持未跟踪）。因无 sudo 权限**未停服务**，改为先确认两个采集 service 均 `inactive`（timer 下次触发约 1.5h 后）且期间无人使用身份控制台——API 只读，不会写 `data/`；迁移前后 `find data -type f` 均为 **23** 个文件、`du -sh data` 均为 **1.2M**，`curl /api/home/summary` 返回 `{"code":0,...}`，nginx 200。备份 `data-pre-out-of-git-2026-12-17-1913.tar.gz`（91K）已移入 `~/backups/manual/`，避免被 14 份轮转淘汰。
>
> ⚠️ **事故记录（2026-12-17，PR #2 合并后）**：部署机当时在 `docs/data-single-writer` 上，而**本地 `main` 仍停在 `c2b363b`**（那时 `data/` 还被跟踪）。执行 `git checkout main` + `git pull --ff-only` 后，git 先按旧 `main` 把 `data/*` **重新纳入跟踪**，再随新 `main`（`data/` 已出库）把这些「已删除的跟踪文件」从工作区**删掉** —— `data/` 只剩 5 个未跟踪文件（两个游标 + 3 个 Confluence 快照），API 立即报 `50001 数据文件缺失：home.json`。用 `~/backups/data-2026-12-17.tar.gz` 解压恢复（23 文件 / 1.2M），与迁移前备份 `diff -r` **逐字节一致**，四个关键接口恢复 200。
>
> **安全做法**：本地 `main` 落后于「`data/` 出库」提交时，**不要先 `git checkout main` 再 `git pull`**。用一步到位的方式切：
>
> ```bash
> git fetch origin
> git checkout -B main origin/main      # 直接切到远端最新，不经过落后的本地 main
> ```
>
> 或者先按本节把 `data/` 备份并移出仓库再切。

### 3.1 代码更新（不碰 `data/`）

```bash
cd ~/openan-operation-insights
git pull                      # 只动代码文件；data/ 不在 git 管辖范围内
npm ci                        # 依赖有变时
npm run build                 # 改了 src 必须重新 build，否则重启无效
sudo systemctl restart openan-api
for i in $(seq 1 20); do curl -s -o /dev/null http://127.0.0.1:3000/api/home/summary && { echo "就绪 ${i}s"; break; }; sleep 1; done
```

只改前端时跑 `~/openan-operation-insights/publish-web.sh`。

> ⚠️ 不要再用 `git checkout data/` 之类命令救火 —— `data/` 不在库里。恢复数据走 §3.5。
>
> ⚠️ **切分支时先 `git fetch`**：若本地 `main` 早于「`data/` 出库」提交（`e69bc7a`），`git checkout main` 会把 `data/*` 重新纳入跟踪、随后的 `git pull` 会**删除**它们（2026-12-17 实际发生过，见 §3.0 事故记录）。用 `git checkout -B main origin/main` 一步切到远端最新，或先按 §3.0 备份并把 `data/` 移出仓库。
>
> ⚠️ **`git pull` / `git fetch` 偶发连不上 GitHub**（2026-12-22 遇到一次：`GnuTLS recv error (-110)` 或 `Failed to connect to github.com port 443`，会先卡 1~2 分钟再失败；同一时刻 `api.github.com` 直连正常、`github.com` 直连超时，几分钟后又自行恢复）。**先重试**；仍不通再临时挂 apt 用的那个代理拉一次（**不要写进固定步骤**，代理地址可能变、且直连通常是好的）：
>
> ```bash
> # 仅在直连失败时使用；代理地址取自 /etc/apt/apt.conf.d/00proxy
> git -c http.proxy=http://172.16.0.134:32081 -c https.proxy=http://172.16.0.134:32081 fetch origin
> git checkout -B main origin/main
> ```
>
> 判断直连是否正常：`curl -sS -m 8 -o /dev/null -w '%{http_code}\n' https://github.com`（`200` = 通，`000` = 不通）。

### 3.2 数据更新

| 场景 | 动作 |
| --- | --- |
| 定时采集 | timer 自动（GitHub 6h / Confluence 12h）；看 `journalctl -u openan-collect-github` / `-u openan-collect-confluence` |
| 例会台账 | 上传 `data/source/meetings.xlsx` → `npm run collect:meetings -w @openan/api` |
| 人工档案 | 身份控制台页面（自然人 / 认领 / 归属）；或直接编辑 `organizations.json` / `summits.json` / `home.json`（`github-accounts.json` 为纯自动采集产物，v3 起不再有人工字段、不得手改，见 `10` §2.2） |
| 采集写坏某条事件 | 增量修不了已落盘的坏记录 → 重跑 `npm run collect:github:full -w @openan/api`（整体替换） |
| Confluence 计数异常 / 选页不对 | `npm run collect:wiki:probe -w @openan/api` 看选页与解析报告 |

人工改完 JSON 后**建议手动补一次备份**：`sudo systemctl start openan-backup-data.service`。

### 3.3 开发机同步数据

```bash
# 开发机执行（已按 §1.3 配好别名与公钥后，用短名）
scp -r openan-kanban-deploy-vm:~/openan-operation-insights/data ./data

# 未配别名时的完整写法
scp -r h00971836@192.168.1.155:/home/h00971836/openan-operation-insights/data ./data
```

副本是**只读**的：开发机 `.env` 三项凭据留空，跑 probe / 自检时 `DATA_DIR` 指向临时目录。

### 3.4 服务启停与日志

```bash
sudo systemctl start|stop|restart openan-api
systemctl status openan-api --no-pager -l
sudo journalctl -u openan-api -f
systemctl --failed                      # 备份 / 采集单元失败会出现在这里
systemctl list-timers | grep openan
```

### 3.5 从备份恢复 `data/`

恢复是**整目录时间点**回滚（不是单文件历史）：

```bash
sudo systemctl stop openan-api
cd ~/openan-operation-insights
mv data "data.bak.$(date +%F-%H%M)"                 # 先另存当前数据，别直接覆盖
tar xzf /home/h00971836/backups/data-2026-12-15.tar.gz
sudo systemctl start openan-api
curl -sS http://127.0.0.1:3000/api/home/summary | head -c 150 ; echo
```

> 恢复时产生的 `data.bak.*` 在 `data/` **之外**（`data/` 已整目录忽略，但它不叫 `data/`），因此会让 `git status` 变脏、也有被误提交的风险。确认无需回退后请 `rm -rf data.bak.*`；若想留着比对，直接 `mv data.bak.* /home/h00971836/backups/`（`.gitignore` 已忽略 `data.bak.*/`，但仍建议移出仓库）。

### 3.6 合并批次部署执行清单（v1.56 ~ v1.61，2026-12-22）

本批次合入了 4 个特性分支（全球视角 / 版本发布行内展开 / 组织墙分区 / 个人模式排行榜）并修了全球视角三处问题。**代码走 §3.1，数据必须人工落地**（`data/` 不入库），故单列本清单；后续同类批次照此模板追加。

**① 代码（VM 上执行）**

```bash
cd ~/openan-operation-insights
git fetch                               # 偶发连不上 GitHub 见 §3.1 末尾的 ⚠️（先重试，别默认挂代理）
git checkout -B main origin/main      # ⚠️ 见 §3.1 末尾：别用裸 checkout 切分支，data/ 出库前的旧 main 会把 data/ 重新纳入跟踪
git pull
npm ci                                # 本批次未改依赖（只加了 npm script），可跳过；lockfile 未变
npm run build                         # 后端 + 前端都要重 build（改了 src / tsx）
sudo systemctl restart openan-api
for i in $(seq 1 20); do curl -s -o /dev/null http://127.0.0.1:3000/api/home/summary && { echo "就绪 ${i}s"; break; }; sleep 1; done
~/openan-operation-insights/publish-web.sh   # 前端产物发布到 nginx 站点（只 build 不发布 = 页面仍是旧的）
```

> 本批次 2026-12-22 实际上机时：`git fetch` 偶发失败（直连超时），重试 / 临时挂 apt 代理后成功；**代理不是固定步骤**，见 §3.1 末尾。另外 `sudo` 需要密码（`sudo -n -l` 报 `a password is required`），所以 `systemctl restart` 与 `publish-web.sh` 只能由能交互输入密码的人执行。

**② 数据（人工改 `data/`，改前先备份）**

```bash
sudo systemctl start openan-backup-data.service     # 先备份，再动 JSON（无 sudo 时可自己 tar：tar czf ~/backups/data-pre-$(date +%F-%H%M).tar.gz data）
```

| 文件 | 需要的改动 | 校验命令 |
| --- | --- | --- |
| `data/organizations.json` | 确认 `gsma` / `eastcom` / `cantone` / `maroc-telecom` 四条 `participant` 档案存在（**这四条从未进过 git**：GSMA 那次 PR #4 只带了 logo 与文档，其余三条来自未合入的组织卡分支）。缺哪条补哪条，`logoUrl` 指向 `apps/web/public/logos/` 下已入库的文件 | `npm run check:organizations -w @openan/api` |
| `data/organizations.json` | **`unattributed` 的 `displayOrder` 必须大于所有真实组织**（否则 `check:organizations` 报 WARN「独立开发者卡不会排在最后」，且与新档案撞值时还会报「displayOrder 重复」） | 同上 |
| `data/home.json` | `partnerCount.value` 必须等于 `tsc + participant` 的档案条数（**口径已收窄**：LFN 与独立开发者不再计入，单列首页「其他」区块） | 同上（脚本会断言二者一致） |
| `data/github-accounts.json` | **无需动作**：v2 → v3 迁移已于 2026-12-21 在部署机执行完毕（见 `11` §5.1） | — |

**本批次 2026-12-22 实际上机记录**（供下次对照）：上机前 `organizations.json` 14 条（tsc 8 / participant 4 = zain·inspur·unicom·**gsma 已有** / operation 1 / individual 1），`home.json` 的 `partnerCount = 13`（旧口径含 LFN）。补入 `eastcom`(130) / `cantone`(140) / `maroc-telecom`(150) 三条、把 `unattributed` 的 `displayOrder` 由 130 改为 **9999**、`partnerCount` 13 → **15** 后，`check:organizations` 零 WARN（17 条 / 真实组织 16 / 伙伴单位 15）。

> 本批次**没有** `schemaVersion` 变更、没有新增落盘文件、不需要跑任何一次性迁移脚本。

**③ 部署后自检（全部离线，不联网、不动真实 `data/`）**

```bash
npm run check:organizations -w @openan/api   # 组织档案 / partnerCount / logo / displayOrder 一致性
npm run person:check -w @openan/api          # 期望 81 通过（个人模式五个端点，含排行榜）
npm run identity:check -w @openan/api        # 期望 73/73
npm run release:check -w @openan/api         # 期望 14 通过（版本发布读侧派生）
npm run collect:github:check -w @openan/api  # 期望 79/79
npm run collect:wiki:check -w @openan/api    # 期望 91 项
npm run smoke -w @openan/api                 # 需 API 已启动，期望 26/26
```

**④ 页面验收（对应本批次改动）**

1. 首页：组织墙分「贡献组织 / 其他」两段，「伙伴单位」= 贡献组织计数；GSMA / Eastcom / Cantone / Maroc Telecom 四张卡与 logo 正常。
2. 顶栏：「全球视角」位于「身份匹配」左侧；进入后整图完整可见（加拿大两侧、俄罗斯北部、日本均在画布内），合作伙伴 15 家全部落点、无「暂无落点数据」提示。
3. 版本发布页：点组件行可**行内展开**全部版本历史（可多组件同时展开）。
4. 个人视角（`/activity?mode=person`）：排行榜 Top20 + 七指标切换、选择器可搜索、点榜单条目滚动到画像卡、账号下钻有 `summary` 小格。

---

## 4. 拿到裸机后的信息采集清单

> 本节目标：在**不做任何安装、不改任何配置**的前提下，把部署所需的机器事实一次采全。逐条对应 §2 的部署步骤——其中每一个"环境事实"都要在新机器上重新确认，不能沿用旧机器的实测结论。
>
> **做法**：SSH 登录目标机器 → 整段粘贴下面的采集脚本 → 把生成的 `deploy-facts.txt` 内容贴回来。全程只读，随时可重复执行。

### 4.1 一键采集脚本

```bash
{
echo '===== 1. 身份与权限 ====='
whoami; id
sudo -n true 2>/dev/null && echo 'sudo: 免密' || echo 'sudo: 需要密码（能 sudo 即可，提示输入就输）'
echo
echo '===== 2. 系统发行版与架构 ====='
uname -a
cat /etc/os-release
echo "arch: $(uname -m)"            # x86_64 / aarch64，决定 node 二进制来源
ldd --version | head -1             # glibc 版本，glibc 太老时官方 node 二进制跑不起来
echo
echo '===== 3. 硬件资源 ====='
echo "vCPU: $(nproc)"
free -h
df -h / /home 2>/dev/null
lsblk -o NAME,SIZE,TYPE,FSTYPE,MOUNTPOINT
echo
echo '===== 4. init 系统（决定能否用 systemd）====='
ps -p 1 -o comm=
systemctl --version 2>/dev/null | head -1 || echo '无 systemctl'
echo
echo '===== 5. Node.js / npm ====='
command -v node && node -v || echo 'node 未安装'
command -v npm && npm -v || echo 'npm 未安装'
echo "node 实际路径: $(readlink -f "$(command -v node 2>/dev/null)" 2>/dev/null || echo '未安装')"
echo '（apt/NodeSource 装的通常在 /usr/bin/node；nvm 装的在家目录下，systemd ExecStart 要写实际路径）'
echo
echo '===== 6. nginx ====='
command -v nginx && nginx -v || echo 'nginx 未安装'
ls /etc/nginx/ 2>/dev/null | head      # 看是 sites-available 布局（Debian）还是 conf.d 布局（RHEL）
systemctl is-active nginx 2>/dev/null
grep -m1 '^user' /etc/nginx/nginx.conf 2>/dev/null   # worker 运行身份：www-data（Debian）还是 nginx（RHEL）
echo
echo '===== 7. 防火墙实况（照 08 文档三层模型）====='
command -v ufw firewall-cmd nft iptables 2>/dev/null || echo '四个防火墙二进制都不存在'
systemctl is-active firewalld nftables iptables 2>/dev/null
sudo -n nft list ruleset 2>/dev/null | head -10
echo
echo '===== 8. 网络与 IP 获取方式 ====='
hostname
hostname -I
ip -br addr
ip route | head -3
echo '-- IP 是静态还是 DHCP --'
grep -rhiE 'dhcp|static|address' /etc/network/interfaces /etc/netplan/ /etc/NetworkManager/ 2>/dev/null | grep -v '^\s*#' | head -10
echo
echo '===== 9. 代理环境 ====='
env | grep -i proxy || echo '当前 shell 无 proxy 变量'
grep -ri proxy /etc/environment /etc/profile.d/ /etc/apt/apt.conf.d/ 2>/dev/null | head -10
echo
echo '===== 10. 出网连通性（10s 超时）====='
for u in https://registry.npmjs.org https://api.github.com; do
  printf '%-35s %s\n' "$u" "$(curl -sS -o /dev/null -m 10 -w '%{http_code}' "$u" 2>&1)"
done
echo
echo '===== 11. Confluence 可达性（把地址换成真实的）====='
curl -sS -o /dev/null -m 10 -w '%{http_code}\n' '<CONFLUENCE_BASE_URL>' 2>&1
} 2>&1 | tee deploy-facts.txt
```

### 4.2 各采集项判读要点（贴回来后逐项对照）

| # | 采集项 | 关键看点 | 对部署的影响 |
| --- | --- | --- | --- |
| 1 | 身份 / sudo | 登录用户是谁、能否 sudo | 定 systemd unit 的 `User=`、仓库放哪个 home 下 |
| 2 | 发行版 / 架构 / glibc | 是否 Debian 12 系；`x86_64` 还是 `aarch64`；glibc ≥ 2.28 | 发行版决定 nginx 布局（sites-enabled vs conf.d）；架构决定 node 二进制下载哪个包；glibc 过老需换发行版 node |
| 3 | CPU / 内存 / 磁盘 | ≥1 vCPU / 1 GB / 10 GB 即可，主要确认磁盘没满 | 不满也不阻塞；磁盘满会导致 `npm ci` / 数据写入 / 备份失败 |
| 4 | init 系统 | PID 1 是 `systemd` 还是别的 | **不是 systemd 则 §2.7 / §2.9 / §2.10 的 unit / timer 方案整体不适用**，需先定替代保活与调度方案 |
| 5 | node / npm | 是否已装、版本（≥ 20）、安装方式（apt / nvm） | 未装则需装（需出网或公司镜像）；nvm 装的要换算 systemd `ExecStart` 绝对路径 |
| 6 | nginx | 是否已装、配置目录布局、worker 用户 | 未装需 `apt install`；布局决定站点配置写哪里；worker 用户决定发布目录的属主 |
| 7 | 防火墙 | 是否有 firewalld/ufw/nft 规则、默认策略 | 有规则就要放行 80；**全空则整步跳过、不要装防火墙** |
| 8 | 网络 / IP | 实际 IP、是否静态获取 | DHCP 拿到的话需找网络运维做保留，否则重启后 IP 变、访问地址失效 |
| 9 | 代理 | 有无 `http_proxy` / apt 代理 | 有代理要同步进 systemd unit 的 `Environment=`，否则服务进程不走代理、GitHub 采集静默失败 |
| 10 | 出网 | `registry.npmjs.org` 与 `api.github.com` 返回非 `000` | `000` = 不通，直接阻塞 |
| 11 | Confluence | `<CONFLUENCE_BASE_URL>` 返回非 `000` | 不通则与 Confluence 管理员确认走内网地址还是代理 |

> **贴回格式**：直接把 `deploy-facts.txt` 全文贴在对话里即可；第 11 项的地址替换成真实 Confluence 地址后再跑。任何一项出现 `command not found` / `000` / 空输出**都不是采集失败**，那本身就是需要知道的事实。

---

## 5. 版本记录

| 版本 | 日期 | 变更 |
| --- | --- | --- |
| v1.2 | 2026-12-22 | **§3.1 增补「`git pull` / `fetch` 偶发连不上 GitHub」的 ⚠️**：2026-12-22 上机时遇到一次直连超时（`GnuTLS recv error (-110)` / `Failed to connect to github.com port 443`，先卡 1~2 分钟；同刻 `api.github.com` 直连正常、`github.com` 直连超时，数分钟后自行恢复）。按**偶发**处理：先重试，仍不通再临时挂 `/etc/apt/apt.conf.d/00proxy` 里的代理拉一次（**不写成固定步骤**，代理地址可能变、直连通常是好的），并给出 `curl -sS -m 8 -o /dev/null -w '%{http_code}\n' https://github.com` 的判通方法。**§3.6 补记本批次实际上机结果**：`git fetch` 偶发失败后重试 / 挂代理成功、`sudo` 需密码（故 `systemctl restart` 与 `publish-web.sh` 只能由能交互输入密码的人执行）、数据侧补 3 条 `participant` + `unattributed` 的 `displayOrder` 130 → 9999 + `partnerCount` 13 → 15，`check:organizations` 零 WARN |
| v1.1 | 2026-12-22 | **新增 §3.6「合并批次部署执行清单（v1.56 ~ v1.61）」**：本批次合入 4 个特性分支（全球视角 / 版本发布行内展开 / 组织墙分区 / 个人模式排行榜）并修全球视角三处问题。§3.1 只覆盖「纯代码更新」，而本批次**必须人工落地 `data/`**（四条 `participant` 档案从未进过 git、`partnerCount` 口径收窄），故单列：① 代码（`git fetch` → `checkout -B main origin/main` → `pull` → `build` → 重启 API → `publish-web.sh`）；② 数据（先备份，再改 `organizations.json` / `home.json`，用 `check:organizations` 校验；`github-accounts.json` v3 已执行、无需动作）；③ 部署后 7 条离线自检及期望值；④ 4 项页面验收点。后续同类批次按此模板追加小节 |
| v1.0 | 2026-12-17 | **新建**：从 `10` v2.0 拆出全部可复制内容——原 §5「部署命令执行记录」→ 本文 §2（原 §5.0 本机事实与预检 → §1），原 §6「日常运维」→ §3（新增 §3.5 从备份恢复），原 §8「部署机信息采集清单」→ §4。**删除全部步骤的「✅ 已执行 / ⬜ 待执行」状态标记**（本篇是操作手册，不是进度看板）。新增 §1.3 登录方式（**别名 `openan-kanban-deploy-vm` + 复用现有 `id_ed25519_sit` 公钥**；含命令逐段解释、主机指纹三种处理方式，以及「裸 IP 直连会 `Permission denied`——私钥名不是 ssh 默认名，不代表公钥没装上」的说明）与 §3.3 的别名用法。**新增 §3.0「现有部署机 `data/` 出库的一次性迁移」**：那个提交删除了被跟踪的 `data/*`，直接 `git pull` 会删文件或中止，必须「停写 → 整目录 tar 备份 → `data/` 移出仓库 → pull → 放回 → 验证」。规则、理由、备份方案与不可再生清单留在 `10`（现 v3.0），本文不重复论证 |
