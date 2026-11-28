# 10. 虚拟机部署：资源申请与待确认清单

**状态**：已定稿（部署决策已收敛）｜ **建立日期**：2026-11-17 ｜ **当前进展**：2026-11-19 起在 `linux-openan-0002` 实测部署（§7 为按本机事实裁剪后的最终命令记录）
**关联文档**：[08-lan-deployment-guide.md](./08-lan-deployment-guide.md)（**已于 2026-11-28 废除**，仅作原理 / 排障参考；部署实操看本文档 §7）、[09-future-goals.md](./09-future-goals.md)（G1 账号体系，本期明确不做）
**本文档用途**：对外接口文档——把「需要别人给什么」（§2）与「需要向别人确认什么」（§3）两件事**单独列清**，供拿着它去找运维 / 网络 / Confluence 管理员办资源；§6 为「拿到机器后第一步要做的信息采集」，拿到裸机后照做并把输出贴回。资源到位后的落地动作见 §4；§5 为数据风险备案。

---

## 1. 已定案的部署决策（背景）

以下决策已于 2026-11-17 收敛，是资源申请与问题确认的前提。同事问"为什么要这个"时可指回本节。

| 决策点 | 结论 |
| --- | --- |
| 访问形态 | 内网 `http://<VM 内网 IP>:80`，裸 HTTP；同机 nginx 反代 `/api` + 托管 SPA（方案见本文档 §7） |
| 访问者权限 | **全员只读**；写操作仅身份匹配控制台的 5 个接口，由管理员持 `ADMIN_TOKEN` **代执行**，token 不共享、不外借 |
| 鉴权 | 本期不做用户体系，维持单一 `ADMIN_TOKEN`（G1 账号体系见 09，未开工、本期不做） |
| 数据更新 | systemd timer 定时采集：**GitHub 增量 6h**、**Confluence 全量 12h**；例会台账人工改完后手动触发 `collect:meetings`，不纳入 cron |
| 前端刷新 | 零轮询保持现状，**不做手动刷新按钮**；新增页脚「数据截至 xx:xx」展示 |
| 服务保活 | API 服务与采集 timer 均 systemd 托管，进程崩溃 / VM 重启自动拉起；**不做告警链路**，初期人工盯 |
| 备份 | 应用层**不建备份机制**；不可再生的手工维护文件清单见 §5 备案 |

---

## 2. 需要向同事索要的资源（清单 A）

> 用途列都指向同一个目标：让 VM 上的采集与访问链路能跑起来。带 ✅ 的可直接转发给对应同事。

| # | 资源 | 用途 | 规格 / 要求 | 向谁要 | 阻塞上线 |
| --- | --- | --- | --- | --- | --- |
| A1 | **内网 Linux 虚拟机一台**（含 sudo 权限） | 运行后端 API + nginx + 采集进程 | Debian 12 最佳（现有两次部署均在 Debian 12 上验证）；本项目为 Node 单进程 + 本地 JSON 文件，**无数据库**，负载极低：≥1 vCPU / 1 GB 内存 / 10 GB 磁盘即够 | 运维 | **是**（一切前提） |
| A2 | **静态内网 IP + 防火墙放行 TCP 80** | 访问形态 `http://<IP>:80` | IP 需固定（静态分配或 DHCP 保留），防火墙放行 80 端口入站 | 网络运维 | **是** |
| A3 | **VM 出网能力** | ① 部署期 `npm ci` 拉依赖（或提供公司 npm 镜像）；② 运行期 GitHub 采集调 `api.github.com` GraphQL | 优先直连公网；若必须走代理，请给代理地址:端口与认证方式，并确认代理支持 GitHub GraphQL（查询体大、响应大） | 网络运维 | **是**（GitHub 采集前提） |
| A4 | **GitHub 采集令牌** | 环境变量 `GITHUB_TOKEN`，拉取组织仓库的 PR / Issue | 只读权限的 PAT 即可；**开发环境现用的若可直接复用则无需新申请**，仅需在 VM 的网络上可用 | 平台管理员 / 自备 | **是**（GitHub 采集前提） |
| A5 | **Confluence 采集令牌 + VM→Confluence 连通** | 环境变量 `CONFLUENCE_TOKEN` + `CONFLUENCE_BASE_URL`，采集需求 / 议题分享数据 | 需可读目标空间的 PAT 或 bot token；确认 VM 能到达 Confluence 地址（内网直连或经 A3 代理），且 Confluence 无来源 IP 白名单限制 | Confluence 管理员 + 网络运维 | **是**（Confluence 采集前提） |
| A6 | （可选，后置）**统一网关 / 内网域名 / 证书** | 若合规确认后需要 HTTPS，从 `IP:80` 迁移到域名接入 | 本期不申请；待 §3-Q1/Q2 有结论后再定 | 网络 / 安全 | 否 |

