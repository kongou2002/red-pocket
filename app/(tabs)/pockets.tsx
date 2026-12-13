// Nearby tab: lucky pockets being shared by phones around you (over Nearby, no internet), and "Start a pocket".
import React from 'react'
import { Pressable, ScrollView, Text, View } from 'react-native'
import { router } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Radar } from '@/components/art'
import { Btn, C, F, Logo, StatusChip, fmtUsd } from '@/components/rp'
import { TAB_SPACE } from '@/components/tabbar'
import { useEngine } from '@/lib/engine'

export default function Pockets() {
  const pockets = useEngine((s) => (s as any).nearbyPockets as { id: string; host: string; totalUsd: number; left: number; slots: number }[] | undefined) ?? []
  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: C.bg }}>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 12, paddingBottom: TAB_SPACE, flexGrow: 1 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 }}>
          <Text style={{ fontFamily: F.xb, fontSize: 22, letterSpacing: -0.4, color: C.text }}>Nearby</Text>
          <StatusChip />
        </View>
        <View style={{ alignItems: 'center', marginTop: 8 }}>
          <Radar
            size={300}
            center={
              <View style={{ width: 60, height: 60, borderRadius: 18, backgroundColor: C.red, alignItems: 'center', justifyContent: 'center' }}>
                <Logo size={26} inverted />
              </View>
            }
          />
        </View>
        <View style={{ gap: 10, marginTop: 8 }}>
          {pockets.length === 0 ? (
            <Text style={{ fontFamily: F.sb, fontSize: 13, color: C.muted, textAlign: 'center' }}>No lucky pockets nearby yet. Start one and pass the phone around.</Text>
          ) : (
            pockets.map((p) => (
              <Pressable key={p.id} onPress={() => router.push(`/pocket/${p.id}`)} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: C.surface, borderRadius: 20, padding: 14 }}>
                <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: C.red, alignItems: 'center', justifyContent: 'center' }}>
                  <Logo size={22} inverted />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontFamily: F.b, fontSize: 15, color: C.text }}>{p.host}'s lucky pocket</Text>
                  <Text style={{ fontFamily: F.sb, fontSize: 12, color: C.muted }}>
                    {fmtUsd(p.totalUsd)} · {p.left} of {p.slots} left
                  </Text>
                </View>
                <View style={{ minHeight: 36, paddingHorizontal: 14, borderRadius: 999, backgroundColor: C.red, justifyContent: 'center' }}>
                  <Text style={{ fontFamily: F.b, fontSize: 13, color: C.white }}>Join</Text>
                </View>
              </Pressable>
            ))
          )}
          <Btn title="Start a pocket" onPress={() => router.push('/lucky')} />
        </View>
      </ScrollView>
    </SafeAreaView>
  )
}
