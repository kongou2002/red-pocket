import { frameTooBig } from '@/shared/peers'
// Transport-agnostic link layer. The mesh protocol (lib/engine.ts) only sees neighbours and frames.

export type Neighbour = { id: string; name: string }
export type Frame = { from: string; fromName?: string; body: any }

export interface Transport {
  /** Human label shown in the UI, e.g. "Simulated radio (host hub over adb)" or "Nearby Connections". */
  readonly label: string
  readonly simulated: boolean
  start(me: { id: string; name: string }): void
  stop(): void
  send(to: string, body: any): void
  broadcast(body: any): void
  onFrame(cb: (f: Frame) => void): void
  onNeighbours(cb: (peers: Neighbour[]) => void): void
  onStatus(cb: (status: string) => void): void
}

/**
 * SIMULATED radio: a WebSocket to the host hub (backend/cmd/meshsim), reached through `adb reverse`.
 * The hub only forwards frames between phones declared as neighbours. It is not Bluetooth.
 */
export class SimTransport implements Transport {
  readonly label = 'Simulated radio (host hub, not real Bluetooth)'
  readonly simulated = true
  private ws: WebSocket | null = null
  private frameCb: (f: Frame) => void = () => {}
  private nbCb: (p: Neighbour[]) => void = () => {}
  private statusCb: (s: string) => void = () => {}
  private me: { id: string; name: string } | null = null
  private retry: ReturnType<typeof setTimeout> | null = null
  private stopped = false

  constructor(private url: string) {}

  start(me: { id: string; name: string }) {
    this.me = me
    this.stopped = false
    this.connect()
  }
  private connect() {
    if (!this.me || this.stopped) return
    const u = `${this.url}/?peer=${encodeURIComponent(this.me.id)}&name=${encodeURIComponent(this.me.name)}`
    const ws = new WebSocket(u)
    this.ws = ws
    this.statusCb('connecting')
    ws.onopen = () => this.ws === ws && this.statusCb('linked')
    ws.onmessage = (ev) => {
      if (this.ws !== ws) return
      try {
        if (frameTooBig(String(ev.data))) return // same 8 KB frame cap as Nearby
        const msg = JSON.parse(String(ev.data))
        if (msg.sys === 'neighbours') this.nbCb(msg.peers)
        else this.frameCb(msg)
      } catch {}
    }
    ws.onclose = () => {
      // A replaced or stopped socket must not touch the state owned by its successor.
      if (this.ws !== ws || this.stopped) return
      this.nbCb([])
      this.statusCb('no hub')
      if (!this.stopped) this.retry = setTimeout(() => this.connect(), 3000)
    }
    ws.onerror = () => {}
  }
  stop() {
    this.stopped = true
    if (this.retry) clearTimeout(this.retry)
    const ws = this.ws
    this.ws = null
    if (ws) {
      ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null
      ws.close()
    }
  }
  send(to: string, body: any) {
    if (this.ws?.readyState === 1) this.ws.send(JSON.stringify({ to, body }))
  }
  broadcast(body: any) {
    if (this.ws?.readyState === 1) this.ws.send(JSON.stringify({ body }))
  }
  onFrame(cb: (f: Frame) => void) {
    this.frameCb = cb
  }
  onNeighbours(cb: (p: Neighbour[]) => void) {
    this.nbCb = cb
  }
  onStatus(cb: (s: string) => void) {
    this.statusCb = cb
  }
}
