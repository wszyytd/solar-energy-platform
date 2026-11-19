import { createApp } from 'vue'
import ElementPlus from 'element-plus'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import 'element-plus/dist/index.css'
import App from './App.vue'
import AppIcon from './components/AppIcon.vue'
import router from './router'
import './style.css'
import './styles/readability.css'
import { applyBrand } from './config/applyBrand'
applyBrand()
createApp(App).component('AppIcon', AppIcon).use(router).use(ElementPlus, { locale: zhCn }).mount('#app')
