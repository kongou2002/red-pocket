import React, { useEffect, useState } from 'react'
import { router, useLocalSearchParams } from 'expo-router'
import { Btn, Screen, T } from '@/components/rp'
import { acceptLink, getState } from '@/lib/engine'

// redpocket://open?p=<packet>  (QR / deep-link fallback transport)
export default function OpenLink() {
  const { p } = useLocalSearchParams<{ p?: string }>()
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    const go = () => {
      if (!getState().ready) return setTimeout(go, 200)
      try {
        if (!p) throw new Error('No envelope in this link')
        const res = acceptLink(p)
        if (!res.ok) throw new Error(res.error)
        router.replace(`/envelope/${res.id}`)
      } catch (e: any) {
        setErr(e?.message ?? String(e))
      }
    }
    go()
  }, [p])
  return (
    <Screen title="Opening envelope">
      <T>{err ?? 'Verifying the signed transaction and CoinGecko snapshot…'}</T>
      {err ? <Btn title="Back" onPress={() => router.replace('/')} /> : null}
    </Screen>
  )
}
