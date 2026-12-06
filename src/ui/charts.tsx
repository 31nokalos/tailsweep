import { useState } from 'react'
import { Text, View } from 'react-native'
import Svg, { Circle, Defs, LinearGradient, Line, Path, Rect, Stop } from 'react-native-svg'

import { formatUsd } from '@/lib/format'
import { GRADE_ORDER, type Grade } from '@/lib/grading'
import type { OhlcvPoint } from '@/lib/types'
import { colors, GRADE_META } from './theme'

/** Circular 0–100 gauge. */
export function ScoreRing({ score, size = 96, label }: { score: number | null; size?: number; label: string }) {
  const stroke = 9
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  const color =
    score === null
      ? colors.muted
      : score >= 85
        ? colors.accentSoft
        : score >= 65
          ? '#A3E635'
          : score >= 40
            ? colors.warning
            : colors.danger
  return (
    <View style={{ alignItems: 'center', height: size, justifyContent: 'center', width: size }}>
      <Svg height={size} style={{ position: 'absolute' }} width={size}>
        <Circle cx={size / 2} cy={size / 2} fill="none" r={r} stroke={colors.surface2} strokeWidth={stroke} />
        {score !== null && score > 0 ? (
          <Circle
            cx={size / 2}
            cy={size / 2}
            fill="none"
            r={r}
            stroke={color}
            strokeDasharray={`${(c * Math.max(0, Math.min(100, score))) / 100} ${c}`}
            strokeLinecap="round"
            strokeWidth={stroke}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        ) : null}
      </Svg>
      <Text style={{ color: colors.text, fontSize: size * 0.3, fontWeight: '800' }}>{score ?? '—'}</Text>
      <Text style={{ color, fontSize: 10, fontWeight: '700', marginTop: -2 }}>{label.toUpperCase()}</Text>
    </View>
  )
}

/** Stacked horizontal bar of account counts per grade. */
export function GradeBar({ counts }: { counts: Record<Grade, { count: number }> }) {
  const [width, setWidth] = useState(0)
  const total = GRADE_ORDER.reduce((s, g) => s + counts[g].count, 0)
  let x = 0
  return (
    <View className="gap-2.5">
      <View
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        style={{ borderRadius: 6, height: 10, overflow: 'hidden' }}
      >
        {width > 0 ? (
          <Svg height={10} width={width}>
            <Rect fill={colors.surface2} height={10} width={width} />
            {total > 0
              ? GRADE_ORDER.map((g) => {
                  const w = (counts[g].count / total) * width
                  const el =
                    w > 0 ? (
                      <Rect fill={GRADE_META[g].color} height={10} key={g} width={Math.max(w - 1.5, 1)} x={x} />
                    ) : null
                  x += w
                  return el
                })
              : null}
          </Svg>
        ) : null}
      </View>
      <View className="flex-row flex-wrap gap-x-3 gap-y-1">
        {GRADE_ORDER.filter((g) => counts[g].count > 0).map((g) => (
          <View className="flex-row items-center gap-1.5" key={g}>
            <View style={{ backgroundColor: GRADE_META[g].color, borderRadius: 3, height: 8, width: 8 }} />
            <Text className="text-dim" style={{ fontSize: 12 }}>
              {GRADE_META[g].label.split(' ')[0]}{' '}
              <Text style={{ color: colors.text, fontWeight: '700' }}>{counts[g].count}</Text>
            </Text>
          </View>
        ))}
      </View>
    </View>
  )
}

