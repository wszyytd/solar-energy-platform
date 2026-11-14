<template>
  <div class="app-container">
    <el-alert v-if="loadError" :title="loadError" type="error" :closable="false" show-icon class="mb16">
      <template #default>
        <el-button link type="primary" @click="initialize">重新加载</el-button>
      </template>
    </el-alert>

    <el-form ref="queryRef" :model="queryParams" :inline="true" v-show="showSearch" label-width="80px">
      <el-form-item label="服务区" prop="serviceAreaId">
        <el-select v-model="queryParams.serviceAreaId" placeholder="全部服务区" clearable filterable style="width: 230px">
          <el-option v-for="area in areas" :key="area.serviceAreaId" :label="areaLabel(area)" :value="area.serviceAreaId" />
        </el-select>
      </el-form-item>
      <el-form-item label="资产类型" prop="assetType">
        <el-select v-model="queryParams.assetType" placeholder="全部类型或输入类型编码" clearable filterable allow-create default-first-option style="width: 240px">
          <el-option v-for="type in typeOptions" :key="type.value" :label="type.label" :value="type.value" />
        </el-select>
      </el-form-item>
      <el-form-item label="资产编码" prop="assetCode">
        <el-input v-model="queryParams.assetCode" placeholder="请输入完整资产编码" clearable maxlength="128" style="width: 220px" @keyup.enter="handleQuery" />
      </el-form-item>
      <el-form-item>
        <el-button type="primary" icon="Search" @click="handleQuery">搜索</el-button>
        <el-button icon="Refresh" @click="resetQuery">重置</el-button>
      </el-form-item>
    </el-form>

    <el-row :gutter="10" class="mb8">
      <el-col :span="1.5">
        <el-button v-hasPermi="['energy:asset:add']" type="primary" plain icon="Plus" :disabled="!areas.length" @click="handleAdd">新增资产</el-button>
      </el-col>
      <right-toolbar v-model:showSearch="showSearch" @queryTable="initialize" />
    </el-row>

    <el-table v-loading="loading" :data="assets" row-key="assetId" :empty-text="loadError ? '数据加载失败，请重试' : '暂无符合条件的资产'">
      <el-table-column label="编号" prop="assetId" width="85" align="center" />
      <el-table-column label="资产编码" prop="assetCode" min-width="175" show-overflow-tooltip />
      <el-table-column label="资产名称" prop="assetName" min-width="180" show-overflow-tooltip />
      <el-table-column label="服务区" min-width="180" show-overflow-tooltip>
        <template #default="scope">{{ areaName(scope.row.serviceAreaId) }}</template>
      </el-table-column>
      <el-table-column label="资产类型" min-width="150" show-overflow-tooltip>
        <template #default="scope">{{ typeLabel(scope.row.assetType) }}</template>
      </el-table-column>
      <el-table-column label="状态" width="100" align="center">
        <template #default="scope">
          <el-tag v-if="scope.row.status === 'ACTIVE'" type="success">启用</el-tag>
          <el-tag v-else-if="scope.row.status === 'INACTIVE'" type="info">停用</el-tag>
          <span v-else>{{ scope.row.status }}</span>
        </template>
      </el-table-column>
      <el-table-column v-if="canEdit" label="操作" width="100" align="center" fixed="right">
        <template #default="scope">
          <el-button v-hasPermi="['energy:asset:edit']" link type="primary" icon="Edit" @click="handleEdit(scope.row)">编辑</el-button>
        </template>
      </el-table-column>
    </el-table>

    <pagination v-show="total > 0" :total="total" :page-sizes="[10, 20, 50, 100]" v-model:page="queryParams.pageNum" v-model:limit="queryParams.pageSize" @pagination="getList" />

    <el-dialog v-model="open" :title="editingId ? '编辑资产' : '新增资产'" width="560px" append-to-body :close-on-click-modal="false" :close-on-press-escape="!saving" :show-close="!saving" @closed="clearValidation">
      <el-alert v-if="saveError" :title="saveError" type="error" :closable="false" show-icon class="mb16" />
      <el-form ref="assetRef" :model="form" :rules="rules" label-width="90px" :disabled="saving">
        <el-form-item label="服务区" prop="serviceAreaId">
          <el-select v-model="form.serviceAreaId" placeholder="请选择服务区" filterable style="width: 100%">
            <el-option v-for="area in areas" :key="area.serviceAreaId" :label="areaLabel(area)" :value="area.serviceAreaId" />
          </el-select>
        </el-form-item>
        <el-form-item label="资产编码" prop="assetCode">
          <el-input v-model="form.assetCode" placeholder="全局唯一，最多128个字符" maxlength="128" show-word-limit />
        </el-form-item>
        <el-form-item label="资产名称" prop="assetName">
          <el-input v-model="form.assetName" placeholder="请输入资产名称" maxlength="256" />
        </el-form-item>
        <el-form-item label="资产类型" prop="assetType">
          <el-select v-model="form.assetType" placeholder="选择类型或输入类型编码" filterable allow-create default-first-option style="width: 100%">
            <el-option v-for="type in typeOptions" :key="type.value" :label="type.label" :value="type.value" />
          </el-select>
        </el-form-item>
        <el-form-item label="状态" prop="status">
          <el-radio-group v-model="form.status">
            <el-radio value="ACTIVE">启用</el-radio>
            <el-radio value="INACTIVE">停用</el-radio>
          </el-radio-group>
        </el-form-item>
      </el-form>
      <p class="form-tip">资产编码用于匹配导入数据。已有关联关系的电表不能直接变更服务区或类型。</p>
      <template #footer>
        <el-button type="primary" :loading="saving" @click="submitForm">保存</el-button>
        <el-button :disabled="saving" @click="open = false">取消</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup name="EnergyAssets">
