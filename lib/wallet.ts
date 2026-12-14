// Wallet onboarding helpers: Red Pocket signs only through Mobile Wallet Adapter, so any MWA wallet works.
import { Linking } from 'react-native'

/** MWA wallets a stranger can install from Google Play. The Seeker ships with its own MWA wallet. */
export const WALLET_APPS = [
  { name: 'Phantom', pkg: 'app.phantom' },
  { name: 'Solflare', pkg: 'com.solflare.mobile' },
]

/** MWA throws ERROR_WALLET_NOT_FOUND ("Found no installed wallet…") when no wallet app can answer. */
export function isNoWalletError(e: unknown): boolean {
  const any = e as { code?: unknown; message?: unknown } | null
  return /WALLET_NOT_FOUND|no installed wallet|not installed|ActivityNotFound/i.test(`${any?.code ?? ''} ${any?.message ?? e}`)
}

/** The user closed the wallet or said no: not an error worth a red banner. */
export function isUserDeclined(e: unknown): boolean {
  const any = e as { code?: unknown; message?: unknown } | null
  return /declined|cancel|rejected|ERROR_AUTHORIZATION_FAILED|4001/i.test(`${any?.code ?? ''} ${any?.message ?? e}`)
}

export function openStore(pkg: string) {
  Linking.openURL(`market://details?id=${pkg}`).catch(() => Linking.openURL(`https://play.google.com/store/apps/details?id=${pkg}`))
}

/** The person pressed Cancel (or back) on the in-app wallet's approval screen. */
export const isSignCancelled = (e: unknown) => (e as { name?: unknown } | null)?.name === 'SignCancelled'

export function friendlyError(e: unknown): string {
  if (isSignCancelled(e)) return 'Cancelled'
  if (isNoWalletError(e)) return 'No wallet app found on this phone. Install Phantom or Solflare, then try again.'
  if (isUserDeclined(e)) return 'Cancelled in the wallet.'
  const msg = String((e as { message?: unknown } | null)?.message ?? e)
  if (/Network request failed|Failed to fetch|aborted/i.test(msg)) return 'Could not reach the Red Pocket API. Check your internet and try again.'
  return msg
}
