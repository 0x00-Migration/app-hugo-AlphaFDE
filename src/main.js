import { api } from './api.js'
import './actions.js'

const VIEWPORT_LABELS = { desktop: '桌面', tablet: '平板', phone: '手机' }

const state = {
  app: null,
  sites: [],
  site: null,
  post: null,
  issues: [],
  lastBuild: null,
  lastExport: null,
  viewport: localStorage.getItem('hugo-studio:viewport') || 'desktop',
  dirty: false,
  previewRunning: false,
  previewPath: '/',
}

const el = {
  runtimeInfo: document.querySelector('#runtime-info'),
  siteList: document.querySelector('#site-list'),
  siteListEmpty: document.querySelector('#site-list-empty'),
  newSiteButton: document.querySelector('#new-site-button'),
  welcomeNewSite: document.querySelector('#welcome-new-site'),
  welcome: document.querySelector('#welcome'),
  workspace: document.querySelector('#workspace'),
  siteTitle: document.querySelector('#site-title'),
  siteMeta: document.querySelector('#site-meta'),
  themeSelect: document.querySelector('#theme-select'),
  switchThemeButton: document.querySelector('#switch-theme-button'),
  newPostButton: document.querySelector('#new-post-button'),
  buildButton: document.querySelector('#build-button'),
  exportButton: document.querySelector('#export-button'),
  globalStatus: document.querySelector('#global-status'),
  postList: document.querySelector('#post-list'),
  postTitle: document.querySelector('#post-title'),
  postPath: document.querySelector('#post-path'),
  postContent: document.querySelector('#post-content'),
  savePostButton: document.querySelector('#save-post-button'),
  saveState: document.querySelector('#save-state'),
  editorStatus: document.querySelector('#editor-status'),
  previewStatus: document.querySelector('#preview-status'),
  previewFrame: document.querySelector('#preview-frame'),
  previewFrameWrap: document.querySelector('#preview-frame-wrap'),
  previewRestartButton: document.querySelector('#preview-restart-button'),
  viewportButtons: [...document.querySelectorAll('[data-viewport]')],
  checkButton: document.querySelector('#check-button'),
  checkSummary: document.querySelector('#check-summary'),
  checkList: document.querySelector('#check-list'),
  fixFieldsButton: document.querySelector('#fix-fields-button'),
  buildSummary: document.querySelector('#build-summary'),
  buildLog: document.querySelector('#build-log'),
  openOutputButton: document.querySelector('#open-output-button'),
  exportSaveButton: document.querySelector('#export-save-button'),
  exportSummary: document.querySelector('#export-summary'),
  outputDialog: document.querySelector('#output-dialog'),
  outputDialogMeta: document.querySelector('#output-dialog-meta'),
  outputFrame: document.querySelector('#output-frame'),
  outputCloseButton: document.querySelector('#output-close-button'),
  newSiteDialog: document.querySelector('#new-site-dialog'),
  newSiteForm: document.querySelector('#new-site-form'),
  siteName: document.querySelector('#site-name'),
  themeOptions: document.querySelector('#theme-options'),
  newSiteError: document.querySelector('#new-site-error'),
  createSiteSubmit: document.querySelector('#create-site-submit'),
  newPostDialog: document.querySelector('#new-post-dialog'),
  newPostForm: document.querySelector('#new-post-form'),
  newPostTitle: document.querySelector('#new-post-title-input'),
  newPostPath: document.querySelector('#new-post-path-input'),
  newPostError: document.querySelector('#new-post-error'),
}

function setStatus(message, kind = '') {
  el.globalStatus.textContent = message
  el.globalStatus.className = `status${kind ? ` ${kind}` : ''}`
}

function setHint(node, message, kind = '') {
  node.textContent = message
  node.className = `hint${kind ? ` ${kind === 'error' ? 'error' : kind}` : ''}`
}

function setError(node, message) {
  node.textContent = message
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

function formatTime(value) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return String(value)
  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(date)
}

