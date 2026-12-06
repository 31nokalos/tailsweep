import Ionicons from '@expo/vector-icons/Ionicons'
import * as Linking from 'expo-linking'
import { type ComponentProps, type PropsWithChildren, type ReactNode, useEffect, useState } from 'react'
import { ActivityIndicator, Animated, Image, Pressable, Text, View, type ViewStyle } from 'react-native'

import type { Grade } from '@/lib/grading'
import { alpha, colors, GRADE_META } from './theme'

export type IconName = ComponentProps<typeof Ionicons>['name']

export function Card({
  children,
  className = '',
  style,
}: PropsWithChildren<{ className?: string; style?: ViewStyle }>) {
  return (
    <View className={`rounded-3xl border border-line bg-card p-4 ${className}`} style={style}>
      {children}
    </View>
  )
}

type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost'

const BUTTON_STYLES: Record<ButtonVariant, { bg: string; fg: string; border: string }> = {
  primary: { bg: colors.accent, fg: '#03130D', border: colors.accent },
  secondary: { bg: colors.surface2, fg: colors.text, border: colors.border },
  danger: { bg: '#DC2626', fg: '#FFFFFF', border: '#DC2626' },
  ghost: { bg: 'transparent', fg: colors.accentSoft, border: 'transparent' },
}

export function AppButton({
  children,
  disabled,
  icon,
  loading,
  onPress,
  size = 'md',
  testID,
  variant = 'primary',
}: {
  children: ReactNode
  disabled?: boolean
  icon?: IconName
  loading?: boolean
  onPress?: () => void
  size?: 'sm' | 'md' | 'lg'
  testID?: string
  variant?: ButtonVariant
}) {
  const s = BUTTON_STYLES[variant]
  const isDisabled = disabled || loading
  const pad = size === 'lg' ? 'h-14 px-6' : size === 'sm' ? 'h-9 px-3' : 'h-12 px-5'
  const fontSize = size === 'lg' ? 17 : size === 'sm' ? 13 : 15
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!isDisabled, busy: !!loading }}
      disabled={isDisabled}
      onPress={onPress}
      testID={testID}
      className={`flex-row items-center justify-center gap-2 rounded-2xl ${pad}`}
      style={({ pressed }) => ({
        backgroundColor: s.bg,
        borderColor: s.border,
        borderWidth: variant === 'ghost' ? 0 : 1,
        opacity: isDisabled ? 0.45 : pressed ? 0.8 : 1,
      })}
    >
      {loading ? (
        <ActivityIndicator color={s.fg} size="small" />
      ) : icon ? (
        <Ionicons color={s.fg} name={icon} size={fontSize + 3} />
      ) : null}
      <Text style={{ color: s.fg, fontSize, fontWeight: '700' }}>{children}</Text>
    </Pressable>
  )
}

export function GradeChip({ grade, compact }: { grade: Grade; compact?: boolean }) {
  const m = GRADE_META[grade]
  const label = compact && grade === 'dead' ? 'Dead' : m.label
  return (
    <View
      className="flex-row items-center gap-1 self-start rounded-full px-2 py-0.5"
      style={{ backgroundColor: alpha(m.color, 0.14) }}
    >
      <View className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: m.color }} />
      <Text style={{ color: m.color, fontSize: 11, fontWeight: '700' }}>{label}</Text>
    </View>
  )
}

export function Pill({ children, color = colors.muted, icon }: PropsWithChildren<{ color?: string; icon?: IconName }>) {
  return (
    <View
      className="flex-row items-center gap-1 self-start rounded-full px-2.5 py-1"
      style={{ backgroundColor: alpha(color, 0.14) }}
    >
      {icon ? <Ionicons color={color} name={icon} size={12} /> : null}
      <Text style={{ color, fontSize: 12, fontWeight: '600' }}>{children}</Text>
    </View>
  )
}

function hashColor(seed: string) {
  let h = 0
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0
  const palette = ['#0EA5E9', '#8B5CF6', '#EC4899', '#F59E0B', '#14B8A6', '#6366F1', '#EF4444', '#84CC16']
  return palette[h % palette.length]
}

const LOGO_HEADERS = { 'User-Agent': 'TailSweep/1.0 (Android; +https://www.coingecko.com)' }

export function TokenLogo({
  uri,
  symbol,
  seed,
  size = 40,
}: {
  uri?: string | null
  symbol?: string | null
  seed: string
  size?: number
}) {
  const [failed, setFailed] = useState(false)
  if (uri && !failed) {
    return (
      <Image
        accessibilityIgnoresInvertColors
        onError={() => setFailed(true)}
        // assets.geckoterminal.com rejects the default okhttp user agent with 403
        source={{ headers: LOGO_HEADERS, uri }}
        style={{ backgroundColor: colors.surface2, borderRadius: size / 2, height: size, width: size }}
      />
    )
  }
  const c = hashColor(seed)
  const letters =
    (symbol ?? '?')
      .replace(/[^A-Za-z0-9]/g, '')
      .slice(0, 2)
      .toUpperCase() || '?'
  return (
    <View
      className="items-center justify-center"
      style={{
        backgroundColor: alpha(c, 0.2),
        borderColor: alpha(c, 0.5),
        borderRadius: size / 2,
        borderWidth: 1,
        height: size,
        width: size,
      }}
    >
      <Text style={{ color: c, fontSize: size * 0.34, fontWeight: '800' }}>{letters}</Text>
    </View>
  )
}

