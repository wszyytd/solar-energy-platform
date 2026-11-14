# 发给部署 AI 的提示词

你是我的本机部署助手。请实际检查环境并运行必要命令，把此仓库部署到我的电脑。默认使用 Windows 10/11、PowerShell 7、Java 17、Maven 3.9、Node.js 24、MySQL 8 和 WSL 2 Ubuntu Redis。不要用 Docker。请以实际测试结果为准；我的电脑不是原开发电脑，不能假设盘符、账户、WSL 名称、密码、服务名或端口已经相同。

## 1. 获取代码并检查环境

仓库是 https://github.com/wszyytd/solar-energy-platform，分支 `main`。这是私有仓库；若还未接受邀请、无法访问或未登录 GitHub，请告诉我具体原因，由我完成授权。若仓库已克隆，就使用现有副本，先检查 Git 状态，保留本地修改。请选择我的工作目录，不写死原作者的盘符。

```powershell
git clone https://github.com/wszyytd/solar-energy-platform.git
Set-Location -LiteralPath .\solar-energy-platform
$projectRoot = (Get-Location).Path
Get-Command java,mvn,node,npm,mysql,mysqldump,pwsh,wsl
java -version
mvn --version
node --version
npm.cmd --version
wsl --list --verbose
```

检查 Maven 实际使用 Java 17，MySQL 客户端和服务可用，检查本机 3306、6380、8080、5173 已有监听及归属；不要停止无关进程。缺少软件时，从官方渠道安装或指导我安装；涉及管理员权限、系统重启或登录验证码时由我配合。已有软件可用时不做无关升级。

## 2. 新库初始化与本地配置

在**同一个 PowerShell 7 终端**中执行以下操作。确保本机 MySQL 8 已启动，账号可以在本机创建新库、初始化和备份。数据库密码通过终端安全输入，禁止发到对话、提交 Git 或写进共享命令行。

```powershell
$env:ENERGY_DB_USERNAME = Read-Host '本机 MySQL 用户名'
$dbPassword = Read-Host '本机 MySQL 密码' -AsSecureString
$env:ENERGY_DB_PASSWORD = [Net.NetworkCredential]::new('', $dbPassword).Password
$env:ENERGY_JWT_SECRET = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
$dbName = 'solar_energy_local'
# 仅首次部署执行。脚本拒绝任何已存在的同名数据库，不会重建。
& .\scripts\init-local-db.ps1 -Database $dbName -SampleCatalog
$env:ENERGY_DB_URL = "jdbc:mysql://127.0.0.1:3306/${dbName}?useUnicode=true&characterEncoding=utf8&serverTimezone=UTC"
$env:ENERGY_REDIS_HOST = '127.0.0.1'
$env:ENERGY_REDIS_PORT = '6380'
$env:ENERGY_SERVER_PORT = '8080'
$env:SERVER_ADDRESS = '127.0.0.1'
```

确认脚本确实导入若依和 Quartz 初始化脚本，再执行 V001～V008；若中途失败，请保留失败库诊断。已有同名库时不要重跑初始化，检查它是否是本项目且版本完整，或另选 `solar_energy_` 开头的新库名。运行库、测试库和其他项目的数据库不要混用。已执行的迁移不能修改校验和或手动伪造版本。

后端也支持忽略进 Git 的 `backend/.local/backend.properties`，模板在同目录的 `backend.properties.example`。若用本地配置持久化凭据，要填写同一个新库的 JDBC URL（属性 `spring.datasource.druid.master.url`）；Java properties 的反斜线按规则转义。不要让旧配置覆盖新库环境变量。不使用原作者的配置、JWT、数据库备份和真实历史数据。本版本的演示资产是人工构造的，历史曲线为空属于预期。

## 3. 启动 WSL 中的 Redis，再启动 Java

