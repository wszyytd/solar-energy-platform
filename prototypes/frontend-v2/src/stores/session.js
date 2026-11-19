import { reactive } from 'vue'
const savedRole = sessionStorage.getItem('solar-demo-role')
export const session = reactive({ role: savedRole === 'admin' || savedRole === 'viewer' ? savedRole : '', mode: 'mock' })
export function signIn(role = 'admin') { session.role = role; sessionStorage.setItem('solar-demo-role', role) }
export function signOut() { session.role = ''; sessionStorage.removeItem('solar-demo-role') }
