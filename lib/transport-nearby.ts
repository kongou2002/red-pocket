// REAL radio: Google Nearby Connections (Bluetooth / BLE / Wi-Fi, P2P_CLUSTER) via the local rp-nearby module.
// Works on Android phones with Google Play services (and between emulators over their virtual Bluetooth).
import { Linking, PermissionsAndroid, Platform, type Permission } from 'react-native'
import { frameTooBig, resolveNeighbours } from '@/shared/peers'
import { RpNearby } from '@/modules/rp-nearby/src'
import type { Frame, Neighbour, Transport } from './transport'

const SERVICE_ID = 'app.redpocket.mesh'

/** Problems the user can fix, surfaced by the UI with a button. Anything else is a transient radio status. */
export type RadioIssue = 'permission' | 'permission-blocked' | 'bluetooth-off' | 'location-off' | 'unsupported'
export const RADIO_ISSUE_PREFIX = 'needs:'

export function radioIssueOf(status: string): RadioIssue | null {
  return status.startsWith(RADIO_ISSUE_PREFIX) ? (status.slice(RADIO_ISSUE_PREFIX.length).split(' ')[0] as RadioIssue) : null
}

/** Opens the system screen that fixes an issue. */
export async function fixRadioIssue(issue: RadioIssue) {
  try {
    if (issue === 'permission-blocked') return await Linking.openSettings()
    if (issue === 'bluetooth-off') return await Linking.sendIntent('android.bluetooth.adapter.action.REQUEST_ENABLE')
    if (issue === 'location-off') return await Linking.sendIntent('android.settings.LOCATION_SOURCE_SETTINGS')
  } catch {
    if (issue === 'bluetooth-off') return Linking.sendIntent('android.settings.BLUETOOTH_SETTINGS').catch(() => Linking.openSettings())
    return Linking.openSettings()
  }
}

/** Runtime permissions Nearby Connections needs, per Android version (12 = API 31/32, 13+ = API 33+). */
function wantedPermissions(sdk: number): string[] {
  const P = PermissionsAndroid.PERMISSIONS
  if (sdk >= 33) return [P.BLUETOOTH_SCAN, P.BLUETOOTH_ADVERTISE, P.BLUETOOTH_CONNECT, P.NEARBY_WIFI_DEVICES]
  if (sdk >= 31) return [P.BLUETOOTH_SCAN, P.BLUETOOTH_ADVERTISE, P.BLUETOOTH_CONNECT, P.ACCESS_FINE_LOCATION]
  return [P.ACCESS_FINE_LOCATION]
}

async function askPermissions(): Promise<{ missing: string[]; blocked: boolean }> {
  const wanted = wantedPermissions(Number(Platform.Version)).filter(Boolean) as Permission[]
  const res = await PermissionsAndroid.requestMultiple(wanted)
  const bad = Object.entries(res).filter(([, r]) => r !== PermissionsAndroid.RESULTS.GRANTED)
  return {
    missing: bad.map(([p]) => p.replace('android.permission.', '')),
    blocked: bad.some(([, r]) => r === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN),
  }
}

/**
 * Endpoint names carry "<display name>|<app id>" so every phone knows a peer's stable app id (used in hop paths and
 * to route receipts back), whatever endpoint id the radio assigned this time.
 */
export class NearbyTransport implements Transport {
  readonly label = 'Nearby Connections (Bluetooth / Wi-Fi)'
  readonly simulated = false
  private subs: { remove(): void }[] = []
  private frameCb: (f: Frame) => void = () => {}
  private nbCb: (p: Neighbour[]) => void = () => {}
  private statusCb: (s: string) => void = () => {}
  private warnCb: (s: string) => void = () => {}
  onWarn(cb: (s: string) => void) {
    this.warnCb = cb
  }
  private stopped = false
  private me: { id: string; name: string } | null = null
  private toEndpoint = new Map<string, string>() // app id -> endpoint id
  private toApp = new Map<string, Neighbour>() // endpoint id -> neighbour (app id + name)
  private retry: ReturnType<typeof setTimeout> | null = null
  private backoff = 3000
  private prompted = false
  private blocked = false

  constructor() {
    if (Platform.OS !== 'android' || !RpNearby || !RpNearby.isAvailable()) throw new Error('Nearby Connections is not available on this device')
  }

