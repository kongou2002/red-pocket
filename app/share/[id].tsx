// Invite (12): publish a lucky pocket as a link for a group chat. Anyone with the link can take a share while the
// host's phone is online; the API only hands out slots (rate-limited per device and IP), the phone signs the payouts.
import React, { useEffect, useState } from 'react'
import { Share, Text, View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import * as Clipboard from 'expo-clipboard'
import * as Haptics from 'expo-haptics'
import { Envelope } from '@/components/art'
import { Icon } from '@/components/icons'
import { BackButton, Btn, C, F, Page } from '@/components/rp'
import { linkPocket, pocketLink, useEngine } from '@/lib/engine'
import { fmtQty } from '@/lib/holdings'
import { friendlyError } from '@/lib/wallet'

export default function ShareScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const pk = useEngine((s) => s.pockets[id])
  const online = useEngine((s) => s.online)
  const [left, setLeft] = useState<number | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    let live = true
    const go = () =>
      linkPocket(id)
        .then((p) => live && (setLeft(p.slotsLeft), setErr(null)))
        .catch((e) => live && setErr(friendlyError(e)))
    if (online) go()
    const t = setInterval(() => online && go(), 10_000)
    return () => {
      live = false
      clearInterval(t)
    }
  }, [id, online])
  if (!pk) return null
  const url = pocketLink(id)
  const meme = !['SOL', 'USDC'].includes(pk.symbol)
  const amount = meme ? `${fmtQty(Number(pk.totalRaw) / 10 ** pk.decimals, pk.symbol)}` : `$${pk.totalUsd.toFixed(2)} ${pk.symbol}`
  const shown = left ?? pk.shares.length
  const ready = online && left != null
  const share = async () => {
    await Share.share({ message: `I sent a lucky pocket: ${amount}, ${pk.n} shares. Open yours: ${url}` }).catch(() => {})
  }
  const copy = async () => {
    await Clipboard.setStringAsync(url)
    Haptics.selectionAsync().catch(() => {})
    setCopied(true)
    setTimeout(() => setCopied(false), 1600)
  }
  return (
    <Page style={{ paddingBottom: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 }}>
        <BackButton onPress={() => (router.canGoBack() ? router.back() : router.replace(`/host/${id}`))} />
        <Text style={{ fontFamily: F.xb, fontSize: 17, color: C.text }}>Invite</Text>
        <View style={{ width: 44 }} />
      </View>
      <View style={{ flex: 1, justifyContent: 'center', gap: 14 }}>
        <Text style={{ fontFamily: F.sb, fontSize: 12, color: C.muted, paddingLeft: 4 }}>Preview in group chat</Text>
        <View style={{ width: 290, backgroundColor: C.surface, borderRadius: 20, borderBottomLeftRadius: 6, overflow: 'hidden' }}>
          <View style={{ height: 150, backgroundColor: '#2A1416', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
            <View style={{ position: 'absolute', width: 240, height: 240, borderRadius: 999, backgroundColor: 'rgba(229,54,59,0.16)' }} />
            <Envelope w={84} h={116} symbol="$" style={{ transform: [{ rotate: '-4deg' }] }} />
          </View>
          <View style={{ paddingHorizontal: 14, paddingTop: 12, paddingBottom: 14, gap: 4 }}>
            <Text style={{ fontFamily: F.b, fontSize: 15, color: C.text }}>You sent a lucky pocket</Text>
            <Text style={{ fontFamily: F.sb, fontSize: 13, color: C.gold }}>
              {amount} · {pk.n} shares
            </Text>
            <Text style={{ fontFamily: F.m, fontSize: 12, color: C.muted }} numberOfLines={1}>
              {url.replace('https://', '')}
            </Text>
          </View>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: C.surface, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 12 }}>
          <View style={{ gap: 2, flex: 1 }}>
            <Text style={{ fontFamily: F.b, fontSize: 14, color: C.text }}>
              {shown} of {pk.n} left
            </Text>
            <Text style={{ fontFamily: F.sb, fontSize: 12, color: C.muted }}>Link works until all are opened. Your phone pays each share while it is online.</Text>
          </View>
          <View style={{ flexDirection: 'row', marginLeft: 10 }}>
            {Array.from({ length: pk.n }, (_, i) => (
              <View key={i} style={{ width: 12, height: 12, borderRadius: 999, marginLeft: 4, backgroundColor: i < pk.n - shown ? C.line : C.gold }} />
            ))}
          </View>
        </View>
        {err ? <Text style={{ fontFamily: F.sb, fontSize: 12, color: C.link, textAlign: 'center' }}>{err}</Text> : null}
        {!online ? <Text style={{ fontFamily: F.sb, fontSize: 12, color: C.gold, textAlign: 'center' }}>Invite links need internet. Holding phones works offline.</Text> : null}
      </View>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Btn title="Share to group" icon="share" disabled={!ready} onPress={share} style={{ flex: 1 }} />
        <Btn title={copied ? 'Copied' : 'Copy'} kind="secondary" icon={copied ? 'check' : 'copy'} disabled={!ready} onPress={copy} />
      </View>
    </Page>
  )
}
