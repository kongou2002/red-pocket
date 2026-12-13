import { Redirect, Tabs } from 'expo-router'
import React from 'react'
import { MaterialIcons } from '@expo/vector-icons'
import { C, F } from '@/components/rp'
import { useEngine } from '@/lib/engine'

export default function TabLayout() {
  const ready = useEngine((s) => s.ready)
  const onboarded = useEngine((s) => s.onboarded)
  if (ready && !onboarded) return <Redirect href="/welcome" />
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: C.text,
        tabBarInactiveTintColor: C.muted,
        tabBarStyle: { backgroundColor: C.bg, borderTopColor: C.surface, height: 62, paddingBottom: 8 },
        tabBarLabelStyle: { fontFamily: F.sb, fontSize: 11.5 },
        sceneStyle: { backgroundColor: C.bg },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Give', tabBarIcon: ({ color }) => <MaterialIcons name="card-giftcard" size={24} color={color as string} /> }} />
      <Tabs.Screen name="receive" options={{ title: 'Receive', tabBarIcon: ({ color }) => <MaterialIcons name="move-to-inbox" size={24} color={color as string} /> }} />
      <Tabs.Screen name="history" options={{ title: 'History', tabBarIcon: ({ color }) => <MaterialIcons name="history" size={24} color={color as string} /> }} />
    </Tabs>
  )
}