/** Line + area chart of close prices with high/low guides. */
export function PriceChart({
  points,
  height = 180,
  up: upProp,
}: {
  points: readonly OhlcvPoint[]
  height?: number
  up?: boolean
}) {
  const [width, setWidth] = useState(0)
  const pad = { bottom: 8, top: 12 }
  const closes = points.map((p) => p.c)
  const min = Math.min(...closes)
  const max = Math.max(...closes)
  const up = upProp ?? (closes.length > 1 && closes[closes.length - 1] >= closes[0])
  const stroke = up ? colors.up : colors.down
  const span = max - min || max * 0.01 || 1
  const inner = Math.max(1, width - 12) // keep the end-point dot inside the canvas
  const xs = (i: number) => (closes.length <= 1 ? inner / 2 : (i / (closes.length - 1)) * inner)
  const ys = (v: number) => pad.top + (1 - (v - min) / span) * (height - pad.top - pad.bottom)
  let line = ''
  closes.forEach((v, i) => {
    line += `${i === 0 ? 'M' : 'L'}${xs(i).toFixed(1)},${ys(v).toFixed(1)} `
  })
  const area = `${line} L${width},${height} L0,${height} Z`
  const lastX = xs(closes.length - 1)
  const lastY = ys(closes[closes.length - 1] ?? 0)
  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ height }}>
      {width > 0 && closes.length > 0 ? (
        <Svg height={height} width={width}>
          <Defs>
            <LinearGradient id="fill" x1="0" x2="0" y1="0" y2="1">
              <Stop offset="0" stopColor={stroke} stopOpacity={0.28} />
              <Stop offset="1" stopColor={stroke} stopOpacity={0} />
            </LinearGradient>
          </Defs>
          <Line stroke={colors.border} strokeDasharray="4 4" x1={0} x2={width} y1={ys(max)} y2={ys(max)} />
          <Line stroke={colors.border} strokeDasharray="4 4" x1={0} x2={width} y1={ys(min)} y2={ys(min)} />
          <Path d={area} fill="url(#fill)" />
          <Path d={line} fill="none" stroke={stroke} strokeLinejoin="round" strokeWidth={2.2} />
          <Circle cx={lastX} cy={lastY} fill={stroke} r={4} />
          <Circle cx={lastX} cy={lastY} fill={stroke} opacity={0.25} r={9} />
        </Svg>
      ) : null}
      {width > 0 && closes.length > 0 ? (
        <>
          <Text
            style={{ color: colors.faint, fontSize: 10, left: 0, position: 'absolute', top: Math.max(0, ys(max) - 14) }}
          >
            {formatUsd(max)}
          </Text>
          <Text
            style={{
              color: colors.faint,
              fontSize: 10,
              left: 0,
              position: 'absolute',
              top: Math.min(height - 12, ys(min) + 2),
            }}
          >
            {formatUsd(min)}
          </Text>
        </>
      ) : null}
    </View>
  )
}

/** Horizontal gauge for price impact with traffic-light zones (0–1% / 1–5% / 5–50% / 50%+). */
export function ImpactGauge({ impact }: { impact: number | null }) {
  const [width, setWidth] = useState(0)
  // log-ish scale so 1% and 5% are visible: position = log10(1 + 99·impact)/2
  const pos = (v: number) => Math.min(1, Math.log10(1 + 99 * Math.min(1, Math.max(0, v))) / 2)
  const zones: [number, number, string][] = [
    [0, 0.01, colors.up],
    [0.01, 0.05, colors.warning],
    [0.05, 0.5, '#FB923C'],
    [0.5, 1, colors.danger],
  ]
  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ height: 22 }}>
      {width > 0 ? (
        <Svg height={22} width={width}>
          {zones.map(([a, b, c]) => (
            <Rect
              fill={c}
              height={6}
              key={a}
              opacity={0.35}
              rx={2}
              width={(pos(b) - pos(a)) * width - 2}
              x={pos(a) * width}
              y={8}
            />
          ))}
          {impact !== null ? (
            <>
              <Rect
                fill={colors.text}
                height={18}
                rx={2}
                width={4}
                x={Math.min(width - 4, pos(impact) * width - 2)}
                y={2}
              />
            </>
          ) : null}
        </Svg>
      ) : null}
    </View>
  )
}