function postUrlPath(file) {
  const rel = String(file ?? '').replace(/^content\//, '').replace(/\.md$/i, '')
  if (rel === '_index') return '/'
  if (rel.endsWith('/_index')) return `/${rel.slice(0, -'/_index'.length)}/`
  return `/${rel}/`
}

function previewPathFromHref(href) {
  try {
    const base = `${location.origin}/preview/${state.site?.id ?? ''}/`
    const url = new URL(href, base)
    if (url.origin !== location.origin) return null
    const prefix = `/preview/${state.site?.id ?? ''}/`
    let path = url.pathname
    if (path.startsWith(prefix)) path = `/${path.slice(prefix.length)}`
    else if (!path.startsWith('/')) path = `/${path}`
    return `${path}${url.search}`
  } catch {
    return null
  }
}

function outputPathFromHref(href) {
  try {
    const base = `${location.origin}/output/${state.site?.id ?? ''}/`
    const url = new URL(href, base)
    if (url.origin !== location.origin) return null
    const prefix = `/output/${state.site?.id ?? ''}/`
    let path = url.pathname
    if (path.startsWith(prefix)) path = `/${path.slice(prefix.length)}`
    else if (!path.startsWith('/')) path = `/${path}`
    return `${path}${url.search}`
  } catch {
    return null
  }
}

function themeName(id) {
  return state.app?.themes.find((theme) => theme.id === id)?.name ?? id
}

function run(fn) {
  Promise.resolve()
    .then(fn)
    .catch((error) => setStatus(error?.message || String(error), 'err'))
}

function setBusy(button, busy) {
  if (button) button.disabled = busy
}

function setEditorEnabled(enabled) {
  el.postTitle.disabled = !enabled
  el.postPath.disabled = !enabled
  el.postContent.disabled = !enabled
  el.savePostButton.disabled = !enabled
}

function markDirty() {
  state.dirty = true
  el.saveState.textContent = '有未保存的更改'
  el.saveState.className = 'hint'
}

function clearEditor(message = '选择或新建一篇文章开始编辑。') {
  state.post = null
  state.dirty = false
  el.postTitle.value = ''
  el.postPath.value = ''
  el.postContent.value = ''
  el.saveState.textContent = ''
  setEditorEnabled(false)
  el.editorStatus.textContent = message
  el.editorStatus.className = 'hint'
  renderPostList()
}

function renderThemeOptions() {
  el.themeOptions.replaceChildren()
  const themes = state.app?.themes ?? []
  themes.forEach((theme, index) => {
    const wrap = document.createElement('div')
    wrap.className = 'theme-option'
    const label = document.createElement('label')
    const input = document.createElement('input')
    input.type = 'radio'
    input.name = 'theme'
    input.id = `theme-${theme.id}`
    input.value = theme.id
    input.checked = index === 0
    input.setAttribute('aria-label', `${theme.name} 主题`)
    const thumb = document.createElement('span')
    thumb.className = 'theme-thumb'
    thumb.style.background = theme.accent
    const image = document.createElement('img')
    image.src = theme.thumbnail
    image.alt = `${theme.name} 主题截图`
    image.loading = 'lazy'
    image.addEventListener('error', () => image.remove())
    thumb.append(image)
    const name = document.createElement('span')
    name.className = 'theme-name'
    name.textContent = theme.name
    const desc = document.createElement('span')
    desc.className = 'theme-desc'
    desc.textContent = theme.description
    label.append(input, thumb, name, desc)
    wrap.append(label)
    el.themeOptions.append(wrap)
  })
}

function renderSiteList() {
  el.siteList.replaceChildren()
  for (const site of state.sites) {
    const item = document.createElement('li')
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'site-item'
    button.setAttribute('aria-label', `打开站点 ${site.title}`)
    if (state.site?.id === site.id) button.setAttribute('aria-current', 'true')
    const name = document.createElement('span')
    name.className = 'site-item-name'
    name.textContent = site.title
    const meta = document.createElement('span')
    meta.className = 'site-item-meta'
    meta.textContent = `${themeName(site.theme)} · ${site.posts} 篇文章`
    button.append(name, meta)
    button.addEventListener('click', () => run(() => selectSite(site.id)))
    item.append(button)
    el.siteList.append(item)
  }
  el.siteListEmpty.hidden = state.sites.length > 0
}

function renderSiteHeader() {
  if (!state.site) return
  el.siteTitle.textContent = state.site.title
  const parts = [
    `${themeName(state.site.theme)} 主题`,
    `${state.site.posts.length} 篇文章`,
    state.site.lastBuild ? `上次构建 ${formatTime(state.site.lastBuild.at)}` : '尚未构建',
    state.site.dir,
  ]
  el.siteMeta.textContent = parts.join(' · ')
  el.themeSelect.value = state.site.theme
}

function renderPostList() {
  el.postList.replaceChildren()
  const posts = state.site?.posts ?? []
  if (!posts.length) {
    const empty = document.createElement('li')
    empty.className = 'post-list-empty'
    empty.textContent = '还没有文章。点击「新建文章」创建第一篇。'
    el.postList.append(empty)
    return
  }
  for (const post of posts) {
    const item = document.createElement('li')
    const button = document.createElement('button')
    button.type = 'button'
    button.setAttribute('aria-label', `打开文章 ${post.title}`)
    if (state.post?.file === post.file) button.setAttribute('aria-current', 'true')
    const title = document.createElement('span')
    title.className = 'post-title'
    title.textContent = post.title
    const path = document.createElement('span')
    path.className = 'post-path'
    path.textContent = post.file
    button.append(title, path)
    button.addEventListener('click', () => run(() => loadPost(post.file)))
    item.append(button)
    el.postList.append(item)
  }
}

function renderBuildPanel() {
  const build = state.lastBuild
  if (!build) {
    el.buildSummary.textContent = '还没有构建记录。点击右上角「构建站点」，Hugo 会生成 public/。'
    el.buildLog.textContent = ''
    el.openOutputButton.disabled = true
    return
  }
  el.buildSummary.textContent = `构建完成：${build.files} 个文件 · ${formatBytes(build.bytes)} · ${build.durationMs} ms · ${formatTime(build.at)}`
  el.openOutputButton.disabled = !build.ok
}

function showWelcome() {
  el.welcome.hidden = false
  el.workspace.hidden = true
}

function showWorkspace() {
  el.welcome.hidden = true
  el.workspace.hidden = false
}

async function refreshSites({ reselect = true } = {}) {
  const data = await api.get('/api/sites')
  state.sites = data.sites
  renderSiteList()
  if (!state.sites.length) {
    state.site = null
    showWelcome()
    return
  }
  if (state.site && state.sites.some((site) => site.id === state.site.id)) return
  if (reselect) await selectSite(state.sites[0].id)
}

async function refreshSiteQuiet() {
  if (!state.site) return
  const data = await api.get(`/api/sites/${encodeURIComponent(state.site.id)}`)
  if (state.site && data.site.id !== state.site.id) return
  state.site = data.site
  const listed = state.sites.find((site) => site.id === data.site.id)
  if (listed) {
    listed.title = data.site.title
    listed.theme = data.site.theme
    listed.lastBuild = data.site.lastBuild
    listed.posts = data.site.posts.length
  }
  renderSiteHeader()
  renderPostList()
  renderSiteList()
}

async function selectSite(id) {
  if (state.site && state.site.id !== id) {
    api.send(`/api/sites/${encodeURIComponent(state.site.id)}/preview/stop`, 'POST').catch(() => {})
    el.previewFrame.src = 'about:blank'
  }
  setStatus('正在打开站点…')
  const data = await api.get(`/api/sites/${encodeURIComponent(id)}`)
  state.site = data.site
  state.lastBuild = data.site.lastBuild
  state.lastExport = null
  state.issues = []
  state.dirty = false
  state.previewRunning = Boolean(data.site.preview?.running)
  state.previewPath = '/'
  el.previewFrame.srcdoc = '<!doctype html><html><body style="font-family:system-ui,sans-serif;padding:24px;color:#7d766a">正在加载预览…</body></html>'
  showWorkspace()
  renderSiteHeader()
  renderPostList()
  renderSiteList()
  renderBuildPanel()
  el.buildLog.textContent = ''
  el.exportSummary.textContent = ''
  el.exportSaveButton.disabled = true
  el.checkList.replaceChildren()
  setHint(el.checkSummary, '检查缺失图片、空链接和 front matter 必填字段。')
  el.fixFieldsButton.hidden = true
  if (data.site.posts.length) {
    await loadPost(data.site.posts[0].file)
  } else {
    clearEditor()
  }
  setStatus('')
  await ensurePreview()
}

async function loadPost(file) {
  if (!state.site) return
  const data = await api.get(
    `/api/sites/${encodeURIComponent(state.site.id)}/posts?file=${encodeURIComponent(file)}`,
  )
  state.post = data.post
  state.dirty = false
  el.postTitle.value = data.post.title
  el.postPath.value = data.post.path
  el.postContent.value = data.post.content
  el.saveState.textContent = `最后修改 ${formatTime(data.post.modifiedMs)}`
  el.saveState.className = 'hint'
  setEditorEnabled(true)
  el.postTitle.disabled = false
  el.postPath.disabled = false
  el.postContent.disabled = false
  el.savePostButton.disabled = false
  el.editorStatus.textContent = `已加载 ${data.post.file}`
  el.editorStatus.className = 'hint'
  state.previewPath = postUrlPath(data.post.file)
  renderPostList()
  if (state.previewRunning) loadPreviewSnapshot(state.previewPath)
}

async function ensurePreview() {
  if (!state.site) return
  const id = state.site.id
  if (state.previewRunning) {
    await loadPreviewSnapshot(state.previewPath)
    return
  }
  setHint(el.previewStatus, '正在启动 Hugo 预览…')
  try {
    const data = await api.send(`/api/sites/${encodeURIComponent(id)}/preview/start`, 'POST')
    if (!state.site || state.site.id !== id) return
    state.previewRunning = Boolean(data.preview.running)
    await loadPreviewSnapshot(state.previewPath)
  } catch (error) {
    state.previewRunning = false
    setHint(el.previewStatus, `预览启动失败：${error.message} 可点击「重启预览」重试。`, 'error')
  }
}

async function loadPreviewSnapshot(path = state.previewPath) {
  if (!state.site) return
  const id = state.site.id
  const target = path && path.startsWith('/') ? path : '/'
  setHint(el.previewStatus, '正在渲染预览…')
  try {
    const response = await fetch(
      `/api/sites/${encodeURIComponent(id)}/preview-page?path=${encodeURIComponent(target)}`,
    )
    if (!response.ok) {
      const data = await response.json().catch(() => null)
      throw new Error(data?.error?.message || `预览渲染失败（HTTP ${response.status}）`)
    }
    const html = await response.text()
    if (!state.site || state.site.id !== id) return
    state.previewPath = target
    el.previewFrame.srcdoc = html
    setHint(
      el.previewStatus,
      `预览运行中 · ${VIEWPORT_LABELS[state.viewport]} · 保存文章后自动刷新`,
      'ok',
    )
  } catch (error) {
    setHint(el.previewStatus, `预览刷新失败：${error.message} 可点击「重启预览」。`, 'error')
  }
}

function reloadPreview(delay = 120) {
  if (!state.site) return
  const id = state.site.id
  setTimeout(() => {
    if (!state.site || state.site.id !== id) return
    loadPreviewSnapshot(state.previewPath)
  }, delay)
}

async function restartPreview() {
  if (!state.site) return
  setBusy(el.previewRestartButton, true)
  setHint(el.previewStatus, '正在重启预览…')
  try {
    await api.send(`/api/sites/${encodeURIComponent(state.site.id)}/preview/stop`, 'POST').catch(() => {})
    state.previewRunning = false
    await ensurePreview()
    setStatus('预览已重启。', 'ok')
  } finally {
    setBusy(el.previewRestartButton, false)
  }
}

async function saveCurrentPost() {
  if (!state.site || !state.post) return
  setBusy(el.savePostButton, true)
  el.editorStatus.textContent = '正在保存…'
  el.editorStatus.className = 'hint'
  try {
    const data = await api.send(`/api/sites/${encodeURIComponent(state.site.id)}/posts`, 'PUT', {
      file: state.post.file,
      title: el.postTitle.value,
      content: el.postContent.value,
      path: el.postPath.value,
    })
    state.post = data.post
    state.previewPath = postUrlPath(data.post.file)
    state.dirty = false
    el.postPath.value = data.post.path
    el.saveState.textContent = `已保存 ${formatTime(new Date())}`
    el.saveState.className = 'hint ok'
    const index = state.site.posts.findIndex((post) => post.file === data.post.file)
    if (index >= 0) state.site.posts[index] = data.post
    else state.site.posts.unshift(data.post)
    state.site.posts.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''))
    renderPostList()
    renderSiteHeader()
    const detail =
      data.previewUpdated && data.previewReloadMs !== null
        ? `预览已刷新（${data.previewReloadMs} ms）`
        : '预览正在刷新'
    el.editorStatus.textContent = `已保存 ${data.post.file} · ${detail}`
    el.editorStatus.className = 'hint ok'
    setStatus(`已保存文章「${data.post.title}」 · ${detail}`, 'ok')
    reloadPreview(80)
  } catch (error) {
    el.editorStatus.textContent = `保存失败：${error.message}`
    el.editorStatus.className = 'hint error'
    setStatus(`保存失败：${error.message}`, 'err')
  } finally {
    setBusy(el.savePostButton, false)
    el.savePostButton.disabled = false
  }
}

