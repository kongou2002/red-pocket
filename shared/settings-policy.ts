// Who may change where the app talks to. Pure, so it is unit-tested (test/security.test.ts).

/** The only API the release build trusts without asking. */
export const DEFAULT_API_ORIGIN = 'https://api.channguyen.io.vn'
export const DEFAULT_API_URL = `${DEFAULT_API_ORIGIN}/redpocket`

/** True for the default Red Pocket API (exact origin, path under /redpocket). */
export function isAllowedApiUrl(url: string): boolean {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && u.origin === DEFAULT_API_ORIGIN && (u.pathname === '/redpocket' || u.pathname.startsWith('/redpocket/'))
  } catch {
    return false
  }
}

type Transport = 'sim' | 'nearby' | 'off'
export type SettingsPatch = Partial<{ proxyUrl: string; simUrl: string; transport: Transport; cluster: 'devnet' | 'mainnet-beta' }>

/**
 * Release builds never run the simulated radio (a host-side hub could invent peers and receipts) and never change
 * the hub URL. Dev builds (__DEV__ or EXPO_PUBLIC_DEV_LINKS=1 at build time) may.
 */
export function sanitizeSettings(patch: SettingsPatch, dev: boolean): SettingsPatch {
  const out: SettingsPatch = { ...patch }
  if (!dev) {
    if (out.transport === 'sim') delete out.transport
    delete out.simUrl
  }
  return out
}

export type ConfigLink = { name?: string; receive?: string; transport?: string; proxy?: string; sim?: string; cluster?: string; onboarded?: string }

/**
 * redpocket://config?... is a test-automation hook. In a release build it does nothing at all: a link or QR from a
 * stranger must never re-point the API, the radio hub or the network. Returns null when the link is ignored.
 */
export function configLinkPatch(q: ConfigLink, dev: boolean) {
  if (!dev) return null
  const settings: SettingsPatch = {}
  if (q.transport === 'sim' || q.transport === 'nearby' || q.transport === 'off') settings.transport = q.transport
  if (q.proxy) settings.proxyUrl = q.proxy.replace(/\/$/, '')
  if (q.cluster === 'devnet' || q.cluster === 'mainnet-beta') settings.cluster = q.cluster
  if (q.sim) settings.simUrl = q.sim
  return {
    settings: sanitizeSettings(settings, dev),
    name: q.name,
    onboarded: q.onboarded == null ? undefined : q.onboarded === '1',
    receive: q.receive == null ? undefined : q.receive === '1',
  }
}
