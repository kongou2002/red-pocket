import React, { useEffect, useState } from 'react'
import { Redirect, useLocalSearchParams } from 'expo-router'
import { DEV_BUILD } from '@/lib/dev'
import { getState, rename, setOnboarded, setReceiving, updateSettings } from '@/lib/engine'
import { configLinkPatch, type ConfigLink } from '@/shared/settings-policy'

// redpocket://config?name=Bao&receive=1&transport=nearby&cluster=devnet — emulator automation, DEV BUILDS ONLY.
// In a release build this route changes nothing and just opens the app.
export default function ConfigLinkRoute() {
  const q = useLocalSearchParams<ConfigLink>()
  const [done, setDone] = useState(false)
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>
    const go = () => {
      if (!getState().ready) {
        t = setTimeout(go, 200)
        return
      }
      const p = configLinkPatch(q, DEV_BUILD)
      if (p) {
        if (Object.keys(p.settings).length) updateSettings(p.settings)
        if (p.name) rename(p.name)
        if (p.onboarded != null) setOnboarded(p.onboarded)
        if (p.receive != null) setReceiving(p.receive)
      }
      setDone(true)
    }
    go()
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q.name, q.receive, q.transport, q.proxy, q.sim, q.cluster, q.onboarded])
  if (!done) return null
  return <Redirect href={!getState().onboarded ? '/welcome' : '/'} />
}
