// Phosphor Icons (MIT), imported one by one so the bundle only carries the icons we use.
// Weights: regular by default, bold at 16 px or smaller, fill for the active tab, crown and fire.
import React from 'react'
import Svg from 'react-native-svg'
import { PH, type PhWeight } from './phosphor'

const ICONS = {
  // names used by the app (some kept from the old Material set so call sites read the same)
  'arrow-back': 'ArrowLeft',
  back: 'ArrowLeft',
  'account-balance-wallet': 'Wallet',
  wallet: 'Wallet',
  bolt: 'Lightning',
  'card-giftcard': 'Gift',
  redeem: 'Gift',
  draw: 'PencilSimple',
  'get-app': 'DownloadSimple',
  download: 'DownloadSimple',
  history: 'ClockCounterClockwise',
  hub: 'Broadcast',
  'settings-input-antenna': 'Broadcast',
  'info-outline': 'Info',
  'qr-code-2': 'QrCode',
  qr: 'QrCode',
  savings: 'PiggyBank',
  science: 'Flask',
  settings: 'GearSix',
  share: 'ShareNetwork',
  backpack: 'Gift',
  backspace: 'Backspace',
  bluetooth: 'Bluetooth',
  'check-circle': 'CheckCircle',
  check: 'Check',
  close: 'X',
  cancel: 'XCircle',
  'keyboard-double-arrow-right': 'CaretDoubleRight',
  'move-to-inbox': 'Tray',
  'north-east': 'ArrowSquareOut',
  explorer: 'ArrowSquareOut',
  'qr-code-scanner': 'Scan',
  smartphone: 'DeviceMobile',
  'swap-vert': 'ArrowsDownUp',
  'call-made': 'ArrowUpRight',
  'call-received': 'ArrowDownLeft',
  'swap-horiz': 'ArrowsLeftRight',
  'radio-button-checked': 'RadioButton',
  'radio-button-unchecked': 'Circle',
  home: 'House',
  search: 'MagnifyingGlass',
  copy: 'Copy',
  link: 'LinkSimple',
  chevron: 'CaretRight',
  globe: 'Globe',
  shield: 'ShieldCheck',
  chart: 'ChartLineUp',
  'hand-coins': 'HandCoins',
  crown: 'Crown',
  fire: 'Fire',
  lock: 'Lock',
  offline: 'WifiSlash',
  users: 'Users',
  plus: 'Plus',
  minus: 'Minus',
} as const

export type IconName = keyof typeof ICONS

export function Icon({ name, size = 20, color = '#F7F2F0', weight, style }: { name: IconName; size?: number; color?: string; weight?: PhWeight; style?: any }) {
  const w: PhWeight = weight ?? (size <= 16 ? 'bold' : 'regular')
  const art = PH[ICONS[name] ?? 'Info']?.[w]
  return (
    <Svg width={size} height={size} viewBox="0 0 256 256" fill={color} style={style}>
      {art}
    </Svg>
  )
}