import { listServiceAreas, listAssets, createAsset, updateAsset } from '@/api/energy/assets'

const { proxy } = getCurrentInstance()
const areas = ref([])
const assets = ref([])
const total = ref(0)
const loading = ref(true)
const areaError = ref('')
const listError = ref('')
const loadError = computed(() => areaError.value || listError.value)
const showSearch = ref(true)
const open = ref(false)
const saving = ref(false)
const saveError = ref('')
const editingId = ref(null)
const queryParams = reactive({ pageNum: 1, pageSize: 20, serviceAreaId: undefined, assetType: undefined, assetCode: undefined })
const form = reactive(emptyForm())
const canEdit = computed(() => proxy.$auth.hasPermi('energy:asset:edit'))
const knownTypes = [
  { value: 'pv_generation_station', label: '光伏电站' },
  { value: 'inverter', label: '逆变器' },
  { value: 'energy_meter', label: '用能电表' },
  { value: 'aggregate_meter', label: '汇总电表' },
  { value: 'service_area_aggregate', label: '服务区汇总' }
]
const typeOptions = computed(() => {
  const options = [...knownTypes]
  const types = new Set(options.map(option => option.value))
  for (const type of [...assets.value.map(asset => asset.assetType), form.assetType, queryParams.assetType]) {
    if (type && !types.has(type)) {
      options.push({ value: type, label: type })
      types.add(type)
    }
  }
  return options
})
const trimmedRequired = (_rule, value, callback) => callback(typeof value === 'string' && value.trim() ? undefined : new Error('请输入非空内容'))
const rules = {
  serviceAreaId: [{ required: true, message: '请选择服务区', trigger: 'change' }],
  assetCode: [{ required: true, validator: trimmedRequired, trigger: 'blur' }, { max: 128, message: '资产编码最多128个字符', trigger: 'blur' }],
  assetName: [{ required: true, validator: trimmedRequired, trigger: 'blur' }, { max: 256, message: '资产名称最多256个字符', trigger: 'blur' }],
  assetType: [{ required: true, pattern: /^[A-Za-z][A-Za-z0-9_]{0,63}$/, message: '类型编码须以字母开头，仅含字母、数字或下划线，最多64位', trigger: 'change' }],
  status: [{ required: true, message: '请选择状态', trigger: 'change' }]
}
let listSequence = 0

function emptyForm() {
  return { serviceAreaId: undefined, assetCode: '', assetName: '', assetType: '', status: 'ACTIVE' }
}
function areaLabel(area) { return `${area.areaName} (${area.areaCode})` }
function areaName(id) { return areas.value.find(area => area.serviceAreaId === id)?.areaName || `服务区 #${id}` }
function typeLabel(value) { return knownTypes.find(type => type.value === value)?.label || value }
function clearValidation() { proxy.$refs.assetRef?.clearValidate() }

async function loadAreas() {
  try {
    const response = await listServiceAreas()
    areas.value = response.data
    areaError.value = ''
  } catch {
    areaError.value = '服务区加载失败，请重新加载。'
  }
}
async function getList() {
  const sequence = ++listSequence
  loading.value = true
  try {
    const response = await listAssets({ ...queryParams, assetCode: queryParams.assetCode?.trim() || undefined })
    if (sequence !== listSequence) return
    assets.value = response.rows
    total.value = response.total
    listError.value = ''
  } catch {
    if (sequence !== listSequence) return
    assets.value = []
    total.value = 0
    listError.value = '资产列表加载失败，请重新加载。'
  } finally {
    if (sequence === listSequence) loading.value = false
  }
}
async function initialize() { await Promise.all([loadAreas(), getList()]) }
function handleQuery() { queryParams.pageNum = 1; getList() }
function resetQuery() {
  proxy.resetForm('queryRef')
  handleQuery()
}
function handleAdd() {
  editingId.value = null
  Object.assign(form, emptyForm(), { serviceAreaId: queryParams.serviceAreaId })
  saveError.value = ''
  open.value = true
  nextTick(clearValidation)
}
function handleEdit(row) {
  editingId.value = row.assetId
  Object.assign(form, { serviceAreaId: row.serviceAreaId, assetCode: row.assetCode, assetName: row.assetName, assetType: row.assetType, status: row.status })
  saveError.value = ''
  open.value = true
  nextTick(clearValidation)
}
async function submitForm() {
  if (saving.value) return
  const valid = await proxy.$refs.assetRef.validate().catch(() => false)
  if (!valid) return
  saving.value = true
  saveError.value = ''
  try {
    const payload = { ...form, assetCode: form.assetCode.trim(), assetName: form.assetName.trim() }
    const response = editingId.value ? await updateAsset(editingId.value, payload) : await createAsset(payload)
    if (!editingId.value) {
      Object.assign(queryParams, { pageNum: 1, serviceAreaId: undefined, assetType: undefined, assetCode: response.data.assetCode })
    }
    proxy.$modal.msgSuccess(editingId.value ? '资产修改成功' : '资产新增成功')
    open.value = false
    await getList()
  } catch {
    saveError.value = '保存失败，请根据页面错误提示检查后重试。'
  } finally {
    saving.value = false
  }
}

initialize()
</script>

<style scoped>
.mb16 { margin-bottom: 16px; }
.form-tip { margin: 0; color: var(--el-text-color-secondary); font-size: 13px; line-height: 1.7; }
</style>
