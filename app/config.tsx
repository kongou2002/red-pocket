import { useEffect } from 'react'
import { router, useLocalSearchParams } from 'expo-router'
import { getState, rename, setReceiving, updateSettings } from '@/lib/engine'

// redpocket://config?name=Bao&receive=1&transport=sim  (used by the emulator demo scripts)
export default function ConfigLink() {
  const q = useLocalSearchParams<{ name?: string; receive?: string; transport?: string; proxy?: string; sim?: string }>()
  useEffect(() => {
    const go = () => {
      if (!getState().ready) return setTimeout(go, 200)
      if (q.transport === 'sim' || q.transport === 'nearby' || q.transport === 'off') updateSettings({ transport: q.transport })
      if (q.proxy) updateSettings({ proxyUrl: q.proxy })
      if (q.sim) updateSettings({ simUrl: q.sim })
      if (q.name) rename(q.name)
      if (q.receive != null) setReceiving(q.receive === '1')
      router.replace(q.receive === '1' ? '/receive' : '/')
    }
    go()
  }, [q.name, q.receive, q.transport, q.proxy, q.sim])
  return null
}
