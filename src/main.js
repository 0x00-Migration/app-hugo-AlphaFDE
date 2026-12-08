const runtimeInfo = document.querySelector('#runtime-info')
try {
  const response = await fetch('/api/health')
  const health = await response.json()
  runtimeInfo.textContent = health.ok ? '本地 Hugo 运行时已连接' : '本地运行时未响应'
} catch (error) {
  runtimeInfo.textContent = '无法连接本地运行时'
}
