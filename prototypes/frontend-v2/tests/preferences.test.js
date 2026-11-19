import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizePreset, loadPresets, savePresets, PRESET_KEY } from '../src/utils/workspacePreferences.js'
const sample = {id:'one',name:'光伏对照',assetId:'pv-1',date:'2026-11-16',threshold:25,reference:true,weather:false}
test('presets persist settings only, not data, tokens or reviewed flags', () => {
  let data = ''
  const storage = {setItem(key,value){assert.equal(key,PRESET_KEY);data=value},getItem(){return data}}
  savePresets(storage,[{...sample,token:'secret',rows:[1],reviewed:['x']}])
  assert.deepEqual(loadPresets(storage),[sample]); assert.equal(data.includes('secret'),false)
})
test('malformed storage, invalid dates and unsupported assets fail safely', () => {
  assert.deepEqual(loadPresets({getItem(){return '{broken'}}),[])
  assert.deepEqual(loadPresets({getItem(){throw new Error('disabled')}}),[])
  for(const change of [{date:'2026-02-30'},{assetId:'unknown'},{threshold:NaN},{name:' '}]) assert.equal(normalizePreset({...sample,...change}),null)
})
test('preset capacity is explicit and storage errors are not silently swallowed', () => {
  assert.throws(()=>savePresets({},Array(9).fill(sample)),/最多/)
  assert.throws(()=>savePresets({setItem(){throw new Error('quota')}},[sample]),/quota/)
})