async function createPost() {
  if (!state.site) return
  const title = el.newPostTitle.value.trim()
  if (!title) {
    setError(el.newPostError, '请填写文章标题。')
    el.newPostTitle.focus()
    return
  }
  setError(el.newPostError, '')
  setBusy(el.newPostDialog.querySelector('button[value="create"]'), true)
  try {
    const data = await api.send(`/api/sites/${encodeURIComponent(state.site.id)}/posts`, 'POST', {
      title,
      content: '',
      path: el.newPostPath.value.trim() || undefined,
    })
    el.newPostDialog.close()
    el.newPostForm.reset()
    await refreshSiteQuiet()
    await loadPost(data.post.file)
    setStatus(`文章已创建：${data.post.file}`, 'ok')
    reloadPreview(100)
    el.postContent.focus()
  } catch (error) {
    setError(el.newPostError, `创建失败：${error.message}`)
  } finally {
    setBusy(el.newPostDialog.querySelector('button[value="create"]'), false)
  }
}

async function createSite() {
  const name = el.siteName.value.trim()
  const theme = document.querySelector('input[name="theme"]:checked')?.value
  if (!name) {
    setError(el.newSiteError, '请填写站点名称。')
    el.siteName.focus()
    return
  }
  if (!theme) {
    setError(el.newSiteError, '请选择一个主题。')
    return
  }
  setError(el.newSiteError, '')
  setBusy(el.createSiteSubmit, true)
  el.createSiteSubmit.textContent = '正在创建…'
  try {
    const data = await api.send('/api/sites', 'POST', { name, theme })
    el.newSiteDialog.close()
    el.newSiteForm.reset()
    await refreshSites({ reselect: false })
    await selectSite(data.site.id)
    setStatus(`站点「${data.site.title}」已创建，主题 ${themeName(data.site.theme)}。`, 'ok')
  } catch (error) {
    setError(el.newSiteError, `创建失败：${error.message}`)
  } finally {
    setBusy(el.createSiteSubmit, false)
    el.createSiteSubmit.textContent = '创建站点'
  }
}