export function Skeleton({
  height = 14,
  width = '100%',
  radius = 8,
  style,
}: {
  height?: number
  width?: number | `${number}%`
  radius?: number
  style?: ViewStyle
}) {
  const [opacity] = useState(() => new Animated.Value(0.35))
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { duration: 700, toValue: 0.8, useNativeDriver: true }),
        Animated.timing(opacity, { duration: 700, toValue: 0.35, useNativeDriver: true }),
      ]),
    )
    loop.start()
    return () => loop.stop()
  }, [opacity])
  return (
    <Animated.View
      style={[{ backgroundColor: colors.surface2, borderRadius: radius, height, opacity, width }, style]}
    />
  )
}

export function SkeletonRow() {
  return (
    <View className="flex-row items-center gap-3 px-4 py-3">
      <Skeleton height={40} radius={20} width={40} />
      <View className="flex-1 gap-2">
        <Skeleton width="45%" />
        <Skeleton height={11} width="30%" />
      </View>
      <View className="items-end gap-2">
        <Skeleton width={64} />
        <Skeleton height={11} width={40} />
      </View>
    </View>
  )
}

export function Banner({
  tone = 'info',
  title,
  message,
  actionLabel,
  onAction,
}: {
  tone?: 'info' | 'warning' | 'danger' | 'success'
  title: string
  message?: string
  actionLabel?: string
  onAction?: () => void
}) {
  const color =
    tone === 'danger'
      ? colors.danger
      : tone === 'warning'
        ? colors.warning
        : tone === 'success'
          ? colors.accentSoft
          : '#7DD3FC'
  const icon: IconName =
    tone === 'danger'
      ? 'alert-circle'
      : tone === 'warning'
        ? 'warning'
        : tone === 'success'
          ? 'checkmark-circle'
          : 'information-circle'
  return (
    <View
      className="flex-row gap-3 rounded-2xl p-3.5"
      style={{ backgroundColor: alpha(color, 0.1), borderColor: alpha(color, 0.35), borderWidth: 1 }}
    >
      <Ionicons color={color} name={icon} size={20} />
      <View className="flex-1 gap-1">
        <Text style={{ color, fontSize: 14, fontWeight: '700' }}>{title}</Text>
        {message ? (
          <Text className="text-dim" style={{ fontSize: 13, lineHeight: 18 }}>
            {message}
          </Text>
        ) : null}
        {actionLabel && onAction ? (
          <Pressable accessibilityRole="button" className="mt-1 self-start" hitSlop={8} onPress={onAction}>
            <Text style={{ color, fontSize: 13, fontWeight: '700' }}>{actionLabel} →</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  )
}

export const COINGECKO_URL = 'https://www.coingecko.com/?utm_source=tailsweep&utm_medium=referral'

/**
 * CoinGecko attribution, per the CoinGecko attribution guide (brand.coingecko.com/resources/attribution-guide):
 * the CoinGecko combination-mark logo (dark-background version) with the text "Data powered by" next to it,
 * hyperlinked to coingecko.com (with the optional referral UTM). Shown close to every data set.
 */
export const COINGECKO_LOGO_ASPECT = 719 / 143
export function CoinGeckoAttribution({ compact }: { compact?: boolean }) {
  const logoHeight = compact ? 16 : 20
  return (
    <Pressable
      accessibilityHint="Opens coingecko.com"
      accessibilityLabel="Data powered by CoinGecko"
      accessibilityRole="link"
      className={`flex-row items-center justify-center gap-2 ${compact ? 'py-1' : 'py-4'}`}
      hitSlop={8}
      onPress={() => void Linking.openURL(COINGECKO_URL)}
      testID="coingecko-attribution"
    >
      <Text className="text-dim" style={{ fontSize: compact ? 11 : 12 }}>
        Data powered by
      </Text>
      <Image
        accessibilityIgnoresInvertColors
        resizeMode="contain"
        source={require('../../assets/images/coingecko-logo-dark.png')}
        style={{ height: logoHeight, width: logoHeight * COINGECKO_LOGO_ASPECT }}
      />
    </Pressable>
  )
}

export function SectionTitle({ children, right }: PropsWithChildren<{ right?: ReactNode }>) {
  return (
    <View className="flex-row items-center justify-between">
      <Text
        className="text-dim"
        style={{ fontSize: 12, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase' }}
      >
        {children}
      </Text>
      {right}
    </View>
  )
}

export function Stat({
  label,
  value,
  sub,
  valueColor,
}: {
  label: string
  value: string
  sub?: string
  valueColor?: string
}) {
  return (
    <View className="flex-1 gap-1">
      <Text className="text-dim" style={{ fontSize: 12 }}>
        {label}
      </Text>
      <Text
        style={{ color: valueColor ?? colors.text, fontSize: 17, fontWeight: '700' }}
        numberOfLines={1}
        adjustsFontSizeToFit
      >
        {value}
      </Text>
      {sub ? (
        <Text className="text-faint" style={{ fontSize: 11 }}>
          {sub}
        </Text>
      ) : null}
    </View>
  )
}

export function ChangeText({ pct, size = 12 }: { pct: number | null; size?: number }) {
  if (pct === null || !Number.isFinite(pct))
    return (
      <Text className="text-faint" style={{ fontSize: size }}>
        —
      </Text>
    )
  const up = pct >= 0
  return (
    <Text style={{ color: up ? colors.up : colors.down, fontSize: size, fontWeight: '600' }}>
      {up ? '▲' : '▼'} {Math.abs(pct) >= 100 ? Math.abs(pct).toFixed(0) : Math.abs(pct).toFixed(1)}%
    </Text>
  )
}
