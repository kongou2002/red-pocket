// "Hold to sign": the red primary action, but it only fires after a deliberate press-and-hold (~0.6 s) with a fill.
import React, { useEffect, useRef, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import * as Haptics from 'expo-haptics'
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { useReduceMotion } from './art'
import { Icon } from './icons'
import { C, F } from './rp'

export function HoldButton({ label, holdingLabel = 'Keep holding…', onComplete, ms = 600, disabled }: { label: string; holdingLabel?: string; onComplete: () => void; ms?: number; disabled?: boolean }) {
  const reduce = useReduceMotion()
  const width = useSharedValue(0)
  const fill = useSharedValue(0)
  const [holding, setHolding] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const done = useRef(false)
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    [],
  )

  const start = () => {
    if (disabled || done.current) return
    setHolding(true)
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {})
    // reduced motion: no sweeping fill, the button just shows it is held (same hold time)
    fill.value = reduce ? 0.12 : withTiming(1, { duration: ms, easing: Easing.linear })
    timer.current = setTimeout(() => {
      done.current = true
      fill.value = 1
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {})
      onComplete()
    }, ms)
  }
  const stop = () => {
    if (done.current) return
    if (timer.current) clearTimeout(timer.current)
    setHolding(false)
    fill.value = reduce ? 0 : withTiming(0, { duration: 160 })
  }
  const fillStyle = useAnimatedStyle(() => ({ width: fill.value * width.value }))

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint="Press and hold to sign"
      accessibilityActions={[{ name: 'activate', label }]}
      onAccessibilityAction={() => {
        if (disabled || done.current) return
        done.current = true
        onComplete()
      }}
      disabled={disabled}
      onPressIn={start}
      onPressOut={stop}
      onLayout={(e) => (width.value = e.nativeEvent.layout.width)}
      style={{ borderRadius: 18, backgroundColor: C.red, minHeight: 60, overflow: 'hidden', opacity: disabled ? 0.5 : 1 }}
    >
      <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: 0, top: 0, bottom: 0, backgroundColor: C.redDeep }, fillStyle]} />
      <View pointerEvents="none" style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 6, paddingRight: 18, minHeight: 60 }}>
        <View style={{ width: 48, height: 48, borderRadius: 14, backgroundColor: C.redPressed, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="shield" size={26} color={C.white} />
        </View>
        <Text style={{ fontFamily: F.b, fontSize: 17, color: C.white }}>{holding ? holdingLabel : label}</Text>
      </View>
    </Pressable>
  )
}