async function switchTheme() {
  if (!state.site) return
  const theme = el.themeSelect.value
  if (theme === state.site.theme) {
    setStatus(`当前已经是 ${themeName(theme)} 主题。`)
    return
  }
  setBusy(el.switchThemeButton, true)
  setStatus(`正在切换到 ${themeName(theme)} 主题…`)
  try {
    const data = await api.send(`/api/sites/${encodeURIComponent(state.site.id)}/theme`, 'PATCH', { theme })
    state.site = data.site
    renderSiteHeader()
    renderSiteList()
    setStatus(`主题已切换为 ${themeName(theme)}，预览正在重建。`, 'ok')
    reloadPreview(700)
  } catch (error) {
    setStatus(`切换主题失败：${error.message}`, 'err')
  } finally {
    setBusy(el.switchThemeButton, false)
  }
}

async function build() {
  if (!state.site) return
  setBusy(el.buildButton, true)
  setStatus('正在运行 Hugo 构建…')
  el.buildSummary.textContent = '正在构建…'
  try {
    const data = await api.send(`/api/sites/${encodeURIComponent(state.site.id)}/build`, 'POST')
    state.lastBuild = {
      at: new Date().toISOString(),
      files: data.build.files,
      bytes: data.build.bytes,
      durationMs: data.build.durationMs,
      ok: true,
    }
    renderBuildPanel()
    el.buildLog.textContent = data.build.log || 'Hugo 没有输出。'
    setStatus(
      `构建完成：${data.build.files} 个文件，用时 ${data.build.durationMs} ms，输出到 ${data.build.outputDir}。`,
      'ok',
    )
    await refreshSiteQuiet()
  } catch (error) {
    state.lastBuild = null
    renderBuildPanel()
    el.buildSummary.textContent = '构建失败。请根据下方错误修正站点后重试。'
    el.buildLog.textContent = error.message
    setStatus(`构建失败：${error.message}`, 'err')
  } finally {
    setBusy(el.buildButton, false)
  }
}

