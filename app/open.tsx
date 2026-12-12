import React, { useEffect, useState } from 'react'
import { Redirect, router, useLocalSearchParams } from 'expo-router'
import { Btn, Screen, T } from '@/components/rp'
import { acceptLink, getState } from '@/lib/engine'

// redpocket://open?p=<packet>  (QR / deep-link fallback transport)
export default function OpenLink() {
  const { p } = useLocalSearchParams<{ p?: string }>()
  const [err, setErr] = useState<string | null>(null)
  const [id, setId] = useState<string | null>(null)
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>
    const go = () => {
      if (!getState().ready) {
        t = setTimeout(go, 200)
        return
      }
      try {
        if (!p) throw new Error('No envelope in this link')
        const res = acceptLink(p)
        if (!res.ok) throw new Error(res.error)
        setId(res.id)
      } catch (e: any) {
        setErr(e?.message ?? String(e))
      }
    }
    go()
    return () => clearTimeout(t)
  }, [p])
  if (id) return <Redirect href={`/envelope/${id}`} />
  return (
    <Screen title="Opening envelope">
      <T>{err ?? 'Verifying the signed transaction and CoinGecko snapshot…'}</T>
      {err ? <Btn title="Back" onPress={() => router.replace('/')} /> : null}
    </Screen>
  )
}
