// One wallet interface for the whole app: a Mobile Wallet Adapter wallet (Seed Vault, Phantom, Solflare) or the
// in-app wallet ("Start without a wallet"). The in-app secret key lives only in the Android Keystore via
// expo-secure-store, never in AsyncStorage or the persisted engine state, and is never logged.
import { useSyncExternalStore } from 'react'
import * as SecureStore from 'expo-secure-store'
import { Keypair, VersionedTransaction, Transaction } from '@solana/web3.js'
import bs58 from 'bs58'
import { useMobileWallet } from '@wallet-ui/react-native-web3js'
import type { SignSummary } from '@/shared/approval'
import { requestApproval } from './approval'
import { addressOf } from './engine'

const KEY = 'redpocket.local-wallet.v1'
const OPTS: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY }

let local: Keypair | null = null
let loaded = false
const subs = new Set<() => void>()
const emit = () => subs.forEach((f) => f())

/** Load the in-app wallet (if any) from the Keystore. Call once at startup. */
export async function loadLocalWallet(): Promise<string | null> {
  try {
    const s = await SecureStore.getItemAsync(KEY, OPTS)
    local = s ? Keypair.fromSecretKey(bs58.decode(s)) : null
  } catch {
    local = null
  }
  loaded = true
  emit()
  return local?.publicKey.toBase58() ?? null
}

/** Create the in-app wallet: a fresh keypair stored only in the Android Keystore. */
export async function createLocalWallet(): Promise<string> {
  if (local) return local.publicKey.toBase58() // never replace a key that may still hold money (found when the welcome screen came back mid-onboarding)
  const kp = Keypair.generate()
  await SecureStore.setItemAsync(KEY, bs58.encode(kp.secretKey), OPTS)
  local = kp
  loaded = true
  emit()
  return kp.publicKey.toBase58()
}

/** Remove the in-app wallet from this phone (after the person backed it up or moved the funds). */
export async function forgetLocalWallet() {
  await SecureStore.deleteItemAsync(KEY, OPTS)
  local = null
  emit()
}

/**
 * The backup secret (base58, the format Phantom/Solflare "import private key" accept). Only ever shown on screen
 * after the person asks for it; never stored anywhere else.
 */
export async function revealLocalSecret(): Promise<string | null> {
  return SecureStore.getItemAsync(KEY, OPTS)
}

function useLocal() {
  return useSyncExternalStore(
    (cb) => {
      subs.add(cb)
      return () => subs.delete(cb)
    },
    () => (loaded ? (local?.publicKey.toBase58() ?? '') : null),
  )
}

export type WalletKind = 'mwa' | 'local'

/** The active wallet: the in-app one if it exists, otherwise the MWA wallet. */
export function useWallet() {
  const mwa = useMobileWallet()
  const localAddr = useLocal()
  const kind: WalletKind | null = localAddr ? 'local' : mwa.account ? 'mwa' : null
  const address = localAddr || addressOf(mwa.account)
  /**
   * `summary` is the human headline for the in-app wallet's approval screen (the fee payer and programs are decoded
   * from the transactions themselves). MWA wallets show their own UI and ignore it.
   */
  async function signTransactions<T extends VersionedTransaction | Transaction>(txs: T[], summary?: SignSummary): Promise<T[]> {
    if (local) {
      await requestApproval(txs, summary) // throws SignCancelled
      for (const tx of txs) {
        if (tx instanceof VersionedTransaction) tx.sign([local])
        else (tx as Transaction).partialSign(local)
      }
      return txs
    }
    return (await mwa.signTransactions(txs as any)) as T[]
  }
  return {
    kind,
    address,
    /** Same shape as the MWA account the rest of the app expects. */
    account: address ? { address } : null,
    loaded: localAddr !== null,
    connect: mwa.connect,
    disconnect: async () => {
      if (!local) await mwa.disconnect()
    },
    signTransactions,
  }
}