async function loadOutputPage(path = '/') {
  if (!state.site) return
  const id = state.site.id
  const target = path && path.startsWith('/') ? path : '/'
  el.outputDialogMeta.textContent = `正在打开 ${target}…`
  try {
    const response = await fetch(
      `/api/sites/${encodeURIComponent(id)}/output-page?path=${encodeURIComponent(target)}`,
    )
    if (!response.ok) {
      const data = await response.json().catch(() => null)
      throw new Error(data?.error?.message || `打开失败（HTTP ${response.status}）`)
    }
    const html = await response.text()
    el.outputFrame.srcdoc = html
    el.outputDialogMeta.textContent = `sites/${id}/public${target} · 构建于 ${formatTime(state.lastBuild?.at)}`
  } catch (error) {
    el.outputDialogMeta.textContent = `打开输出失败：${error.message}`
  }
}

function openOutput() {
  if (!state.site) return
  el.outputDialog.showModal()
  loadOutputPage('/')
}

async function exportZip() {
  if (!state.site) return
  setBusy(el.exportButton, true)
  setHint(el.exportSummary, '正在打包 public/…')
  try {
    const data = await api.send(`/api/sites/${encodeURIComponent(state.site.id)}/export`, 'POST')
    state.lastExport = data.export
    el.exportSummary.textContent = `ZIP 已生成：${data.export.files} 个文件 · ${formatBytes(data.export.bytes)}。点击「保存 ZIP」选择保存位置。`
    el.exportSummary.className = 'hint ok'
    el.exportSaveButton.disabled = false
    setStatus(`ZIP 已生成：${data.export.files} 个文件，${formatBytes(data.export.bytes)}。`, 'ok')
  } catch (error) {
    el.exportSummary.textContent = `导出失败：${error.message}`
    el.exportSummary.className = 'hint error'
    setStatus(`导出失败：${error.message}`, 'err')
  } finally {
    setBusy(el.exportButton, false)
  }
}

