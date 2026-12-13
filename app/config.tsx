import React, { useEffect, useState } from 'react'
import { Redirect, useLocalSearchParams } from 'expo-router'
import { getState, rename, setOnboarded, setReceiving, updateSettings } from '@/lib/engine'

// redpocket://config?name=Bao&receive=1&transport=sim&cluster=devnet  (used by the emulator demo scripts)
export default function ConfigLink() {
  const q = useLocalSearchParams<{ name?: string; receive?: string; transport?: string; proxy?: string; sim?: string; cluster?: string; onboarded?: string }>()
  const [done, setDone] = useState(false)
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>
    const go = () => {
      if (!getState().ready) {
        t = setTimeout(go, 200)
        return
      }
      if (q.transport === 'sim' || q.transport === 'nearby' || q.transport === 'off') updateSettings({ transport: q.transport })
      if (q.proxy) updateSettings({ proxyUrl: q.proxy })
      if (q.cluster === 'devnet' || q.cluster === 'mainnet-beta') updateSettings({ cluster: q.cluster })
      if (q.sim) updateSettings({ simUrl: q.sim })
      if (q.name) rename(q.name)
      if (q.onboarded != null) setOnboarded(q.onboarded === '1')
      if (q.receive != null) setReceiving(q.receive === '1')
      setDone(true)
    }
    go()
    return () => clearTimeout(t)
  }, [q.name, q.receive, q.transport, q.proxy, q.sim, q.cluster, q.onboarded])
  if (!done) return null
  return <Redirect href={!getState().onboarded ? '/welcome' : q.receive === '1' ? '/receive' : '/'} />
}
