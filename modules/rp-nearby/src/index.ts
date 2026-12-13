import { requireOptionalNativeModule } from 'expo-modules-core'

type Events = {
  onStatus: (e: { status: string }) => void
  onNeighbours: (e: { peers: { id: string; name: string }[] }) => void
  onPayload: (e: { from: string; fromName: string; text: string }) => void
}

type RpNearbyNative = {
  isAvailable(): boolean
  radioState(): { bluetooth: boolean; location: boolean; wifi: boolean; sdk: number }
  start(name: string, serviceId: string): Promise<void>
  stop(): void
  send(endpointId: string, text: string): void
  broadcast(text: string): void
  addListener<K extends keyof Events>(event: K, listener: Events[K]): { remove(): void }
}

/** Null where the native module is not linked (e.g. Expo Go or web). */
export const RpNearby = requireOptionalNativeModule<RpNearbyNative>('RpNearby')
