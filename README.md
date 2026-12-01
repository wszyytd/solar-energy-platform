# 光伏与用能数据管理系统

**本分支设计评审**：[场景大屏、历史明细与演示入口（V4）](design/service-area-v4/README.md)。浏览器离线打开即可体验；这份模拟历史数据原型与下方的正式部署分开。

前后端可在 Windows 本机运行：Java 17 / Spring Boot 3、Vue 3、MySQL 8、WSL 2 Ubuntu Redis。无需 Docker。分享版基于已验收的后端 `8cb7b5ab` 和前端 `f6a5de2`，保留各自的 MIT 许可证。此仓库是两个独立开发仓库的分享快照。

已接入能源资产管理页面。文件导入、历史曲线与用能统计、异步 CSV 导出可通过后端 API 使用；对应前端页面及预测接入未随此版本交付。

- [发给部署 AI 的完整提示词](AI-DEPLOYMENT-PROMPT.md)
- [后端接口与演示](backend/docs/energy/demo-runbook.md)
- [前端资产页面说明](frontend/docs/energy-assets.md)

首次部署请按提示词创建新的 MySQL 库，并应用 V001～V008。不要向已有数据库执行完整初始化脚本。仓库不含真实数据、私有配置、数据库备份或构建产物；初始化脚本可选创建一条明确标注的演示资产，用于确认前后端联通。

分享快照验证：Windows 本机全新库初始化和重跑防护通过，Maven 打包及 `npm ci` / 前端生产构建通过；Java 就绪探针、Vite 代理验证码、管理员登录、用户/角色/菜单接口、能源导航及演示资产读取、退出后令牌失效均通过 HTTP 实测。部署到另一台电脑时仍需按提示词验收。

## 前端 V2 交互原型（待评审）

[独立 MOCK 原型与启动说明](prototypes/frontend-v2/README.md) 用于评审驾驶舱、导入、查询和导出交互。它不替换正式 `frontend`，尚未完成真实 API 联调；后端、已有资产页和许可证均保持不变。
