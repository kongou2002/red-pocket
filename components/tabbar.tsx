// Floating glass pill tab bar: 14 px from the sides, 24 px from the bottom, 60 tall, blurred. Icons only; the
// active tab gets a glass pill and the filled icon. Content scrolls underneath it (screens pad by TAB_SPACE).
import React from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { BlurView } from 'expo-blur'
import * as Haptics from 'expo-haptics'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { BottomTabBarProps } from 'expo-router/build/layouts/Tabs'
import { Icon, type IconName } from './icons'
import { C, F, Logo, initial } from './rp'
import { displayName, useEngine } from '@/lib/engine'

/** Bottom padding a tab screen needs so its last row clears the floating bar. */
export const TAB_SPACE = 24 + 60 + 16

const ICON: Record<string, IconName> = { index: 'home', coins: 'search', activity: 'history' }
const LABEL: Record<string, string> = { index: 'Home', coins: 'Search', pockets: 'Nearby', activity: 'Activity', profile: 'Profile' }

export function FloatingTabBar({ state, emitter, navigateToTab }: BottomTabBarProps) {
  const insets = useSafeAreaInsets()
  const name = useEngine((s) => displayName(s))
  return (
    <View pointerEvents="box-none" style={[st.wrap, { bottom: 24 + Math.max(0, insets.bottom - 8) }]}>
      <BlurView intensity={40} tint="dark" experimentalBlurMethod="dimezisBlurView" style={st.bar}>
        <View style={st.inner}>
          {state.routes.map((route, i) => {
            const active = state.index === i
            const go = () => {
              const e = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true } as any) as any
              if (!active && !e?.defaultPrevented) {
                Haptics.selectionAsync().catch(() => {})
                navigateToTab(route.key)
              }
            }
            return (
              <Pressable key={route.key} onPress={go} accessibilityRole="tab" accessibilityState={{ selected: active }} accessibilityLabel={LABEL[route.name] ?? route.name} style={[st.tab, active && st.tabActive]}>
                {route.name === 'pockets' ? (
                  <View style={st.brand}>
                    <Logo size={20} inverted />
                  </View>
                ) : route.name === 'profile' ? (
                  <View style={st.avatar}>
                    <Text style={st.avatarText}>{initial(name)}</Text>
                  </View>
                ) : (
                  <Icon name={ICON[route.name] ?? 'home'} size={22} weight={active ? 'fill' : 'regular'} color={active ? C.white : 'rgba(247,242,240,0.62)'} />
                )}
              </Pressable>
            )
          })}
        </View>
      </BlurView>
    </View>
  )
}

const st = StyleSheet.create({
  wrap: { position: 'absolute', left: 14, right: 14, height: 60 },
  bar: {
    flex: 1,
    borderRadius: 999,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    backgroundColor: 'rgba(36,27,29,0.52)',
  },
  inner: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 8 },
  tab: { width: 58, height: 46, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  tabActive: { backgroundColor: 'rgba(255,255,255,0.14)' },
  brand: { width: 34, height: 34, borderRadius: 11, backgroundColor: C.red, alignItems: 'center', justifyContent: 'center' },
  avatar: { width: 28, height: 28, borderRadius: 999, backgroundColor: C.gold, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontFamily: F.xb, fontSize: 12, color: C.bg },
})
