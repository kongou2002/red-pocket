import React, { useState } from 'react'
import { Pressable } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { MaterialIcons } from '@expo/vector-icons'
import { GiftComposer, OfflineKit, useGiftDraft, useSignAndHand } from '@/components/give-form'
import { Btn, C, Card, H, Screen, T, short } from '@/components/rp'
import { readyNonce } from '@/lib/engine'

// redpocket://to?w=<wallet>&n=<name>  (scanned receive code: give without a radio link, then show a QR)
export default function GiveTo() {
  const { w, n } = useLocalSearchParams<{ w: string; n?: string }>()
  const draft = useGiftDraft()
  const signAndHand = useSignAndHand()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const name = n ?? short(w, 4)
  return (
    <Screen
      title={`Give to ${name}`}
      subtitle={short(w, 6)}
      right={
        <Pressable onPress={() => router.back()} hitSlop={12}>
          <MaterialIcons name="close" size={28} color="#fff" />
        </Pressable>
      }
    >
      <OfflineKit />
      <GiftComposer draft={draft} />
      <Card tone="gold">
        <H>Sign the envelope</H>
        <T small>Your wallet signs it (no internet needed). Then show the envelope QR to {name}.</T>
        <Btn
          title="Sign with wallet"
          icon="draw"
          busy={busy}
          disabled={!draft.ok || !readyNonce()}
          onPress={async () => {
            setErr(null)
            setBusy(true)
            try {
              const packet = await signAndHand(draft, { name, wallet: w })
              router.replace(`/envelope/${packet.id}`)
            } catch (e: any) {
              setErr(e?.message ?? String(e))
            } finally {
              setBusy(false)
            }
          }}
        />
        {err ? <T small style={{ color: C.red }}>{err}</T> : null}
      </Card>
    </Screen>
  )
}
