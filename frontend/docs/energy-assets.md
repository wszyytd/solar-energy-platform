# 能源资产管理

本步接入现有Java后端的真实资产目录，沿用若依界面、动态路由和权限。入口为“能源数据 → 资产管理”，路径 `/energy/assets`。

## 运行

先启动配套Java后端（8080、MySQL、WSL Redis6380），并在后端仓库使用既有增量迁移工具应用 `V008__asset_management_menu.sql`。不要重复导入若依初始化SQL。已有用户登录页面刷新后获取新增菜单。

```powershell
cd D:\Work\GF\RuoYi-Vue3
npm run dev
```

打开终端打印的Local地址；本机为 `http://localhost/energy/assets`。开发请求经现有 `/dev-api` 代理访问后端，不在前端写数据库凭据或JWT密钥。

## 使用

按服务区、类型或完整编码查询，支持分页及重置。管理员可新增、编辑资产；新建完成后自动按新编码查询。资产类型支持已有类型及合法自定义编码，状态为启用/停用。

资产编码用于后续文件映射，应保持稳定。重复编码会被拒绝；已在汇总成员关系中的资产不能直接更改服务区/类型。失败时表单保留，按错误提示修正。

超级管理员可维护；energy_viewer可查询，写按钮按既有 `v-hasPermi` 隐藏。自定义角色需分配父菜单和资产页面，并持有 `energy:area:list` / `energy:asset:list`；维护另需 `energy:asset:add` / `energy:asset:edit`。所有写权限最终由后端校验。

API模块：`src/api/energy/assets.js`。页面：`src/views/energy/assets/index.vue`。复用现有请求拦截器，不升级或新增依赖。

## 验证

```powershell
npm run build:prod
```

浏览器已实际验证真实列表13条、编码及类型筛选、空状态、重置、表单必填、新增/编辑、重复编码拒绝及分页。本轮临时资产已清理，原13个资产与遥测保持；真实查看者API读成功、写403，临时账号已清理。完整记录见配套后端 `docs/energy/asset-ui.md`。

后续页面为数据导入、历史曲线/统计和导出任务，当前还未接入。预测等待算法服务。