async function saveExport() {
  if (!state.lastExport) return
  setBusy(el.exportSaveButton, true)
  try {
    const response = await fetch(state.lastExport.downloadUrl)
    if (!response.ok) throw new Error(`下载失败（HTTP ${response.status}）`)
    const blob = await response.blob()
    if (typeof window.showSaveFilePicker === 'function') {
      let handle
      try {
        handle = await window.showSaveFilePicker({
          suggestedName: state.lastExport.name,
          types: [{ description: 'ZIP 压缩包', accept: { 'application/zip': ['.zip'] } }],
        })
      } catch (error) {
        if (error?.name === 'AbortError') {
          setStatus('已取消保存 ZIP。')
          return
        }
        throw error
      }
      const writable = await handle.createWritable()
      await writable.write(blob)
      await writable.close()
      setStatus(`ZIP 已保存：${handle.name ?? state.lastExport.name}`, 'ok')
    } else {
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = state.lastExport.name
      document.body.append(anchor)
      anchor.click()
      anchor.remove()
      setTimeout(() => URL.revokeObjectURL(url), 10000)
      setStatus(`已下载 ${state.lastExport.name}`, 'ok')
    }
  } catch (error) {
    setStatus(`保存 ZIP 失败：${error.message}`, 'err')
  } finally {
    setBusy(el.exportSaveButton, false)
  }
}