## 3. 需要向同事确认的问题（清单 B）

> 阻塞级别「高」= 不回答就无法完成对应上线环节；「低」= 不阻塞部署，但影响后续形态或风险残留。

| # | 问题 | 为什么要问 | 向谁确认 | 阻塞级别 |
| --- | --- | --- | --- | --- |
| B1 | 内网裸 HTTP（`IP:80`、无域名无证书）服务**是否合规**？有没有"必须 HTTPS"或安全基线要求？ | 已定方案是裸 HTTP；若有合规硬要求，需追加 HTTPS 工作（连带 A6 资源） | 安全 / 网络 | **高**（决定上线后是否要返工） |
| B2 | 公司是否有**统一网关 / 反向代理 / 内网域名**资源可供挂载？ | 若有，后续可平滑迁移到域名 + HTTPS，不必长期裸 IP | 网络运维 | 低 |
| B3 | VM 出网的**具体策略**：能否直连 `api.github.com`？走代理时白名单需要提哪些域名（`api.github.com`、npm registry 或公司镜像、Confluence 地址）？ | A3 的落地细节，代理白名单漏配 = 采集静默失败 | 网络运维 | **高** |
| B4 | `CONFLUENCE_BASE_URL` 在 VM 网络里**用哪个地址**（内网地址优先）？现有 Confluence 令牌是否按来源 IP 限流 / 限制？ | Confluence 采集在 VM 上能否复用现有令牌，取决于连通路径与限流策略 | Confluence 管理员 | **高** |
| B5 | **80 端口使用是否需要申请 / 备案**？VM 防火墙策略变更走什么流程？ | 内网 80 端口在部分公司受管控，需提前走流程避免卡在最后一步 | 网络运维 | **高** |
| B6 | 这台 VM **是否有系统级磁盘快照 / 备份**？频率是多少？ | 应用层已定不备份；若 VM 本身有快照，可显著覆盖 §5 手工文件丢失风险——有此答案则备份决策彻底闭环 | 运维 | 低 |

---

## 4. 资源到位后的落地动作（摘要）

资源到位前无需任何动作；到位后按 **本文档 §7** 的实测命令执行（[08](./08-lan-deployment-guide.md) 已废除，仅作原理参考），关键节点：

| 序 | 动作 | 依赖 |
| --- | --- |
| 1 | `data/` 初始数据 seed 至 VM，`DATA_DIR` 配绝对路径 | A1 |
| 2 | 配置 `.env`（`GITHUB_TOKEN` / `CONFLUENCE_TOKEN` / `ADMIN_TOKEN` ≥8 字符），`chmod 600` | A1/A4/A5 |
| 3 | `npm ci` + build API 与 web（需 A3 出网或公司镜像） | A1/A3 |
| 4 | systemd unit：`openan-api`（`Restart=on-failure`） | 1–3 |
| 5 | systemd timer ×2：GitHub 6h、Confluence 12h | 1–3 |
| 6 | nginx：80 端口，`/api/*` → `127.0.0.1:3000`，SPA `try_files` | A2/B5 |
| 7 | 后端绑回环（加 `HOST` 配置）或防火墙收敛 3000 端口 | 6 |
| 8 | 仓库内开发：页脚「数据截至 xx:xx」前端功能 | 无外部依赖，可随时先行 |

