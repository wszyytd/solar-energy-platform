import request from '@/utils/request'

export function listServiceAreas() {
  return request({ url: '/api/v1/energy/service-areas', method: 'get' })
}

export function listAssets(params) {
  return request({ url: '/api/v1/energy/assets', method: 'get', params })
}

export function createAsset(data) {
  return request({ url: '/api/v1/energy/assets', method: 'post', data })
}

export function updateAsset(assetId, data) {
  return request({ url: `/api/v1/energy/assets/${assetId}`, method: 'put', data })
}
