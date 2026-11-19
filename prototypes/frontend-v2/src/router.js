import { createRouter, createWebHashHistory } from 'vue-router'
import { session } from './stores/session'
import { brand } from './config/brand'
const routes = [
 { path: '/', redirect: '/energy/cockpit' },
 { path: '/login', component: () => import('./views/LoginView.vue'), meta: { title: '登录' } },
 { path: '/overview', component: () => import('./views/OverviewView.vue'), meta: { title: '项目概览' } },
 { path: '/energy/cockpit', component: () => import('./views/CockpitView.vue'), meta: { title: '能源驾驶舱' } },
 { path: '/energy/assets', component: () => import('./views/AssetsView.vue'), meta: { title: '资产管理' } },
 { path: '/energy/import', component: () => import('./views/ImportView.vue'), meta: { title: '数据导入' } },
 { path: '/energy/history', component: () => import('./views/HistoryView.vue'), meta: { title: '历史查询' } },
 { path: '/energy/export', component: () => import('./views/ExportView.vue'), meta: { title: '导出任务' } },
 { path: '/:pathMatch(.*)*', redirect: '/energy/cockpit' },
]
const router = createRouter({ history: createWebHashHistory(), routes, scrollBehavior: () => ({ top: 0 }) })
router.beforeEach(to => {
 if (!session.role && to.path !== '/login') return { path: '/login', query: { redirect: to.fullPath } }
})
router.afterEach(to => { document.title = `${to.meta.title || '工作台'} · ${brand.name}` })
export default router
