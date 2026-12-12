import React, { useEffect, useState } from 'react'
import { Redirect, useLocalSearchParams } from 'expo-router'
import { getState, rename, setReceiving, updateSettings } from '@/lib/engine'

// redpocket://config?name=Bao&receive=1&transport=sim  (used by the emulator demo scripts)
export default function ConfigLink() {
  const q = useLocalSearchParams<{ name?: string; receive?: string; transport?: string; proxy?: string; sim?: string }>()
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
      if (q.sim) updateSettings({ simUrl: q.sim })
      if (q.name) rename(q.name)
      if (q.receive != null) setReceiving(q.receive === '1')
      setDone(true)
    }
    go()
    return () => clearTimeout(t)
  }, [q.name, q.receive, q.transport, q.proxy, q.sim])
  if (!done) return null
  return <Redirect href={q.receive === '1' ? '/receive' : '/'} />
}
