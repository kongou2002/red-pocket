// "Lan wants to give you $10": the receiver accepts on their own phone (tap or shake) before the giver signs.
import React, { useEffect } from 'react'
import { Modal, Text, View } from 'react-native'
import { Accelerometer } from 'expo-sensors'
import * as Haptics from 'expo-haptics'
import { Btn, C, F } from './rp'
import { answerOffer, useEngine } from '@/lib/engine'
import { fingerprint } from '@/shared/peers'

export function OfferSheet() {
  const offer = useEngine((s) => s.offers[s.offers.length - 1])
  const wallet = useEngine((s) => s.wallet)
  useEffect(() => {
    if (!offer) return
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {})
    Accelerometer.setUpdateInterval(80)
    let hits = 0
    let last = 0
    const sub = Accelerometer.addListener(({ x, y, z }) => {
      if (Math.sqrt(x * x + y * y + z * z) > 1.7) {
        const t = Date.now()
        hits = t - last < 1200 ? hits + 1 : 1
        last = t
        if (hits >= 2) {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {})
          answerOffer(offer.offerId, true)
        }
      }
    })
    return () => sub.remove()
  }, [offer])
  if (!offer || !wallet) return null
  return (
    <Modal transparent animationType="slide" visible onRequestClose={() => answerOffer(offer.offerId, false)}>
      <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.55)' }}>
        <View style={{ backgroundColor: C.surface, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 22, paddingBottom: 34, gap: 14 }}>
          <Text style={{ fontFamily: F.sb, fontSize: 14, color: C.muted, textAlign: 'center' }}>{offer.fromName} wants to give you</Text>
          <Text style={{ fontFamily: F.xb, fontSize: 52, letterSpacing: -2, color: C.text, textAlign: 'center' }}>${offer.usd.toFixed(2)}</Text>
          <Text style={{ fontFamily: F.sb, fontSize: 13, color: C.muted, textAlign: 'center' }}>in {offer.symbol}</Text>
          <View style={{ alignItems: 'center', gap: 4, backgroundColor: C.surface2, borderRadius: 18, padding: 12 }}>
            <Text style={{ fontFamily: F.sb, fontSize: 12, color: C.muted }}>Your code · they should see the same</Text>
            <Text style={{ fontSize: 28 }}>{fingerprint(wallet)}</Text>
          </View>
          <Btn title="Accept · or shake" onPress={() => answerOffer(offer.offerId, true)} />
          <Btn title="Not now" kind="secondary" onCard onPress={() => answerOffer(offer.offerId, false)} />
        </View>
      </View>
    </Modal>
  )
}
