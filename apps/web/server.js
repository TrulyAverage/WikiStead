// Starts the built app. `BASE_URL` decides whether addresses begin with http or https, because only the proxy in front
// of this server sees the connection that people use.
import { createServer } from 'node:http'

const PROTOCOL_HEADER = 'x-wikistead-protocol'
process.env.PROTOCOL_HEADER = PROTOCOL_HEADER
delete process.env.ORIGIN
delete process.env.HOST_HEADER
// The proxy adds the address it sees at the end. Anything before that comes from the visitor and could be made up.
process.env.ADDRESS_HEADER = process.env.BEHIND_PROXY?.trim() === 'true' ? 'x-forwarded-for' : ''
process.env.XFF_DEPTH = '1'

// hooks.server.ts has a limit for each screen, and looks at every request before anything of its body is read.
process.env.BODY_SIZE_LIMIT = 'Infinity'

const { handler } = await import('./build/handler.js')
const protocol = new URL(process.env.BASE_URL).protocol.slice(0, -1)

const MINUTE = 60_000
/** How long a request may take to arrive. An archive can have several gigabytes, and receive.ts ends one that stands still. */
const timeFor = ({ url }) => (/^\/-\/restore\/?(\?|$)/.test(url) ? 12 * 60 : 5) * MINUTE

const server = createServer({ headersTimeout: MINUTE, requestTimeout: 0 }, (request, response) => {
  const timer = setTimeout(() => { if (!request.complete) request.destroy() }, timeFor(request)).unref()
  request.once('close', () => clearTimeout(timer))
  request.headers[PROTOCOL_HEADER] = protocol
  handler(request, response, () => {
    response.statusCode = 404
    response.end('Not found')
  })
})

/** Connections that are open, each with the number of its requests that are not answered yet. */
const connections = new Map()
let stopping = false
server.on('connection', (socket) => {
  connections.set(socket, 0)
  socket.once('close', () => connections.delete(socket))
})
server.on('request', ({ socket }, response) => {
  connections.set(socket, (connections.get(socket) ?? 0) + 1)
  response.once('close', () => {
    if (!connections.has(socket)) return
    connections.set(socket, connections.get(socket) - 1)
    if (stopping) closeUnused()
  })
})
/** Node does not count connections as idle that never had a request, and proxies open some of those in advance. */
function closeUnused() {
  for (const [socket, requests] of connections) if (requests === 0) socket.end()
}

const host = process.env.HOST ?? '0.0.0.0'
const port = Number(process.env.PORT ?? 3000)
server.listen(port, host, () => console.log(`WikiStead is listening on ${host}:${port}`))

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    const exit = () => process.exit(0)
    // The app may still be sending mails.
    server.close(() => process.emit('wikistead:stop', exit) || exit())
    stopping = true
    closeUnused()
    setTimeout(exit, 10_000).unref()
  })
}