> 例会台账数据更新流程照旧：维护人改 `data/source/meetings.xlsx` 后在 VM 上跑一次 `npm run collect:meetings`。

## 5. 数据风险备案（不备份决策的依据）

应用层不建备份，是因为 GitHub / Confluence 数据可由采集器从 API 重新生成；但 `data/` 中以下**人工维护文件不可由采集再生**，丢失只能手工重写，特此备案：

- `data/organizations.json`（组织档案，含人工排位 `displayOrder`）
- `data/summits.json`（峰会时间线与详情）
- `data/home.json`（首页指标人工口径）
- `data/source/meetings.xlsx`（例会台账源文件）

缓解措施：§3-B6 确认 VM 系统级快照是否存在；`.env` 强制 `chmod 600` 且不入库。

---

## 6. 部署机信息采集清单（拿到机器后第一步）

> 本节目标：在**不做任何安装、不改任何配置**的前提下，把部署所需的机器事实一次采全。逐条对应 §7 的部署步骤（[08](./08-lan-deployment-guide.md) 已废除，只作原理参考）——其中每一个"环境事实"都要在新机器上重新确认，不能沿用旧机器的实测结论。
>
> **做法**：SSH 登录目标机器 → 整段粘贴下面的采集脚本 → 把生成的 `deploy-facts.txt` 内容贴回来。全程只读，随时可重复执行。

### 6.1 一键采集脚本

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

### 6.2 各采集项判读要点（贴回来后逐项对照）

| # | 采集项 | 关键看点 | 对部署的影响 |
| --- | --- | --- | --- |
| 1 | 身份 / sudo | 登录用户是谁、能否 sudo | 定 systemd unit 的 `User=`、仓库放哪个 home 下（08 步骤 7） |
| 2 | 发行版 / 架构 / glibc | 是否 Debian 12 系；`x86_64` 还是 `aarch64`；glibc ≥ 2.28 | 发行版决定 nginx 布局（sites-enabled vs conf.d）；架构决定 node 二进制下载哪个包；glibc 过老需换发行版 node |
| 3 | CPU / 内存 / 磁盘 | ≥1 vCPU / 1 GB / 10 GB 即可，主要确认磁盘没满 | 不满也不阻塞（本项目负载极低），但磁盘满会导致 `npm ci` / 数据写入失败 |
| 4 | init 系统 | PID 1 是 `systemd` 还是别的 | **不是 systemd 则 §4-4/5 的 unit / timer 方案整体不适用**，需先定替代保活方案 |
| 5 | node / npm | 是否已装、版本（建议 ≥ 18）、安装方式（apt / nvm） | 未装则需装（需 §2-A3 出网或公司镜像）；nvm 装的要换算 systemd `ExecStart` 绝对路径 |
| 6 | nginx | 是否已装、配置目录布局、worker 用户 | 未装需 `apt install`；布局决定站点配置写哪里；worker 用户决定发布目录的属主（08 步骤 6） |
| 7 | 防火墙 | 是否有 firewalld/ufw/nft 规则、默认策略 | 有规则就要按 08 步骤 9 放行；**全空则整步跳过、不要装防火墙** |
| 8 | 网络 / IP | 实际 IP、是否静态获取（对应 §2-A2「静态 IP」承诺） | DHCP 拿到的话需找网络运维做保留，否则重启后 IP 变、访问地址失效 |
| 9 | 代理 | 有无 `http_proxy` / apt 代理 | 有代理要同步进 systemd unit 的 `Environment=`，否则服务进程不走代理、GitHub 采集静默失败 |
| 10 | 出网 | `registry.npmjs.org` 与 `api.github.com` 返回非 `000` | `000` = 不通，直接阻塞 §2-A3（部署期装依赖 + 运行期 GitHub 采集），需转代理或公司镜像 |
| 11 | Confluence | `<CONFLUENCE_BASE_URL>` 返回非 `000` | 验证 §2-A5 的连通前提；不通则与 Confluence 管理员确认走内网地址还是代理 |