const ISSUE_LABELS = { missing_field: '缺失字段', missing_image: '缺失图片', empty_link: '空链接' }

function renderIssues() {
  el.checkList.replaceChildren()
  const issues = state.issues
  const fixable = issues.filter((issue) => issue.fixable).length
  el.fixFieldsButton.hidden = fixable === 0
  el.fixFieldsButton.textContent = `一键修复必填字段（${fixable}）`
  if (!issues.length) {
    el.checkSummary.textContent = '未发现问题，可以构建发布。'
    el.checkSummary.className = 'hint ok'
    return
  }
  el.checkSummary.textContent = `发现 ${issues.length} 个问题${fixable ? `，其中 ${fixable} 个可一键修复` : ''}。`
  el.checkSummary.className = 'hint'
  for (const issue of issues) {
    const item = document.createElement('li')
    const kind = document.createElement('span')
    kind.className = `issue-kind ${issue.kind}`
    kind.textContent = ISSUE_LABELS[issue.kind] ?? issue.kind
    const text = document.createElement('span')
    text.textContent = issue.message
    const location = document.createElement('div')
    location.className = 'issue-file'
    location.textContent = `${issue.file}:${issue.line}`
    item.append(kind, text, location)
    if (!issue.file.endsWith('_index.md') && !issue.file.includes('/_index.md')) {
      const open = document.createElement('button')
      open.type = 'button'
      open.className = 'button small'
      open.textContent = '打开文件'
      open.setAttribute('aria-label', `打开 ${issue.file}`)
      open.addEventListener('click', () => run(() => loadPost(issue.file)))
      location.append(' ', open)
    }
    el.checkList.append(item)
  }
}

async function runChecks() {
  if (!state.site) return
  setBusy(el.checkButton, true)
  setHint(el.checkSummary, '正在扫描 content/…')
  try {
    const data = await api.get(`/api/sites/${encodeURIComponent(state.site.id)}/check`)
    state.issues = data.issues
    renderIssues()
  } catch (error) {
    setHint(el.checkSummary, `检查失败：${error.message}`, 'error')
  } finally {
    setBusy(el.checkButton, false)
  }
}

async function fixFields() {
  if (!state.site) return
  setBusy(el.fixFieldsButton, true)
  try {
    const data = await api.send(`/api/sites/${encodeURIComponent(state.site.id)}/check/fix`, 'POST')
    state.issues = data.issues
    renderIssues()
    setStatus(`已修复 ${data.fixed.length} 个文件的必填字段。`, 'ok')
    if (state.post) await refreshSiteQuiet()
  } catch (error) {
    setStatus(`修复失败：${error.message}`, 'err')
  } finally {
    setBusy(el.fixFieldsButton, false)
  }
}

function applyViewport(viewport) {
  if (!VIEWPORT_LABELS[viewport]) viewport = 'desktop'
  state.viewport = viewport
  el.previewFrameWrap.dataset.viewport = viewport
  localStorage.setItem('hugo-studio:viewport', viewport)
  for (const button of el.viewportButtons) {
    button.setAttribute('aria-pressed', String(button.dataset.viewport === viewport))
  }
  if (state.site && state.previewRunning) {
    setHint(el.previewStatus, `预览运行中 · ${VIEWPORT_LABELS[viewport]} · 保存文章后自动刷新`, 'ok')
  }
}

function chooseViewport(viewport) {
  applyViewport(viewport)
  const label = VIEWPORT_LABELS[viewport]
  setHint(el.previewStatus, `正在保存${label}视口…`)
  api
    .send('/api/preferences', 'PATCH', { viewport })
    .then(() => {
      setStatus(`预览视口已切换为${label}并记住。`, 'ok')
      if (state.site && state.previewRunning) {
        setHint(el.previewStatus, `预览运行中 · ${label} · 保存文章后自动刷新`, 'ok')
      }
    })
    .catch(() => {
      setStatus(`预览视口已切换为${label}，但偏好保存失败。`, 'err')
    })
}

