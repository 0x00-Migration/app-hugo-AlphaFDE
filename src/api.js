export class ApiError extends Error {
  constructor(message, { code = 'request_failed', status = 0 } = {}) {
    super(message)
    this.name = 'ApiError'
    this.code = code
    this.status = status
  }
}

async function parse(response) {
  const type = response.headers.get('content-type') ?? ''
  let data = null
  if (type.includes('application/json')) {
    data = await response.json().catch(() => null)
  }
  if (!response.ok) {
    const error = data?.error
    throw new ApiError(error?.message || `请求失败（HTTP ${response.status}）。请稍后重试。`, {
      code: error?.code || 'http_error',
      status: response.status,
    })
  }
  return data
}

export const api = {
  get(path) {
    return fetch(path, { headers: { accept: 'application/json' } }).then(parse)
  },
  send(path, method, body) {
    return fetch(path, {
      method,
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(body ?? {}),
    }).then(parse)
  },
}
