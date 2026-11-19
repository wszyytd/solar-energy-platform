import { brand } from './brand'
export function applyBrand() {
  const hex = /^#[\da-f]{6}$/i.test(brand.color) ? brand.color : '#178b79'
  const rgb = [1,3,5].map(index => parseInt(hex.slice(index,index+2),16))
  const tint = (target, amount) => '#' + rgb.map(n => Math.round(n + (target - n) * amount).toString(16).padStart(2,'0')).join('')
  const style = document.documentElement.style
  style.setProperty('--el-color-primary', hex)
  for (const n of [3,5,7,8,9]) style.setProperty(`--el-color-primary-light-${n}`, tint(255,n/10))
  style.setProperty('--el-color-primary-dark-2', tint(0,.2))
  document.querySelector('link[rel="icon"]')?.setAttribute('href',brand.logo)
}