function openNewSiteDialog() {
  setError(el.newSiteError, '')
  el.newSiteForm.reset()
  const first = document.querySelector('input[name="theme"]')
  if (first) first.checked = true
  el.newSiteDialog.showModal()
  el.siteName.focus()
}

function openNewPostDialog() {
  if (!state.site) return
  setError(el.newPostError, '')
  el.newPostForm.reset()
  el.newPostDialog.showModal()
  el.newPostTitle.focus()
}

function wire() {
  el.newSiteButton.addEventListener('click', openNewSiteDialog)
  el.welcomeNewSite.addEventListener('click', openNewSiteDialog)
  el.newPostButton.addEventListener('click', openNewPostDialog)
  el.switchThemeButton.addEventListener('click', () => run(switchTheme))
  el.buildButton.addEventListener('click', () => run(build))
  el.exportButton.addEventListener('click', () => run(exportZip))
  el.exportSaveButton.addEventListener('click', () => run(saveExport))
  el.openOutputButton.addEventListener('click', openOutput)
  el.outputCloseButton.addEventListener('click', () => el.outputDialog.close())
  el.outputDialog.addEventListener('close', () => (el.outputFrame.srcdoc = ''))
  el.savePostButton.addEventListener('click', () => run(saveCurrentPost))
  el.previewRestartButton.addEventListener('click', () => run(restartPreview))
  el.checkButton.addEventListener('click', () => run(runChecks))
  el.fixFieldsButton.addEventListener('click', () => run(fixFields))

  el.postTitle.addEventListener('input', markDirty)
  el.postPath.addEventListener('input', markDirty)
  el.postContent.addEventListener('input', markDirty)

  for (const button of el.viewportButtons) {
    button.addEventListener('click', () => chooseViewport(button.dataset.viewport))
  }

  el.newSiteForm.addEventListener('submit', (event) => {
    event.preventDefault()
    if (event.submitter?.value === 'cancel') {
      el.newSiteDialog.close()
      return
    }
    run(createSite)
  })
  el.newPostForm.addEventListener('submit', (event) => {
    event.preventDefault()
    if (event.submitter?.value === 'cancel') {
      el.newPostDialog.close()
      return
    }
    run(createPost)
  })

  window.addEventListener('message', (event) => {
    const data = event.data
    if (!data || typeof data !== 'object') return
    if (data.type === 'hugo-preview-nav') {
      const path = previewPathFromHref(data.href)
      if (path) run(() => loadPreviewSnapshot(path))
    } else if (data.type === 'hugo-output-nav' && el.outputDialog.open) {
      const path = outputPathFromHref(data.href)
      if (path) run(() => loadOutputPage(path))
    }
  })

  window.addEventListener('hugo:changed', () => {
    run(async () => {
      await refreshSites({ reselect: false })
      if (state.site) await refreshSiteQuiet()
    })
  })

  window.addEventListener('unhandledrejection', (event) => {
    const message = event.reason?.message || String(event.reason)
    if (!el.globalStatus.textContent) setStatus(`操作失败：${message}`, 'err')
  })
}

async function boot() {
  wire()
  applyViewport(state.viewport)
  try {
    const app = await api.get('/api/app')
    state.app = app
    const shortVersion = String(app.hugo).replace(/^hugo\s+/i, '')
    el.runtimeInfo.textContent = `Hugo ${shortVersion} · ${app.themes.length} 个内置主题`
    renderThemeOptions()
    if (state.site) {
      renderSiteHeader()
      renderSiteList()
    }
    const prefs = await api.get('/api/preferences').catch(() => null)
    if (prefs?.preferences?.viewport) applyViewport(prefs.preferences.viewport)
    await refreshSites()
    setStatus('')
  } catch (error) {
    setStatus(`无法连接本地 Hugo 运行时：${error.message} 请确认应用后端已启动。`, 'err')
  }
}

boot()