> **贴回格式**：直接把 `deploy-facts.txt` 全文贴在对话里即可；第 11 项的地址替换成真实 Confluence 地址后再跑。任何一项出现 `command not found` / `000` / 空输出**都不是采集失败**，那本身就是需要知道的事实。

---

## 7. 部署命令执行记录（2026-11-19 · linux-openan-0002）

> 本节把 §4 的落地摘要展开成**可直接复制执行的完整命令**，已按 §6 采集到的本机事实裁剪。旧机器（linux-openan-test-0002）的实测结论**不能沿用**，本节每条均已对照新机器事实修正。

### 7.0 本机事实与预检结论

| 项 | 实测值 | 对部署的影响 |
| --- | --- | --- |
| 系统 | Debian 12 bookworm / x86_64 / glibc 2.36 / systemd 252 | 与 08 文档假设一致 |
| 资源 | 4 vCPU / 7.4G 内存 / 200G 磁盘（/ 用 2%） | 远超最低规格 |
| node | 原装 v18.20.4、**无 npm** → 已换装 Node 20 LTS | 仓库 `engines: node >= 20`，18 不达标 |
| nginx | 1.22.1 已安装且运行中；标准 Debian 布局（`sites-enabled` 存在，此前 `ls \| head` 截断造成误判）；80 被默认站点占用 | 不用装；部署时删 `sites-enabled/default` 软链 |
| 防火墙 | ufw / firewalld / nft / iptables 全无，unit 全 inactive | 整步跳过，**不要装防火墙** |
| 网络 | DHCP 获取 192.168.1.155/24（**未做保留**） | 部署不阻塞；须找网络运维做 DHCP 保留（A2 闭环） |
| 代理 | 全机走 `http://172.16.0.134:32081`（/etc/profile.d/proxy.sh） | apt 需单独配代理；npm/git 自动用 shell 环境变量 |
| 直连出网 | `curl --noproxy '*' https://api.github.com` → **200** | 采集器零改动；systemd unit 不需要代理变量 |
| Confluence | 真实地址待补，连通性未验 | 拿到地址后先 curl 探活再填 `.env` |

**代码前置**：`HOST` 环境变量支持（main.ts / configuration.ts / env.validation.ts / .env.example 共 4 文件）需先 commit + push，否则 VM clone 的代码不认 `HOST`（未识别变量被静默忽略，照旧绑 `0.0.0.0`，功能不受影响但 3000 端口局域网裸露）。

### 7.1 换装 Node 20（apt 走代理）✅ 已执行

```bash
printf 'Acquire::http::Proxy "http://172.16.0.134:32081";\nAcquire::https::Proxy "http://172.16.0.134:32081";\n' | sudo tee /etc/apt/apt.conf.d/00proxy
sudo apt update
sudo apt remove -y nodejs                      # 先卸 Debian 的 node 18，避免与 NodeSource 冲突
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs
node -v && npm -v                              # 期望 v20.x / npm 10.x
```

### 7.2 拉代码 ✅ 已执行

```bash
cd ~
git clone "https://x-access-token:<GITHUB_TOKEN>@github.com/huang2001junjie-rgb/openan-operation-insights.git"
cd openan-operation-insights
git remote set-url origin https://github.com/huang2001junjie-rgb/openan-operation-insights.git   # 清掉 URL 里的 token
```

### 7.3 配置 `.env`

```bash
cp apps/api/.env.example apps/api/.env
chmod 600 apps/api/.env
nano apps/api/.env
```

