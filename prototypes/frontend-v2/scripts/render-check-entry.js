import { createSSRApp } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { createRouter, createMemoryHistory } from 'vue-router'
import ElementPlus, { ID_INJECTION_KEY, ZINDEX_INJECTION_KEY } from 'element-plus'
import CockpitView from '../src/views/CockpitView.vue'
import AppIcon from '../src/components/AppIcon.vue'

export async function renderCockpit(query) {
  const router=createRouter({history:createMemoryHistory(),routes:[{path:'/energy/cockpit',component:CockpitView}]})
  await router.push({path:'/energy/cockpit',query});await router.isReady()
  const app=createSSRApp(CockpitView)
  app.use(router).use(ElementPlus).component('AppIcon',AppIcon)
  app.provide(ID_INJECTION_KEY,{prefix:9000,current:0})
  app.provide(ZINDEX_INJECTION_KEY,{current:0})
  return renderToString(app)
}
