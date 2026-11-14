# 本机启动与基线测试

后端使用 Java 17、Maven 3.9、Windows MySQL 8、WSL Ubuntu-22.04 Redis，Redis 监听6380。无需Docker。运行命令的工作目录均为本仓库根目录。

## 本地配置

复制 `.local/backend.properties.example` 为 `.local/backend.properties`。示例文件会被Git跟踪，真实文件被忽略；已有本机配置在首次整理时已备份到 `D:\Work\GF\.agent-recovery`。不要将真实配置、备份、日志或上传文件加入Git。

```properties
spring.datasource.druid.master.username=root
spring.datasource.druid.master.password=在本机填写
token.secret=在本机生成至少32字节随机密钥
```

也可使用环境变量 `ENERGY_DB_USERNAME`、`ENERGY_DB_PASSWORD`、`ENERGY_JWT_SECRET`；可选变量为 `ENERGY_DB_URL`、`ENERGY_REDIS_HOST`、`ENERGY_REDIS_PORT`（默认6380）、`ENERGY_REDIS_PASSWORD`、`ENERGY_UPLOAD_DIR`、`ENERGY_SERVER_PORT`。不要同时在真实properties文件和环境变量中配置不同的同一凭据；本地properties由druid profile导入，因此其中Spring属性优先于该profile的YAML内变量默认值。

默认MySQL地址为本机 `ry-vue`。没有凭据时后端应启动失败，不回退为公共默认密码。数据库控制台默认关闭；确需使用时设置 `ENERGY_DRUID_MONITOR_ENABLED=true` 及 `ENERGY_DRUID_USERNAME`、`ENERGY_DRUID_PASSWORD`。业务管理页面不依赖这个控制台。

## 启动

```powershell
mvn package -DskipTests
pwsh -File .\scripts\energy\start-local.ps1
```

脚本检查已有端口、不终止其他进程，启动MySQL80和指定WSL中的Redis，验证Windows可连接Redis，以隐藏的 `/bin/sleep infinity` 进程保持指定WSL发行版，再隐藏启动本项目JAR，等待验证码及能源业务就绪接口可用。保持进程PID记录在 `runtime/wsl-keepalive.pid`；需要停止时先核对PID的命令行，避免影响其他WSL任务。启动Windows服务需要相应权限；若MySQL已运行，无需为它执行启动操作。Redis发行版或端口可通过 `-Distribution`、`-RedisPort` 指定，但必须与该发行版已配置的Redis端口一致。

默认后端地址 `http://127.0.0.1:8080`。日志位于 `runtime/backend.stdout.log`、`runtime/backend.stderr.log` 和 `runtime/logs`，PID写入 `runtime/backend.pid`。查看日志时不要把凭据或令牌复制到公开位置。密钥已从上游固定值改为本机随机值，旧JWT需要重新登录。

前端独立运行：

```powershell
cd D:\Work\GF\RuoYi-Vue3
npm run dev
```

## 独立集成测试

单元测试：`mvn test`。当前含本地配置优先级回归测试；它检查本机私有配置不会被druid profile覆盖。没有执行的业务测试不算通过。集成测试必须显式执行 `mvn verify -Penergy-it`，包含真实MySQL、Redis和随机HTTP端口，不关闭验证码、不使用H2。

使用 `scripts/energy/prepare-test-db.ps1` 创建一个**新的空测试库**，名称必须为本机 `ry_energy_*test`，用官方 `sql/ry_20260417.sql`、`sql/quartz.sql` 初始化。禁止对已有业务库运行这些含DROP TABLE的官方脚本。首轮使用 `ry_energy_baseline_test`；已有非空测试库不得直接重新导入。

测试环境变量：

```powershell
$env:ENERGY_IT_DB_URL='jdbc:mysql://127.0.0.1:3306/ry_energy_baseline_test?useUnicode=true&characterEncoding=utf8&serverTimezone=UTC'
$env:ENERGY_IT_DB_USERNAME='本机测试数据库账号'
$testPassword = Read-Host '测试数据库密码' -AsSecureString
$env:ENERGY_IT_DB_PASSWORD = [Net.NetworkCredential]::new('', $testPassword).Password
$env:ENERGY_IT_REDIS_PORT='6380'
# 仅首次创建新库执行；已有库时脚本拒绝重建
pwsh -File .\scripts\energy\prepare-test-db.ps1
mvn verify -Penergy-it
```

测试使用Redis数据库15，与默认运行库0分离。测试会产生测试库内的登录日志，不操作 `ry-vue`。`BackendBaselineIT` 检查实际连接库、缓存读写、未认证拒绝、验证码不可绕过，以及使用测试库种子管理员的登录、权限和退出令牌失效。默认密码只用于独立测试库中的官方种子账号。缺测试凭据、服务断开或不符合库名保护规则时必须失败，不跳过后宣称成功。

由于基线复用若依，HTTP状态可能为200而响应JSON中的业务code为401/500；前端按若依code语义处理。后续业务接口会明确注明两种状态。

## 停止与重新构建

只停止本项目记录的后端PID，并在停止前核对命令行对应当前JAR。可在任务管理器或PowerShell核对；不要停止所有Java进程。Windows会锁定正在运行的JAR，因此修改源码后先停止该JAR再构建。

本步仅建立运行与验收基础，不包含光伏业务接口和前端业务页面。

## WSL手动保持方式

若WSL发行版仍自动停止，可在独立PowerShell窗口执行并保持窗口打开：

```powershell
wsl -d Ubuntu-22.04 -u root -- sh -c "service redis-server start && redis-cli -p 6380 ping && exec /bin/sleep infinity"
```

另一个窗口执行 `Test-NetConnection 127.0.0.1 -Port 6380` 应为true。本轮最终基线测试是在用户保持该窗口打开时完成；未把仅一次Linux PONG当作Windows到Redis的持续可用证据。

## 2026-10-16基线验证

环境：Java17.0.19、Maven3.9.16、MySQL8、Ubuntu-22.04 Redis6380。应用库`ry-vue`保留，测试库`ry_energy_baseline_test`为本次新建，Redis测试DB15与应用DB0分离。

- `LocalConfigurationTest`：先复现本地用户名被druid默认值覆盖的失败，调整导入位置后通过。
- `BackendBaselineIT`：先确认Redis停止时引导失败；Redis连通后4项全部通过，未跳过。覆盖真实数据库/缓存、未认证拒绝、验证码不可绕过、登录/权限/退出后失效。
- 保护检查：已存在测试库拒绝重建且核心记录不变；无关进程占用端口时拒绝启动，监听进程保持运行。
- 应用库只读核对仍为2用户、2角色、85菜单、10部门。未在应用库执行重建或密码修改。
- Maven可执行JAR需要先停止再重新打包；Failsafe显式使用target/classes，避免把Boot重打包JAR误作普通测试类路径。

详细Maven和运行日志留在Git忽略的runtime目录。前端业务页面、光伏API、数据迁移和预测尚未在本步实现。

当前业务的健康、队列、备份升级和故障处理见 [operations.md](operations.md)；以上基线记录描述任务1的当时状态，完整业务验收见后续验收文档。

完整样本集成测试另需 `ENERGY_IT_SOURCE_DIR` 指向原始数据目录；当前为 `D:\Work\光伏发电`。数据阶段验收与实际中断恢复结果见 [acceptance.md](acceptance.md)，演示和只读检查见 [demo-runbook.md](demo-runbook.md)。
