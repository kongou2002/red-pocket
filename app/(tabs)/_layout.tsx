import { Tabs } from 'expo-router'
import React from 'react'
import { MaterialIcons } from '@expo/vector-icons'
import { C } from '@/components/rp'

export default function TabLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: C.red,
        tabBarInactiveTintColor: C.muted,
        tabBarStyle: { backgroundColor: '#fff', borderTopColor: C.line, height: 64, paddingBottom: 8 },
        tabBarLabelStyle: { fontWeight: '600' },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Give', tabBarIcon: ({ color }) => <MaterialIcons name="card-giftcard" size={26} color={color as string} /> }} />
      <Tabs.Screen name="receive" options={{ title: 'Receive', tabBarIcon: ({ color }) => <MaterialIcons name="move-to-inbox" size={26} color={color as string} /> }} />
      <Tabs.Screen name="mesh" options={{ title: 'Mesh', tabBarIcon: ({ color }) => <MaterialIcons name="hub" size={26} color={color as string} /> }} />
      <Tabs.Screen name="settings" options={{ title: 'Settings', tabBarIcon: ({ color }) => <MaterialIcons name="tune" size={26} color={color as string} /> }} />
    </Tabs>
  )
}
