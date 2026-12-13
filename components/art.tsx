// Envelope art and motion: the welcome fan-out, the waiting wiggle, the open burst, the radar.
import React, { useEffect, useState } from 'react'
import { AccessibilityInfo, Text, View, ViewStyle } from 'react-native'
import * as Haptics from 'expo-haptics'
import Animated, {
  Easing,
  cancelAnimation,
  runOnJS,
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  type SharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated'
import Svg, { Circle, Path } from 'react-native-svg'
import { C, F } from './rp'

const AnimatedPath = Animated.createAnimatedComponent(Path)

export function useReduceMotion() {
  const [reduce, setReduce] = useState(false)
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduce)
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce)
    return () => sub.remove()
  }, [])
  return reduce
}

/** A red envelope: flap, gold seal, optional "RED POCKET" label. */
export function Envelope({ w, h, color = C.red, flap = C.flap, seal = true, label, symbol, style }: {
  w: number
  h: number
  color?: string
  flap?: string
  seal?: boolean
  label?: boolean
  symbol?: string
  style?: ViewStyle
}) {
  const sealSize = Math.round(w * 0.29)
  return (
    <View style={[{ width: w, height: h, borderRadius: w * 0.17, backgroundColor: color, overflow: 'hidden' }, style]}>
      <View style={{ position: 'absolute', left: -w * 0.12, right: -w * 0.12, top: -h * 0.45, height: h * 0.82, borderBottomLeftRadius: w, borderBottomRightRadius: w, backgroundColor: flap }} />
      {seal ? (
        <View
          style={{
            position: 'absolute',
            left: (w - sealSize) / 2,
            top: h * 0.3,
            width: sealSize,
            height: sealSize,
            borderRadius: 999,
            backgroundColor: C.gold,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {symbol ? <Text style={{ fontFamily: F.xb, color: '#8A2A00', fontSize: sealSize * 0.46 }}>{symbol}</Text> : null}
        </View>
      ) : null}
      {label ? (
        <Text style={{ position: 'absolute', left: 0, right: 0, bottom: h * 0.1, textAlign: 'center', fontFamily: F.b, fontSize: 13, letterSpacing: 2, color: '#FFD7D8' }}>
          RED POCKET
        </Text>
      ) : null}
    </View>
  )
}

/** Welcome art: one envelope that fans out into three, once, ~300 ms after mount (spring, damping ~12). */
export function FanEnvelopes() {
  const reduce = useReduceMotion()
  const fan = useSharedValue(0)
  const pop = useSharedValue(1)
  useEffect(() => {
    if (reduce) {
      fan.value = 1
      return
    }
    fan.value = withDelay(300, withSpring(1, { damping: 12, stiffness: 140 }))
    pop.value = withDelay(300, withSequence(withTiming(1.06, { duration: 200 }), withTiming(1, { duration: 300 })))
  }, [reduce, fan, pop])
  // Pivot near the bottom (origin 50% 90%): rotate around a point 40% of the height below the centre.
  const PIV = 60 // 40% of the 150 px height
  const left = useAnimatedStyle(() => ({
    transform: [
      { translateX: -73 * fan.value },
      { translateY: PIV },
      { rotate: `${-12 * fan.value}deg` },
      { translateY: -PIV },
      { scale: 0.86 + 0.14 * fan.value },
    ],
  }))
  const right = useAnimatedStyle(() => ({
    transform: [
      { translateX: 63 * fan.value },
      { translateY: PIV },
      { rotate: `${10 * fan.value}deg` },
      { translateY: -PIV },
      { scale: 0.86 + 0.14 * fan.value },
    ],
  }))
  const front = useAnimatedStyle(() => ({ transform: [{ scale: pop.value }] }))
  return (
    <View style={{ height: 210, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View style={[{ position: 'absolute', top: 30 }, left]}>
        <Envelope w={110} h={150} color={C.redDeep} flap={C.redDeep} seal={false} />
      </Animated.View>
      <Animated.View style={[{ position: 'absolute', top: 24 }, right]}>
        <Envelope w={110} h={150} color={C.redPressed} flap={C.redPressed} seal={false} />
      </Animated.View>
      <Animated.View style={[{ position: 'absolute', top: 10, shadowColor: C.red, shadowOpacity: 0.35, shadowRadius: 24, elevation: 16 }, front]}>
        <Envelope w={128} h={176} />
      </Animated.View>
    </View>
  )
}

const WIGGLE = [-4, 9, -11, 9, -9, 7, -7, 5, -5, 2, -4]

/** Closed envelope: wiggles ~2 s, rests ~1 s, loops; pivot near the bottom; light haptic tick per wiggle. */
export function WigglingEnvelope({ symbol, active = true }: { symbol?: string; active?: boolean }) {
  const reduce = useReduceMotion()
  const rot = useSharedValue(-4)
  const tick = () => Haptics.selectionAsync().catch(() => {})
  useEffect(() => {
    if (reduce || !active) {
      cancelAnimation(rot)
      rot.value = -4
      return
    }
    const step = 2000 / (WIGGLE.length - 1)
    const one = withSequence(
      withTiming(-4, { duration: 1 }, (done) => {
        if (done) runOnJS(tick)()
      }),
      ...WIGGLE.slice(1).map((d) => withTiming(d, { duration: step, easing: Easing.inOut(Easing.quad) })),
      withTiming(-4, { duration: 1000 }), // hold ~1 s
    )
    rot.value = withRepeat(one, -1)
    return () => cancelAnimation(rot)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduce, active])
  const H = 268
  const style = useAnimatedStyle(() => ({
    transform: [{ translateY: H * 0.35 }, { rotate: `${rot.value}deg` }, { translateY: -H * 0.35 }],
  }))
  return (
    <Animated.View style={[{ shadowColor: C.red, shadowOpacity: 0.3, shadowRadius: 30, elevation: 18 }, style]}>
      <Envelope w={196} h={H} symbol={symbol ?? '$'} label />
    </Animated.View>
  )
}

/** Waves radiating from the centre icon (3 rings, staggered), a dark centre disk and a heartbeat icon. */
export function Radar({ size, center }: { size: number; center?: React.ReactNode }) {
  const reduce = useReduceMotion()
  const rings = [useSharedValue(0), useSharedValue(0), useSharedValue(0)]
  const beat = useSharedValue(1)
  useEffect(() => {
    if (reduce) return
    rings.forEach((r, i) => {
      r.value = withDelay(i * 800, withRepeat(withTiming(1, { duration: 2400, easing: Easing.bezier(0.2, 0.6, 0.3, 1) }), -1))
    })
    beat.value = withRepeat(withSequence(withTiming(1.08, { duration: 200 }), withTiming(1, { duration: 600 })), -1)
    return () => {
      rings.forEach((r) => cancelAnimation(r))
      cancelAnimation(beat)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduce])
  const beatStyle = useAnimatedStyle(() => ({ transform: [{ scale: beat.value }] }))
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }} pointerEvents="none">
      {[1, 0.7].map((f, i) => (
        <View key={i} style={{ position: 'absolute', width: size * f, height: size * f, borderRadius: 999, borderWidth: 1, borderColor: i === 0 ? C.surface2 : '#2F2326' }} />
      ))}
      <View style={{ position: 'absolute', width: size * 0.4, height: size * 0.4, borderRadius: 999, backgroundColor: C.surface }} />
      {!reduce ? rings.map((r, i) => <Wave key={i} v={r} size={size} />) : null}
      <Animated.View style={beatStyle}>{center}</Animated.View>
    </View>
  )
}

function Wave({ v, size }: { v: SharedValue<number>; size: number }) {
  const style = useAnimatedStyle(() => ({
    opacity: 0.8 * (1 - v.value),
    transform: [{ scale: 0.18 + (1.2 - 0.18) * v.value }],
  }))
  return (
    <Animated.View
      style={[{ position: 'absolute', width: size, height: size, borderRadius: 999, borderWidth: 3, borderColor: C.red, backgroundColor: 'rgba(229,54,59,0.06)' }, style]}
    />
  )
}

const CONFETTI = [C.red, C.gold, C.success, C.white, C.red, C.gold, C.success, C.white]

/** Settled: circle pops, check draws, ring bursts, confetti flies, success haptic. Reduce motion: fade only. */
export function SuccessBurst() {
  const reduce = useReduceMotion()
  const pop = useSharedValue(reduce ? 1 : 0)
  const draw = useSharedValue(reduce ? 1 : 0)
  const ring = useSharedValue(0)
  const fly = useSharedValue(0)
  useEffect(() => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {})
    if (reduce) return
    pop.value = withSequence(withTiming(1.18, { duration: 260, easing: Easing.out(Easing.quad) }), withTiming(1, { duration: 140 }))
    draw.value = withDelay(350, withTiming(1, { duration: 450, easing: Easing.out(Easing.quad) }))
    ring.value = withDelay(150, withTiming(1, { duration: 900, easing: Easing.out(Easing.quad) }))
    fly.value = withDelay(200, withTiming(1, { duration: 1600, easing: Easing.out(Easing.cubic) }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduce])
  const circle = useAnimatedStyle(() => ({ transform: [{ scale: pop.value }] }))
  const ringStyle = useAnimatedStyle(() => ({ opacity: 0.7 * (1 - ring.value), transform: [{ scale: 1 + 1.6 * ring.value }] }))
  const checkProps = useAnimatedProps(() => ({ strokeDashoffset: 24 * (1 - draw.value) }))
  return (
    <View style={{ width: 72, height: 72, alignItems: 'center', justifyContent: 'center' }}>
      {!reduce ? <Animated.View style={[{ position: 'absolute', width: 72, height: 72, borderRadius: 999, borderWidth: 3, borderColor: C.success }, ringStyle]} /> : null}
      {!reduce ? CONFETTI.map((c, i) => <Confetto key={i} i={i} color={c} v={fly} />) : null}
      <Animated.View style={[{ width: 72, height: 72, borderRadius: 999, backgroundColor: C.success, alignItems: 'center', justifyContent: 'center' }, circle]}>
        <Svg width={34} height={34} viewBox="0 0 24 24">
          <AnimatedPath d="M5 12l5 5L20 7" stroke={C.bg} strokeWidth={3} fill="none" strokeDasharray={24} animatedProps={checkProps} strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
      </Animated.View>
    </View>
  )
}

function Confetto({ i, color, v }: { i: number; color: string; v: SharedValue<number> }) {
  const angle = (i / 8) * Math.PI * 2 + 0.3
  const dist = 90 + (i % 3) * 22
  const style = useAnimatedStyle(() => ({
    opacity: v.value < 0.05 ? v.value * 20 : 1 - v.value,
    transform: [
      { translateX: Math.cos(angle) * dist * v.value },
      { translateY: Math.sin(angle) * dist * v.value + 40 * v.value * v.value },
      { rotate: `${(i % 2 ? 1 : -1) * 540 * v.value}deg` },
    ],
  }))
  return <Animated.View style={[{ position: 'absolute', width: 8, height: 12, borderRadius: 2, backgroundColor: color }, style]} />
}

/** Counts a dollar amount up from $0.00 with ease-out (~900 ms). */
export function CountUp({ to, style }: { to: number; style?: any }) {
  const reduce = useReduceMotion()
  const [v, setV] = useState(reduce ? to : 0)
  useEffect(() => {
    if (reduce) return setV(to)
    const t0 = Date.now()
    const id = setInterval(() => {
      const p = Math.min(1, (Date.now() - t0) / 900)
      setV(to * (1 - Math.pow(1 - p, 3)))
      if (p >= 1) clearInterval(id)
    }, 30)
    return () => clearInterval(id)
  }, [to, reduce])
  return <Text style={[{ fontVariant: ['tabular-nums'] }, style]}>${v.toFixed(2)}</Text>
}

/** Fades content up (translateY 12 → 0) after `delay` ms. */
export function FadeUp({ delay = 0, children }: { delay?: number; children: React.ReactNode }) {
  const p = useSharedValue(0)
  useEffect(() => {
    p.value = withDelay(delay, withTiming(1, { duration: 420, easing: Easing.out(Easing.quad) }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const style = useAnimatedStyle(() => ({ opacity: p.value, transform: [{ translateY: 12 * (1 - p.value) }] }))
  return <Animated.View style={[{ alignItems: 'center' }, style]}>{children}</Animated.View>
}

/** A discovered phone: pops in (0 → 1.12 → 1) with a haptic tick; `halo` adds a pulsing red ping. */
export function PeerBubble({ label, name, halo, size = 64, dim }: { label: string; name: string; halo?: boolean; size?: number; dim?: boolean }) {
  const reduce = useReduceMotion()
  const s = useSharedValue(reduce ? 1 : 0)
  const ping = useSharedValue(0)
  useEffect(() => {
    if (reduce) return
    Haptics.selectionAsync().catch(() => {})
    s.value = withSequence(withSpring(1.12, { damping: 9 }), withSpring(1, { damping: 12 }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    if (!halo || reduce) return
    ping.value = withRepeat(withTiming(1, { duration: 1400, easing: Easing.out(Easing.quad) }), -1)
    return () => cancelAnimation(ping)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [halo, reduce])
  const pop = useAnimatedStyle(() => ({ transform: [{ scale: s.value }] }))
  const haloStyle = useAnimatedStyle(() => ({ opacity: 0.6 * (1 - ping.value), transform: [{ scale: 1 + 0.6 * ping.value }] }))
  return (
    <Animated.View style={[{ alignItems: 'center', gap: 6 }, pop]}>
      <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
        {halo ? <Animated.View style={[{ position: 'absolute', width: size, height: size, borderRadius: 999, backgroundColor: C.red }, haloStyle]} /> : null}
        <View
          style={{
            width: size,
            height: size,
            borderRadius: 999,
            backgroundColor: dim ? C.surface2 : C.text,
            alignItems: 'center',
            justifyContent: 'center',
            borderWidth: halo ? 4 : 0,
            borderColor: C.red,
          }}
        >
          <Text style={{ fontFamily: F.xb, fontSize: size * 0.34, color: dim ? C.text : C.bg }}>{label}</Text>
        </View>
      </View>
      <Text style={{ fontFamily: dim ? F.sb : F.b, fontSize: 13, color: dim ? C.muted : C.text }} numberOfLines={1}>
        {name}
      </Text>
    </Animated.View>
  )
}

/**
 * Anonymous progress toward Solana. Privacy: no names, initials or "You", just one dot per phone that carried the
 * envelope, a ghost dot for the next phone, and the Solana end. Filled red up to the real current hop; the segment
 * after it pulses while waiting; everything turns green only on a real confirmed receipt.
 */
export function HopDots({ reached, settled, failed }: { reached: number; settled: boolean; failed?: boolean }) {
  const n = Math.max(1, Math.min(reached, 6))
  const items: ('hop' | 'next' | 'chain')[] = [...Array(n).fill('hop'), ...(settled ? [] : ['next' as const]), 'chain']
  const col = settled ? C.success : C.red
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', height: 34 }}>
      {items.map((k, i) => (
        <React.Fragment key={`${k}-${i}`}>
          {i > 0 ? <Seg state={settled ? 'done' : k === 'hop' ? 'done' : k === 'next' ? 'live' : 'todo'} color={col} /> : null}
          {k === 'chain' ? (
            <View style={{ width: 34, height: 34, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: settled ? C.success : failed ? C.link : C.surface2 }}>
              <Svg width={16} height={16} viewBox="0 0 24 24">
                <Path d="M5 7h12l2 2M19 17H7l-2-2M5 12h14" stroke={settled ? C.bg : C.muted} strokeWidth={2} fill="none" />
              </Svg>
            </View>
          ) : (
            <Dot ghost={k === 'next'} color={col} />
          )}
        </React.Fragment>
      ))}
    </View>
  )
}

function Dot({ ghost, color }: { ghost?: boolean; color: string }) {
  const reduce = useReduceMotion()
  const s = useSharedValue(1)
  useEffect(() => {
    if (!ghost && !reduce) s.value = withSequence(withTiming(1.3, { duration: 160 }), withSpring(1, { damping: 10 }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const style = useAnimatedStyle(() => ({ transform: [{ scale: s.value }] }))
  return (
    <Animated.View
      style={[
        { width: 16, height: 16, borderRadius: 999, backgroundColor: ghost ? 'transparent' : color, borderWidth: ghost ? 2 : 0, borderStyle: 'dashed', borderColor: '#5A4A4E' },
        style,
      ]}
    />
  )
}

function Seg({ state, color }: { state: 'done' | 'live' | 'todo'; color: string }) {
  const reduce = useReduceMotion()
  const p = useSharedValue(state === 'done' && reduce ? 1 : 0)
  useEffect(() => {
    cancelAnimation(p)
    if (state === 'done') p.value = reduce ? 1 : withTiming(1, { duration: 450, easing: Easing.out(Easing.quad) })
    else if (state === 'live' && !reduce) p.value = withRepeat(withSequence(withTiming(0, { duration: 1 }), withTiming(1, { duration: 1400, easing: Easing.inOut(Easing.quad) })), -1)
    else p.value = 0
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, reduce])
  const style = useAnimatedStyle(() => ({ width: `${p.value * 100}%`, opacity: state === 'live' ? 0.6 : 1 }))
  return (
    <View style={{ flex: 1, height: 2, backgroundColor: C.line, marginHorizontal: 4 }}>
      <Animated.View style={[{ height: 2, backgroundColor: color }, style]} />
    </View>
  )
}

export { Circle }
