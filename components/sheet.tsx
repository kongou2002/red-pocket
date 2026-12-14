// One Red Pocket sheet for every confirmation and notice (replaces the native Alert dialogs). Same call shape as
// Alert.alert: rpAlert(title, message, buttons). The first non-cancel button is the one red action.
import React, { useSyncExternalStore } from 'react'
import { Modal, Pressable, Text, View } from 'react-native'
import { Btn, C, F } from './rp'

export type SheetButton = { text: string; style?: 'cancel' | 'destructive' | 'default'; onPress?: () => void | Promise<void> }
type SheetSpec = { id: number; title: string; message?: string; buttons: SheetButton[] }

let queue: SheetSpec[] = []
let nextId = 1
const subs = new Set<() => void>()
const emit = () => subs.forEach((f) => f())

export function rpAlert(title: string, message?: string, buttons?: SheetButton[]) {
  queue = [...queue, { id: nextId++, title, message, buttons: buttons?.length ? buttons : [{ text: 'OK' }] }]
  emit()
}

function useSheet(): SheetSpec | null {
  return useSyncExternalStore(
    (cb) => {
      subs.add(cb)
      return () => subs.delete(cb)
    },
    () => queue[0] ?? null,
  )
}

export function SheetHost() {
  const sheet = useSheet()
  if (!sheet) return null
  const close = (b?: SheetButton) => {
    queue = queue.filter((q) => q.id !== sheet.id)
    emit()
    b?.onPress?.()
  }
  const cancel = sheet.buttons.find((b) => b.style === 'cancel')
  const actions = sheet.buttons.filter((b) => b.style !== 'cancel')
  return (
    <Modal key={sheet.id} transparent animationType="slide" visible statusBarTranslucent onRequestClose={() => close(cancel)}>
      <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.6)' }}>
        <Pressable style={{ flex: 1 }} onPress={() => close(cancel)} accessibilityLabel="Close" />
        <View style={{ backgroundColor: C.surface, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 22, paddingBottom: 30, gap: 12 }}>
          <Text style={{ fontFamily: F.xb, fontSize: 24, letterSpacing: -0.5, color: C.text }}>{sheet.title}</Text>
          {sheet.message ? <Text style={{ fontFamily: F.r, fontSize: 15, lineHeight: 21, color: C.muted }}>{sheet.message}</Text> : null}
          <View style={{ gap: 10, marginTop: 6 }}>
            {actions.map((b, i) => (
              <Btn key={b.text} title={b.text} kind={i === 0 ? 'primary' : 'secondary'} onCard onPress={() => close(b)} />
            ))}
            {cancel ? <Btn title={cancel.text} kind="secondary" onCard onPress={() => close(cancel)} /> : null}
          </View>
        </View>
      </View>
    </Modal>
  )
}
