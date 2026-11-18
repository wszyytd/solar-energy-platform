<script setup>
import { computed, nextTick, ref, useId, watch } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { assets } from '../api/energy/catalog.js'
import { session } from '../stores/session.js'
import { buildCommands, groupCommands, moveSelection, searchCommands } from '../utils/commands.js'

defineOptions({ name: 'CommandPalette' })
const props = defineProps({ modelValue: { type: Boolean, default: false } })
const emit = defineEmits(['update:modelValue'])
const router = useRouter()
const input = ref(null)
const resultsElement = ref(null)
const query = ref('')
const selectedIndex = ref(0)
const navigating = ref(false)
const prefix = `energy-command-${useId()}`
const listboxId = `${prefix}-results`
const helperId = `${prefix}-help`
const commands = computed(() => buildCommands({ role: session.role, assets }))
const results = computed(() => searchCommands(commands.value, query.value))
const groups = computed(() => {
  let index = 0
  return groupCommands(results.value).map(group => ({ ...group, items: group.items.map(command => ({ ...command, index: index++ })) }))
})
const options = computed(() => groups.value.flatMap(group => group.items))
const activeOptionId = computed(() => options.value[selectedIndex.value] ? `${prefix}-option-${selectedIndex.value}` : undefined)

function close() { emit('update:modelValue', false) }
function focusSearch() { if (props.modelValue) input.value?.focus({ preventScroll: true }) }
function reset() { query.value = ''; selectedIndex.value = 0; navigating.value = false }
async function activate(command) {
  if (!command || navigating.value) return
  // Re-resolve the command so a stale row cannot execute after a role change.
  const current = commands.value.find(item => item.id === command.id)
  if (!current) return
  navigating.value = true
  close()
  try { await router.push(current.to) }
  catch { ElMessage.error('页面暂未打开，请稍后重试') }
  finally { navigating.value = false }
}
function onKeydown(event) {
  if (event.isComposing || event.keyCode === 229) return
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault(); event.stopPropagation()
    selectedIndex.value = moveSelection(selectedIndex.value, event.key === 'ArrowDown' ? 1 : -1, options.value.length)
  } else if (event.key === 'Enter' && event.target === input.value) {
    event.preventDefault(); event.stopPropagation()
    activate(options.value[selectedIndex.value])
  } else if (event.key === 'Escape') {
    event.preventDefault(); event.stopPropagation(); close()
  }
}
watch(() => props.modelValue, open => { if (open) reset() })
watch(results, () => { selectedIndex.value = results.value.length ? 0 : -1 })
watch(selectedIndex, async index => {
  await nextTick()
  if (!props.modelValue || index < 0) return
  resultsElement.value?.querySelector(`[data-command-index="${index}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'auto' })
})
</script>

<template>
  <div class="command-host" @keydown="onKeydown">
  <el-dialog
    :model-value="modelValue" title="快速导航" width="640px" top="12vh" class="command-dialog"
    :show-close="false" :close-on-press-escape="false" destroy-on-close
    @update:model-value="emit('update:modelValue', $event)" @opened="focusSearch"
  >
    <template #header><span class="command-sr-only">快速导航 · 搜索页面、场景或资产</span></template>
    <div class="command-palette">
      <div class="command-search">
        <span class="search-symbol"><AppIcon name="search" :size="23" /></span>
        <input
          ref="input" v-model="query" class="command-input" type="text" placeholder="搜索页面、场景或资产编码…"
          autocomplete="off" spellcheck="false" aria-label="搜索页面、场景或资产" role="combobox"
          aria-autocomplete="list" :aria-expanded="modelValue" :aria-controls="listboxId"
          :aria-activedescendant="activeOptionId" :aria-describedby="helperId"
        />
        <button class="close-key" type="button" aria-label="关闭快速导航" @click="close">ESC</button>
      </div>
      <div class="search-context"><span class="context-dot" /><span>{{ query.trim() ? `找到 ${options.length} 个相关入口` : '从一个想法，直达下一步操作' }}</span><span class="navigation-only">只导航，不创建任务</span></div>
      <div ref="resultsElement" :id="listboxId" class="command-results" role="listbox" aria-label="快速导航结果">
        <div v-for="group in groups" :key="group.id" class="command-group" role="group" :aria-labelledby="`${prefix}-group-${group.id}`">
          <h3 :id="`${prefix}-group-${group.id}`" class="group-label">{{ group.label }}<span>{{ group.items.length }}</span></h3>
          <button
            v-for="command in group.items" :key="command.id" :id="`${prefix}-option-${command.index}`"
            type="button" role="option" class="command-option" :class="{ 'is-selected': command.index === selectedIndex }"
            :aria-selected="command.index === selectedIndex" tabindex="-1" :data-command-index="command.index"
            @pointermove="selectedIndex = command.index" @mousedown.prevent @click="activate(command)"
          >
            <span class="command-icon" :class="{ 'scenario-icon': group.id === 'scenarios', 'asset-icon': group.id === 'assets' }"><AppIcon :name="command.icon" :size="20" /></span>
            <span class="command-copy"><strong>{{ command.title }}</strong><small>{{ command.description }}</small></span>
            <span v-if="command.index === selectedIndex" class="return-symbol" aria-hidden="true">↵</span>
            <AppIcon v-else class="option-arrow" name="chevron-right" :size="15" />
          </button>
        </div>
        <div v-if="!options.length" class="command-empty" role="status">
          <span class="empty-symbol"><AppIcon name="search" :size="27" /></span>
          <h3>还没有匹配的入口</h3>
          <p>试试「功率」「energy」或资产编码<br><span class="code-example">DEMO_PV_01</span></p>
          <button type="button" @click="query = ''; focusSearch()">清空搜索</button>
        </div>
      </div>
      <div :id="helperId" class="command-footer"><div class="keyboard-hints"><span><kbd>↑</kbd><kbd>↓</kbd>选择</span><span><kbd>↵</kbd>打开</span><span><kbd>esc</kbd>关闭</span></div><span class="command-scope">{{ session.role === 'admin' ? '管理员' : '查看者' }} · 本地演示</span></div>
      <span class="command-sr-only" aria-live="polite">{{ options.length ? `找到 ${options.length} 个结果` : '没有匹配结果' }}</span>
    </div>
  </el-dialog>
  </div>
</template>

<style scoped>
:deep(.command-dialog){padding:0!important;overflow:hidden;border-radius:15px;box-shadow:0 24px 90px #102e2c2e;max-width:calc(100vw - 28px)}
:deep(.command-dialog .el-dialog__header){padding:0;margin:0;height:0;overflow:hidden}
:deep(.command-dialog .el-dialog__body){padding:0}
.command-palette{color:#314d47;background:#fff;border-radius:15px;overflow:hidden}
.command-search{display:flex;align-items:center;gap:14px;padding:21px 23px 18px;border-bottom:1px solid #edf1ee}
.search-symbol{color:#5b9c8a;display:flex;flex-shrink:0}
.command-input{border:0;background:transparent;outline:none;box-shadow:none;color:#284e42;min-width:0;width:100%;height:32px;font-size:16px;letter-spacing:.1px;font-weight:400}
.command-input::placeholder{color:#9aa9a1;font-size:14px}
.close-key{border:1px solid #e5ebe6;background:#fafbf9;color:#a0ada5;border-radius:5px;padding:4px 6px;font-size:9px;letter-spacing:.3px;cursor:pointer;flex-shrink:0}
.close-key:hover{border-color:#bfd6c9;color:#54846e}
.search-context{display:flex;align-items:center;gap:6px;padding:13px 23px 6px;font-size:10px;color:#9aa99e;line-height:1.5}
.context-dot{height:4px;width:4px;background:#8ab49e;border-radius:50%;flex-shrink:0}
.navigation-only{margin-left:auto;color:#b0b9b1;font-size:9px}
.command-results{padding:0 11px 10px;max-height:min(450px,calc(100dvh - 280px));overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:#dfe8e1 transparent}
.command-group{margin-top:13px}
.group-label{display:flex;align-items:center;gap:7px;margin:0;padding:0 13px 9px;font-size:10px;font-weight:500;color:#98a69b;letter-spacing:.5px}
.group-label>span{font-size:8px;color:#b0bdb2;background:#f3f6f1;padding:1px 4px;border-radius:3px;font-weight:400}
.command-option{width:100%;display:flex;align-items:center;gap:12px;text-align:left;background:transparent;border:1px solid transparent;border-radius:8px;padding:11px 12px;cursor:pointer;transition:background .1s,border-color .1s;color:#607e6d;outline-offset:-2px}
.command-option.is-selected{background:#edf6f0;border-color:#e1eee5}
.command-icon{height:34px;width:34px;display:grid;place-items:center;border:1px solid #e8eee8;border-radius:8px;background:#fafcf9;color:#7d9b87;flex-shrink:0}
.is-selected .command-icon{background:#fff;border-color:#d2e7d9;color:#3e9070}
.scenario-icon{color:#8b9e87;background:#f9faf5;border-color:#eaeee2}
.asset-icon{color:#a49b72;background:#fcfaf4;border-color:#eee9dd}
.command-copy{display:flex;flex:1;min-width:0;flex-direction:column;gap:4px}
.command-copy strong{font-size:12px;color:#456351;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.command-copy small{font-size:10px;color:#9dab9e;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;line-height:1.5}
.is-selected .command-copy strong{color:#287d59}
.is-selected .command-copy small{color:#7da08b}
.return-symbol{font-size:17px;line-height:1;color:#6d9a7d;background:#fff;border:1px solid #d7e8da;border-radius:4px;padding:2px 6px;margin-right:2px;flex-shrink:0}
.option-arrow{color:#b5c3b7;margin-right:5px;flex-shrink:0}
.command-footer{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:13px 23px;background:#fafcf9;border-top:1px solid #eaf0e8;font-size:9px;color:#a0afa1}
.keyboard-hints{display:flex;align-items:center;gap:14px}
.keyboard-hints>span{display:flex;align-items:center;gap:4px}
kbd{font-family:inherit;font-size:9px;font-weight:400;min-width:17px;display:inline-flex;align-items:center;justify-content:center;height:18px;border:1px solid #dfe8de;border-radius:4px;background:#fff;color:#9bab99;padding:0 3px;box-shadow:0 1px 0 #e6ede3}
.command-scope{color:#a8b4a6;white-space:nowrap;font-size:9px}
.command-empty{display:flex;align-items:center;justify-content:center;flex-direction:column;padding:41px 20px 45px;text-align:center}
.empty-symbol{height:59px;width:59px;border-radius:16px;display:grid;place-items:center;background:#f2f7f0;color:#91af95;margin-bottom:12px}
.command-empty h3{font-size:15px;color:#6d846b;font-weight:500;margin:8px 0}
.command-empty p{font-size:11px;line-height:1.9;color:#a0afa0;margin:0 0 18px}
.code-example{font-family:Consolas,monospace;font-size:10px;color:#92a38e}
.command-empty>button{border:1px solid #dce8d9;background:#f8fbf6;color:#72916c;border-radius:5px;padding:6px 12px;font-size:10px;cursor:pointer}
.command-sr-only{position:absolute!important;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
@media(max-width:580px){.command-search{padding:17px 17px 15px;gap:10px}.command-input{font-size:15px}.command-input::placeholder{font-size:12px}.search-context{padding-left:17px;padding-right:17px}.navigation-only{display:none}.command-results{max-height:min(450px,calc(100dvh - 245px));padding-left:7px;padding-right:7px}.command-option{padding:10px 9px}.command-footer{padding:12px 16px}.keyboard-hints{gap:9px}.command-scope{font-size:8px}.command-copy small{font-size:9px}}
@media(prefers-reduced-motion:reduce){.command-option{transition:none}}
</style>
