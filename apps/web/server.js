// Starts the built app. `BASE_URL` decides whether addresses begin with http or https, because only the proxy in front
// of this server sees the connection that people use.
import { createServer } from 'node:http'

const PROTOCOL_HEADER = 'x-wikistead-protocol'
process.env.PROTOCOL_HEADER = PROTOCOL_HEADER
delete process.env.ORIGIN
delete process.env.HOST_HEADER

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
    server.close(() => process.exit(0))
    server.closeIdleConnections()
    setTimeout(() => process.exit(0), 5000).unref()
  })
}
