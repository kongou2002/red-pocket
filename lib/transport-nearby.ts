// REAL radio: Google Nearby Connections (Bluetooth / BLE / Wi-Fi, P2P_CLUSTER) via the local rp-nearby module.
// Needs physical Android phones with Google Play services; emulators have no usable Bluetooth radio.
import { PermissionsAndroid, Platform, type Permission } from 'react-native'
import { RpNearby } from '@/modules/rp-nearby/src'
import type { Frame, Neighbour, Transport } from './transport'

const SERVICE_ID = 'app.redpocket.mesh'

async function askPermissions(): Promise<string[]> {
  if (Platform.OS !== 'android') return ['Nearby Connections is Android only']
  const v = Number(Platform.Version)
  const P = PermissionsAndroid.PERMISSIONS
  const wanted: string[] =
    v >= 33
      ? [P.BLUETOOTH_SCAN, P.BLUETOOTH_ADVERTISE, P.BLUETOOTH_CONNECT, P.NEARBY_WIFI_DEVICES]
      : v >= 31
        ? [P.BLUETOOTH_SCAN, P.BLUETOOTH_ADVERTISE, P.BLUETOOTH_CONNECT, P.ACCESS_FINE_LOCATION]
        : [P.ACCESS_FINE_LOCATION]
  const res = await PermissionsAndroid.requestMultiple(wanted.filter(Boolean) as Permission[])
  return Object.entries(res)
    .filter(([, r]) => r !== PermissionsAndroid.RESULTS.GRANTED)
    .map(([p]) => p.replace('android.permission.', ''))
}

export class NearbyTransport implements Transport {
  readonly label = 'Nearby Connections (Bluetooth / Wi-Fi)'
  readonly simulated = false
  private subs: { remove(): void }[] = []
  private frameCb: (f: Frame) => void = () => {}
  private nbCb: (p: Neighbour[]) => void = () => {}
  private statusCb: (s: string) => void = () => {}
  private stopped = false

  constructor() {
    if (!RpNearby || !RpNearby.isAvailable()) throw new Error('Nearby Connections module is not in this build')
  }

  start(me: { id: string; name: string }) {
    this.stopped = false
    const n = RpNearby!
    this.subs.push(
      n.addListener('onStatus', (e) => !this.stopped && this.statusCb(e.status)),
      n.addListener('onNeighbours', (e) => !this.stopped && this.nbCb(e.peers ?? [])),
      n.addListener('onPayload', (e) => {
        if (this.stopped) return
        try {
          this.frameCb({ from: e.from, fromName: e.fromName, body: JSON.parse(e.text) })
        } catch {}
      }),
    )
    this.statusCb('asking permission')
    askPermissions()
      .then((missing) => {
        if (this.stopped) return
        if (missing.length) return this.statusCb(`permission needed: ${missing.join(', ')}`)
        return n.start(me.name, SERVICE_ID)
      })
      .catch((e) => this.statusCb(`nearby error: ${e?.message ?? e}`))
  }

  stop() {
    this.stopped = true
    for (const s of this.subs) s.remove()
    this.subs = []
    RpNearby?.stop()
  }

  send(to: string, body: any) {
    RpNearby?.send(to, JSON.stringify(body))
  }

  broadcast(body: any) {
    RpNearby?.broadcast(JSON.stringify(body))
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