```ini
NODE_ENV=production
PORT=3000
HOST=127.0.0.1                                  # 收敛回环，只由本机 nginx 反代访问（依赖 7.0 的 HOST 代码前置）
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

### 7.4 装依赖 + 构建 ✅ 已执行

```bash
cd ~/openan-operation-insights
npm ci && npm run build
```

- 预期：`added N packages` + `nest build` 静默通过 + `vite build ✓ built`。
- `warn deprecated` 与 `npm audit` 漏洞告警为预期输出，**禁止** `npm audit fix --force`（会改坏 lock，见 08 文档步骤 1）。

### 7.5 前台手动验证 ✅ 已执行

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

### 7.6 采集器试跑与首次全量 ⬜ 待执行

```bash
cd ~/openan-operation-insights
npm run collect:wiki:probe -w @openan/api      # Confluence 只读探针，不落盘
npm run collect:github:check -w @openan/api    # GitHub 连通 + token 校验
npm run collect:github -w @openan/api          # 首次全量 GitHub
npm run collect:wiki -w @openan/api            # 首次全量 Confluence
```

> 采集覆写 `data/` 下派生 JSON 是其本职工作；§5 备案的 4 个手工文件采集器不碰。

### 7.7 systemd 常驻 API ⬜ 待执行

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

### 7.8 发布前端 + nginx 站点 ⬜ 待执行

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

### 7.9 端到端验收 ⬜ 待执行

```bash
# VM 本机
curl -sSI http://127.0.0.1/ | head -1
curl -sS  http://127.0.0.1/api/home/summary | head -c 150 ; echo
curl -sSI http://127.0.0.1/logos/huawei.png | head -1
curl -sS -o /dev/null -w 'SPA /summits -> %{http_code}\n' http://127.0.0.1/summits   # 期望 200（验 try_files）
```

Windows 客户端：`Test-NetConnection 192.168.1.155 -Port 80`，浏览器开 `http://192.168.1.155/` 逐页点一遍。

### 7.10 采集 timer（GitHub 6h / Confluence 12h）⬜ 待执行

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

### 7.11 遗留事项

1. **Confluence 真实地址**：拿到后 `curl -sS -o /dev/null -m 10 -w '%{http_code}\n' '<地址>'` 探活，填入 `.env` 后 `sudo systemctl restart openan-api`（及重跑首次全量）。
2. **DHCP 保留**：找网络运维为 192.168.1.155 做保留（清单 A2 闭环），否则 VM 重启换 IP 后访问地址失效（服务与 timer 不受影响）。
3. **合规确认**：清单 B1（裸 HTTP 是否合规）仍待安全/网络答复，不影响先内测。

---

## 8. 版本记录

| 版本 | 日期 | 变更 |
| --- | --- | --- |
| v1.0 | 2026-11-17 | 初始版本：2026-11-17 部署规划收敛后建立，单独列出「资源申请」（清单 A）与「待确认问题」（清单 B）两节供对外索要资源使用；§1 记录已定案决策背景，§4 为资源到位后的落地动作摘要，§5 为不备份决策的手工文件备案 |
| v1.1 | 2026-11-18 | 新增 §6「部署机信息采集清单」：提供一键采集脚本（11 项只读检查，输出 `deploy-facts.txt`）与逐项判读表，用于拿到 Linux 裸机后一次性采全架构 / 发行版 / 资源 / init / node / nginx / 防火墙 / 网络 / 代理 / 出网连通性等部署事实并贴回 |
| v1.2 | 2026-11-19 | 新增 §7「部署命令执行记录」：基于 linux-openan-0002 实测事实（Node 20 换装、apt 代理、标准 Debian nginx 布局、直连出网免代码改动、HOST=127.0.0.1 收敛）裁剪出 10 步完整可执行命令，标注执行状态；§7.11 记录 DHCP 保留 / Confluence 地址 / 合规确认三项遗留 |
| v1.3 | 2026-11-28 | **08 文档已废除**：关联文档行、§4 / §6 中「照 08 实操」的指针统一改指本文档 §7，并注明 08 仅作原理 / 排障参考；明确当前部署机为 `linux-openan-0002`（`192.168.1.155`） |