  start(me: { id: string; name: string }) {
    this.me = me
    this.stopped = false
    const n = RpNearby!
    this.subs.push(
      n.addListener('onStatus', (e) => {
        if (this.stopped) return
        this.statusCb(e.status)
        if (/failed/.test(e.status) && !/connect to/.test(e.status)) this.scheduleRestart()
      }),
      n.addListener('onNeighbours', (e) => {
        if (this.stopped) return
        this.toEndpoint.clear()
        this.toApp.clear()
        const { neighbours, dropped } = resolveNeighbours((e.peers ?? []).map((p: any) => ({ id: String(p.id), name: String(p.name) })))
        for (const nb of neighbours) {
          this.toEndpoint.set(nb.id, nb.endpoint)
          this.toApp.set(nb.endpoint, { id: nb.id, name: nb.name })
        }
        if (dropped.length) this.warnCb(`Ignored ${dropped.length * 2} phones claiming the same radio id (possible impersonation)`)
        this.nbCb([...this.toApp.values()])
      }),
      n.addListener('onPayload', (e) => {
        if (this.stopped) return
        try {
          const nb = this.toApp.get(e.from)
          if (!nb) return // unknown or dropped (impersonating) endpoint
          if (typeof e.text !== 'string' || frameTooBig(e.text)) return // oversized frame: drop unread
          this.frameCb({ from: nb.id, fromName: nb.name, body: JSON.parse(e.text) })
        } catch {}
      }),
    )
    this.attempt()
  }

  /** Check permissions and radios, then start advertising + discovery. Re-checks until the user fixes the issue. */
  private async attempt() {
    if (this.stopped || !this.me) return
    try {
      this.statusCb('checking radios')
      const wanted = wantedPermissions(Number(Platform.Version)).filter(Boolean) as Permission[]
      const have = await Promise.all(wanted.map((p) => PermissionsAndroid.check(p)))
      if (!have.every(Boolean)) {
        // Ask once per start; afterwards poll quietly so granting it in system settings is picked up.
        const perm = this.prompted ? null : await askPermissions()
        this.prompted = true
        if (perm) this.blocked = perm.blocked
        if (this.stopped) return
        if (!perm || perm.missing.length) {
          const missing = perm?.missing ?? wanted.filter((_, i) => !have[i]).map((p) => p.replace('android.permission.', ''))
          this.statusCb(`${RADIO_ISSUE_PREFIX}${this.blocked ? 'permission-blocked' : 'permission'} ${missing.join(', ')}`)
          return this.scheduleRestart(5000)
        }
      }
      const r = RpNearby!.radioState()
      if (!r.bluetooth) {
        this.statusCb(`${RADIO_ISSUE_PREFIX}bluetooth-off`)
        return this.scheduleRestart(3000)
      }
      if (r.sdk <= 32 && !r.location) {
        this.statusCb(`${RADIO_ISSUE_PREFIX}location-off`)
        return this.scheduleRestart(3000)
      }
      await RpNearby!.start(`${this.me.name}|${this.me.id}`, SERVICE_ID)
      this.backoff = 3000
    } catch (e: any) {
      this.statusCb(`radio error: ${e?.message ?? e}`)
      this.scheduleRestart()
    }
  }

  private scheduleRestart(ms?: number) {
    if (this.stopped) return
    if (this.retry) clearTimeout(this.retry)
    const wait = ms ?? this.backoff
    if (!ms) this.backoff = Math.min(this.backoff * 2, 30_000)
    this.retry = setTimeout(() => {
      this.retry = null
      this.attempt()
    }, wait)
  }

  stop() {
    this.stopped = true
    if (this.retry) clearTimeout(this.retry)
    this.retry = null
    for (const s of this.subs) s.remove()
    this.subs = []
    this.toEndpoint.clear()
    this.toApp.clear()
    RpNearby?.stop()
  }

  send(to: string, body: any) {
    const ep = this.toEndpoint.get(to)
    const text = JSON.stringify(body)
    if (ep && !frameTooBig(text)) RpNearby?.send(ep, text)
  }

  broadcast(body: any) {
    const text = JSON.stringify(body)
    if (!frameTooBig(text)) RpNearby?.broadcast(text)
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
