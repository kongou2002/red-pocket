// SIMULATED RADIO for emulator demos. This is NOT Bluetooth or Nearby: it is a WebSocket hub on the host
// that only forwards frames between phones you declare as neighbours, so multi-hop relaying can be filmed
// with emulators whose internet is really off (airplane mode). Phones reach it through `adb reverse`.
//
//   node server/mesh-sim.mjs --links "Giver-Bao,Bao-Chi"     # line topology by peer name
//   node server/mesh-sim.mjs                                    # everyone hears everyone
import http from 'node:http'
import { WebSocketServer } from 'ws'
import { MESH_PORT } from './config.mjs'

const arg = (name) => {
  const i = process.argv.indexOf(name)
  return i > 0 ? process.argv[i + 1] : undefined
}
let links = parseLinks(arg('--links') ?? process.env.MESH_LINKS ?? '')
const peers = new Map() // peerId -> { ws, name }
const log = []

function parseLinks(spec) {
  return spec
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => s.split('-').map((x) => x.trim().toLowerCase()))
}
function linked(a, b) {
  if (a.id === b.id) return false
  if (links.length === 0) return true
  const x = a.name.toLowerCase()
  const y = b.name.toLowerCase()
  return links.some(([p, q]) => (p === x && q === y) || (p === y && q === x))
}
function neighbours(id) {
  const me = peers.get(id)
  return [...peers.entries()].filter(([, p]) => linked({ id, ...me }, { id: p.id, ...p })).map(([pid, p]) => ({ id: pid, name: p.name }))
}
function broadcastTopology() {
  for (const [id, p] of peers) p.ws.send(JSON.stringify({ sys: 'neighbours', peers: neighbours(id) }))
}
function note(line) {
  const entry = `${new Date().toISOString().slice(11, 19)} ${line}`
  log.unshift(entry)
  log.length = Math.min(log.length, 200)
  console.log(entry)
}

const server = http.createServer((req, res) => {
  if (req.url.startsWith('/links')) {
    const spec = new URL(req.url, 'http://x').searchParams.get('set')
    if (spec != null) {
      links = parseLinks(spec)
      broadcastTopology()
      note(`topology set to "${spec || 'everyone'}"`)
    }
  }
  res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' })
  const topo = links.length ? links.map((l) => l.join(' <-> ')).join(', ') : 'everyone hears everyone'
  res.end(
    `RED POCKET SIMULATED RADIO (not real Bluetooth/Nearby)\nTopology: ${topo}\nPeers: ${[...peers.values()]
      .map((p) => p.name)
      .join(', ')}\n\n${log.join('\n')}\n`,
  )
})

const wss = new WebSocketServer({ server })
wss.on('connection', (ws, req) => {
  const q = new URL(req.url, 'http://x').searchParams
  const id = q.get('peer')
  const name = q.get('name') ?? id
  if (!id) return ws.close()
  peers.get(id)?.ws.close()
  peers.set(id, { id, ws, name })
  note(`${name} joined`)
  broadcastTopology()
  ws.on('message', (raw) => {
    let frame
    try {
      frame = JSON.parse(raw)
    } catch {
      return
    }
    const from = peers.get(id)
    const targets = frame.to ? [frame.to] : neighbours(id).map((n) => n.id)
    for (const t of targets) {
      const peer = peers.get(t)
      if (!peer || !linked({ id, ...from }, { id: t, ...peer })) continue // out of "radio range"
      peer.ws.send(JSON.stringify({ from: id, fromName: from.name, body: frame.body }))
      const b = frame.body ?? {}
      note(`${from.name} -> ${peer.name}: ${b.t}${b.id ? ` ${String(b.id).slice(0, 8)}` : ''}`)
    }
  })
  ws.on('close', () => {
    if (peers.get(id)?.ws === ws) {
      peers.delete(id)
      note(`${name} left`)
      broadcastTopology()
    }
  })
})

server.listen(MESH_PORT, () => console.log(`Simulated radio hub on ws://localhost:${MESH_PORT} (status: http://localhost:${MESH_PORT}/)`))
