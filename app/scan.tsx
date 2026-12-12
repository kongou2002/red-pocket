import React, { useRef, useState } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { router } from 'expo-router'
import { CameraView, useCameraPermissions } from 'expo-camera'
import { MaterialIcons } from '@expo/vector-icons'
import { Btn, C, Card, Screen, T } from '@/components/rp'
import { acceptLink } from '@/lib/engine'

// Scans a receive code (redpocket://to?...) or an envelope QR (redpocket://open?p=...).
export default function Scan() {
  const [perm, requestPerm] = useCameraPermissions()
  const [err, setErr] = useState<string | null>(null)
  const handled = useRef(false)
  const onScan = ({ data }: { data: string }) => {
    if (handled.current) return
    try {
      const url = new URL(data.replace('redpocket://', 'https://x/'))
      if (url.pathname === '/to') {
        handled.current = true
        router.replace(`/to?w=${url.searchParams.get('w')}&n=${encodeURIComponent(url.searchParams.get('n') ?? '')}`)
      } else if (url.pathname === '/open') {
        const res = acceptLink(url.searchParams.get('p') ?? '')
        if (!res.ok) throw new Error(res.error)
        handled.current = true
        router.replace(`/envelope/${res.id}`)
      } else setErr('Not a Red Pocket code')
    } catch (e: any) {
      setErr(e?.message ?? 'Not a Red Pocket code')
    }
  }
  return (
    <Screen
      title="Scan"
      subtitle="A receive code or an envelope QR"
      right={
        <Pressable onPress={() => router.back()} hitSlop={12}>
          <MaterialIcons name="close" size={28} color="#fff" />
        </Pressable>
      }
    >
      {!perm?.granted ? (
        <Card>
          <T>Red Pocket needs the camera to scan codes.</T>
          <Btn title="Allow camera" onPress={requestPerm} />
        </Card>
      ) : (
        <View style={{ height: 420, borderRadius: 18, overflow: 'hidden', borderWidth: 3, borderColor: C.gold }}>
          <CameraView style={StyleSheet.absoluteFill} facing="back" barcodeScannerSettings={{ barcodeTypes: ['qr'] }} onBarcodeScanned={onScan} />
        </View>
      )}
      {err ? <T style={{ color: C.red }}>{err}</T> : null}
    </Screen>
  )
}
