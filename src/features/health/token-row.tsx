import { memo } from 'react'
import { Pressable, Text, View } from 'react-native'

import type { PortfolioRow } from '@/features/portfolio/use-portfolio'
import { formatAmount, formatValue, shortAddress } from '@/lib/format'
import { displayTokenName } from '@/lib/token-names'
import { ChangeText, GradeChip, TokenLogo } from '@/ui/primitives'
import { colors } from '@/ui/theme'

export function tokenLabel(row: Pick<PortfolioRow, 'market' | 'mint'>) {
  return displayTokenName({
    coingeckoCoinId: row.market?.coingeckoCoinId,
    fallbackSymbol: shortAddress(row.mint, 4),
    name: row.market?.name,
    symbol: row.market?.symbol,
  })
}

export const TokenRow = memo(function TokenRow({
  row,
  onPress,
}: {
  row: PortfolioRow
  onPress: (row: PortfolioRow) => void
}) {
  const { symbol, name, verified } = tokenLabel(row)
  return (
    <Pressable
      accessibilityLabel={`${symbol}, ${row.grade}`}
      accessibilityRole="button"
      className="flex-row items-center gap-3 px-4 py-3"
      onPress={() => onPress(row)}
      style={({ pressed }) => ({ backgroundColor: pressed ? colors.surface2 : 'transparent' })}
    >
      <TokenLogo seed={row.mint} symbol={row.market?.symbol} uri={row.market?.imageUrl} />
      <View className="flex-1 gap-0.5">
        <View className="flex-row items-center gap-2">
          <Text className="shrink text-fg" numberOfLines={1} style={{ fontSize: 15, fontWeight: '700' }}>
            {symbol}
          </Text>
          {row.program === 'token-2022' ? (
            <Text className="text-faint" style={{ fontSize: 10, fontWeight: '700' }}>
              2022
            </Text>
          ) : null}
          {!verified && row.market && row.grade !== 'healthy' ? (
            <Text className="text-faint" style={{ fontSize: 10, fontStyle: 'italic' }}>
              unverified
            </Text>
          ) : null}
        </View>
        <Text className="text-dim" numberOfLines={1} style={{ fontSize: 12 }}>
          {row.amountRaw === 0n ? name : `${formatAmount(row.uiAmount)} · ${name}`}
        </Text>
      </View>
      <View className="items-end gap-1">
        <Text className="text-fg" style={{ fontSize: 15, fontWeight: '600' }}>
          {row.amountRaw === 0n ? '$0' : row.valueUsd === null ? '—' : formatValue(row.valueUsd)}
        </Text>
        {row.amountRaw === 0n || row.grade === 'dead' ? (
          <GradeChip compact grade={row.grade} />
        ) : (
          <View className="flex-row items-center gap-2">
            <ChangeText pct={row.change24hPct} />
            <GradeChip compact grade={row.grade} />
          </View>
        )}
      </View>
    </Pressable>
  )
})
