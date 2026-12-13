// Everything behind the Give screen's prices: token choice, policy checks, greeting, offline kit.
import React from 'react'
import { GiftComposer, OfflineKit, useGiftDraft } from '@/components/give-form'
import { Screen } from '@/components/rp'

export default function GiveDetails() {
  const draft = useGiftDraft()
  return (
    <Screen title="Gift details" subtitle="CoinGecko price, sell-side depth and your offline kit">
      <GiftComposer draft={draft} />
      <OfflineKit />
    </Screen>
  )
}
