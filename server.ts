// Hugo Studio backend. Runs on Bun inside Dopame OS; the page reaches it with
// same-origin fetch('/api/...'). No TCP port is opened by this backend.
export default {
  fetch(request: Request): Response {
    const url = new URL(request.url)
    if (url.pathname === '/api/health') {
      return Response.json({ ok: true, app: 'hugo-studio', at: new Date().toISOString() })
    }
    return new Response('not found', { status: 404 })
  },
}
