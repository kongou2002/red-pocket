import { Redirect, Tabs } from 'expo-router'
import React from 'react'
import { C } from '@/components/rp'
import { FloatingTabBar } from '@/components/tabbar'
import { useEngine } from '@/lib/engine'

/** Five tabs under a floating glass pill: Home, Search (coins), Nearby (pockets), Activity, Profile. */
export default function TabLayout() {
  const ready = useEngine((s) => s.ready)
  const onboarded = useEngine((s) => s.onboarded)
  if (ready && !onboarded) return <Redirect href="/welcome" />
  return (
    <Tabs tabBar={(p) => <FloatingTabBar {...p} />} screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: C.bg } }}>
      <Tabs.Screen name="index" options={{ title: 'Home' }} />
      <Tabs.Screen name="coins" options={{ title: 'Search' }} />
      <Tabs.Screen name="pockets" options={{ title: 'Nearby' }} />
      <Tabs.Screen name="activity" options={{ title: 'Activity' }} />
      <Tabs.Screen name="profile" options={{ title: 'Profile' }} />
    </Tabs>
  )
}
