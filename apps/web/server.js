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

// The server refuses anything larger before the app sees it. hooks.server.ts has a lower limit for most screens.
process.env.BODY_SIZE_LIMIT = String((Math.max(4, Number(process.env.UPLOAD_LIMIT_MB?.trim() || 10)) + 1) * 1_000_000)

const { handler } = await import('./build/handler.js')
const protocol = new URL(process.env.BASE_URL).protocol.slice(0, -1)

const server = createServer((request, response) => {
  request.headers[PROTOCOL_HEADER] = protocol
  handler(request, response, () => {
    response.statusCode = 404
    response.end('Not found')
  })
})

const host = process.env.HOST ?? '0.0.0.0'
const port = Number(process.env.PORT ?? 3000)
server.listen(port, host, () => console.log(`WikiStead is listening on ${host}:${port}`))

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    const exit = () => process.exit(0)
    // The app may still be sending mails.
    server.close(() => process.emit('wikistead:stop', exit) || exit())
    server.closeIdleConnections()
    setTimeout(exit, 10_000).unref()
  })
}