用 `wsl --list --verbose` 确认实际发行版，例如 `Ubuntu-22.04`；上面的名字只是例子。若 Ubuntu 未安装或 Redis 命令不存在，请先安装该发行版和它的 `redis-server` 包。有可用的专用本地 Redis 时可以复用，确认端口与 `ENERGY_REDIS_PORT` 一致，避免覆写无关 Redis 的配置。下面是在**另一个终端**启动专用 6380 实例的例子（先把 `$distro` 改为实际名称，保持窗口开启）：

```powershell
$distro = 'Ubuntu-22.04'
wsl -d $distro --exec sh -c 'mkdir -p "$HOME/.local/share/solar-energy-redis"; exec redis-server --bind 127.0.0.1 --port 6380 --protected-mode yes --dir "$HOME/.local/share/solar-energy-redis" --dbfilename solar-energy.rdb'
```

分别验证 `wsl -d <实际发行版> -- redis-cli -p 6380 ping` 返回 `PONG`，以及 `Test-NetConnection 127.0.0.1 -Port 6380` 成功。只在 Linux 内 PONG、Windows 不通时，先排查 WSL 端口转发，不把 Redis 暴露到局域网。

回到保留了数据库环境变量的终端，执行：

```powershell
Set-Location -LiteralPath (Join-Path $projectRoot 'backend')
mvn package -DskipTests
# 仅在 Maven 成功且对应 JAR 存在时启动。终端保持运行。
java "-Dfile.encoding=UTF-8" -jar .\ruoyi-admin\target\ruoyi-admin.jar
```

现有的 `backend/scripts/energy/start-local.ps1` 适用于 MySQL 服务名为 `MySQL80`、已配置好 Redis 服务及对应端口的 Windows；环境不同可以按上面的前台命令运行。若重启终端，需要重新设置正确的数据库和 Redis 变量。JWT 密钥变化后要重新登录。若 Windows 锁住正在运行的 JAR，先确认具体 PID、路径和命令行，再停止本项目进程后重打包。

## 4. 启动前端

另开 PowerShell 7，从仓库根目录进入 `frontend`：

```powershell
Set-Location -LiteralPath .\frontend
npm.cmd ci
npm.cmd run build:prod
npm.cmd run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

打开 http://127.0.0.1:5173/。Vite 的 `/dev-api` 代理默认连接本机 8080。若 Vite 显示 `/captchaImage ECONNREFUSED`，先检查 `http://127.0.0.1:8080/captchaImage` 和后端日志，确认 Java 端口在监听、Redis 和数据库就绪。后端端口改变时在前端终端设置 `$env:ENERGY_DEV_PROXY_TARGET = 'http://127.0.0.1:实际端口'`，再启动 Vite；验收 URL 同步替换。

## 5. 验收并汇报

请逐项实际确认：

1. `http://127.0.0.1:8080/api/v1/energy/health/ready` 业务码 200、`ready=true`，MySQL、schema、Redis、executor 为 UP；`prediction=NOT_DELIVERED` 属于预期。
2. 直接访问后端及通过前端 `http://127.0.0.1:5173/dev-api/captchaImage` 均返回验证码，不打印其图像正文、账号密码或令牌。
3. 我用全新库的若依种子管理员 `admin / admin123` 登录并亲自填写验证码。确认首页、用户/角色/菜单管理和“能源数据 → 资产管理”可访问。演示后提醒我修改该初始密码。已有库的账号密码可能不同。
4. 用 `-SampleCatalog` 初始化时，资产管理应显示 `DEMO_PV_01`；当前版本只有资产管理前端，导入、查询、统计和导出是后端 API。不要以历史遥测缺失或无预测页面判断服务失败。
5. 给我报告实际使用的运行目录、端口、数据库名（不含密码）、成功验证项、尚未验证项及重启命令。浏览器登录或合规资料缺失时如实说明，不声称验收通过。不要清空旧库、关闭认证、上传配置或把本地服务公开到互联网。
