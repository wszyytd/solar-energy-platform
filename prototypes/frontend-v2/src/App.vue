<script setup>
import { ref, watch, onMounted, onBeforeUnmount } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { brand } from './config/brand'
import { session, signIn, signOut } from './stores/session'
import CommandPalette from './components/CommandPalette.vue'
const router = useRouter(), route = useRoute()
const guideOpen = ref(false), mobileOpen = ref(false)
const commandOpen = ref(false)
const navigation = [
 { path: '/energy/assets', label: '资产管理', icon: 'assets' },
 { path: '/energy/import', label: '数据导入', icon: 'upload' },
 { path: '/energy/history', label: '历史查询', icon: 'chart' },
 { path: '/energy/export', label: '导出任务', icon: 'download' },
]
function accountAction(action) { if(action==='logout') { signOut(); router.push('/login') } else { signIn(action) } }
watch(() => route.fullPath, () => { mobileOpen.value = false })
function openCommand(event) {
  if (session.role && !event.isComposing && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); commandOpen.value = !commandOpen.value }
}
watch(() => session.role, () => { commandOpen.value = false })
onMounted(() => document.addEventListener('keydown', openCommand))
onBeforeUnmount(() => document.removeEventListener('keydown', openCommand))
</script>
<template>
  <router-view v-if="route.path === '/login'"/>
  <div v-else class="workspace-shell">
    <div v-if="mobileOpen" class="sidebar-shade" @click="mobileOpen = false"></div>
    <aside class="sidebar" :class="{ 'is-open': mobileOpen }">
      <router-link to="/energy/cockpit" class="brand-block"><span class="brand-mark"><img :src="brand.logo" alt="" width="39" height="39"/></span><span><strong>{{ brand.shortName }}</strong><small>{{ brand.englishName }}</small></span></router-link>
      <div class="workspace-label"><span class="green-dot"></span> 国创项目工作空间 <span class="workspace-chip">DEMO</span></div>
      <nav aria-label="主导航">
        <router-link to="/energy/cockpit" class="nav-item"><AppIcon name="grid"/><span>能源驾驶舱</span><span class="nav-new">NEW</span></router-link>
        <router-link to="/overview" class="nav-item"><AppIcon name="home"/><span>项目概览</span></router-link>
        <p class="nav-label">能源数据 <span>DATA MANAGEMENT</span></p>
        <router-link v-for="item in navigation" :key="item.path" :to="item.path" class="nav-item"><AppIcon :name="item.icon"/><span>{{ item.label }}</span><span v-if="route.path === item.path" class="nav-active-dot"></span></router-link>
      </nav>
      <div class="sidebar-bottom"><div class="prototype-card"><span class="prototype-icon"><AppIcon name="leaf" :size="18"/></span><strong>从数据，到更好的能源决策</strong><p>连接资产 · 沉淀数据 · 看见价值</p><span class="stage-tag">V2 · 关联分析与问题溯源</span></div><button class="sidebar-help" @click="guideOpen = true"><AppIcon name="help" :size="18"/> 原型使用说明 <AppIcon name="chevron-right" :size="16"/></button><span class="sidebar-version">{{ brand.version }} <span>MOCK</span></span></div>
    </aside>
    <div class="main-shell">
      <header class="topbar"><div class="breadcrumb"><button class="mobile-toggle icon-button" aria-label="展开导航" @click="mobileOpen = !mobileOpen"><AppIcon name="menu"/></button><AppIcon name="home" :size="17"/><span class="breadcrumb-divider">/</span><span v-if="route.path.startsWith('/energy')">能源数据</span><span v-if="route.path.startsWith('/energy')" class="breadcrumb-divider">/</span><strong>{{ route.meta.title }}</strong></div><div class="header-right"><button class="global-command" aria-label="搜索页面和资产" @click="commandOpen = true"><AppIcon name="search" :size="15"/><span>搜索页面、资产…</span><kbd>Ctrl K</kbd></button><span class="demo-pill"><i></i> 模拟数据演示</span><button class="icon-button guide-button" aria-label="使用说明" @click="guideOpen = true"><AppIcon name="help"/></button><span class="header-divider"></span><el-dropdown trigger="click" @command="accountAction"><button class="account-button"><span class="avatar">{{ session.role === 'admin' ? '管' : '阅' }}</span><span>{{ session.role === 'admin' ? '管理员' : '查看者' }}<small>演示账号</small></span><AppIcon name="chevron-down" :size="14"/></button><template #dropdown><el-dropdown-menu><el-dropdown-item command="admin">切换管理员演示</el-dropdown-item><el-dropdown-item command="viewer">切换查看者演示</el-dropdown-item><el-dropdown-item command="logout" divided>退出演示</el-dropdown-item></el-dropdown-menu></template></el-dropdown></div></header>
      <main class="main-content"><router-view :key="session.role"/></main>
      <footer class="workspace-footer"><span>{{ brand.name }}</span><span>{{ brand.team }}<b>·</b> 数据仅供界面演示</span></footer>
    </div>
    <el-dialog v-model="guideOpen" title="关于这个演示版本" width="580px" align-center>
      <div class="guide-content"><span class="tag">Vue 3 + Element Plus + ECharts</span><h3>先确认体验，再接入真实数据</h3><p>V2 新增能源驾驶舱、关联对照、时刻透镜、规则线索、精准溯源与本机方案。所有资产、任务、曲线与导出文件均为模拟数据。刷新会重置业务演示数据；账号仅用于展示按钮权限，不是真实鉴权。</p><ol><li>资产管理：筛选演示资产，试用新增与编辑。</li><li>数据导入：查看任务、错误和执行历史；文件不发往任何服务器。</li><li>历史查询：切换光伏与用能样例，查看缺口、统计和数据明细。</li><li>导出任务：从查询页申请本次演示 CSV，或按任务编号查询。</li></ol><p class="guide-note">真实联调仍需：原仓库及接口契约、后端地址、管理员/查看者账号、脱敏样例和预期结果。合成对照不是真实预测；实际模型仍待算法组接入。Ctrl + K 可搜索页面与资产。</p></div>
      <template #footer><el-button type="primary" @click="guideOpen = false">知道了</el-button></template>
    </el-dialog>
    <CommandPalette v-model="commandOpen" />
  </div>
</template>

