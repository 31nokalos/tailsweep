import Ionicons from '@expo/vector-icons/Ionicons'
import { address, getBase58Decoder, getPublicKeyFromAddress, type SignatureBytes, verifySignature } from '@solana/kit'
import { useMutation } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { Share, Text, View } from 'react-native'

import type { Subject } from '@/features/portfolio/subject'
import type { Portfolio } from '@/features/portfolio/use-portfolio'
import { isWalletCancellation, walletErrorMessage } from '@/features/wallet/wallet-errors'
import { GRADE_ORDER, type Grade } from '@/lib/grading'
import { buildHealthReport, extractSignature } from '@/lib/report'
import { AppButton, Banner, Card, Pill, SectionTitle } from '@/ui/primitives'
import { colors } from '@/ui/theme'

async function verify(owner: string, message: Uint8Array, signature: Uint8Array) {
  try {
    const key = await getPublicKeyFromAddress(address(owner))
    return await verifySignature(key, signature as SignatureBytes, message)
  } catch {
    return null // Ed25519 verification unavailable on this device – the signature is still shown
  }
}

/**
 * Sign a wallet health report with Mobile Wallet Adapter `signMessages`.
 * Costs nothing (no transaction, works with 0 SOL) and proves the analysed wallet is yours.
 */
export function SignReportCard({ subject, portfolio }: { subject: Subject; portfolio: Portfolio }) {
  const { signMessages } = useMobileWallet()
  const sign = useMutation({
    mutationFn: async () => {
      const counts = Object.fromEntries(GRADE_ORDER.map((g) => [g, portfolio.summary.buckets[g].count])) as Record<
        Grade,
        number
      >
      const text = buildHealthReport({
        counts,
        network: subject.clusterLabel,
        owner: subject.owner,
        reclaimAccounts: portfolio.reclaim.count,
        reclaimLamports: portfolio.reclaim.lamports,
        score: portfolio.summary.score,
        timestamp: new Date(),
        totalValueUsd: portfolio.summary.totalValueUsd,
      })
      const message = new TextEncoder().encode(text)
      const signed = await signMessages(message)
      const signature = extractSignature(message, signed)
      const verified = await verify(subject.owner, message, signature)
      return { signature: getBase58Decoder().decode(signature), text, verified }
    },
  })

  const ready = !portfolio.accountsQ.isLoading && !portfolio.isMarketLoading

  return (
    <Card className="gap-3">
      <SectionTitle>Signed health report</SectionTitle>
      {sign.data ? (
        <View className="gap-3">
          <View className="rounded-2xl bg-card2 p-3">
            <Text className="text-fg" selectable style={{ fontFamily: 'monospace', fontSize: 11, lineHeight: 16 }}>
              {sign.data.text}
            </Text>
          </View>
          <View className="flex-row flex-wrap items-center gap-2">
            {sign.data.verified ? (
              <Pill color={colors.accentSoft} icon="shield-checkmark">
                Signature verified
              </Pill>
            ) : null}
            <Pill color={colors.muted} icon="finger-print">
              Ed25519 · no transaction
            </Pill>
          </View>
          <Text
            className="text-dim"
            selectable
            style={{ fontFamily: 'monospace', fontSize: 11 }}
            testID="report-signature"
          >
            Signature: {sign.data.signature}
          </Text>
          <View className="flex-row gap-2">
            <View className="flex-1">
              <AppButton
                icon="share-outline"
                onPress={() =>
                  void Share.share({
                    message: `${sign.data.text}\nSignature (base58, ed25519): ${sign.data.signature}`,
                  })
                }
                size="sm"
              >
                Share / copy
              </AppButton>
            </View>
            <View className="flex-1">
              <AppButton icon="refresh" onPress={() => sign.mutate()} size="sm" variant="secondary">
                Sign again
              </AppButton>
            </View>
          </View>
        </View>
      ) : (
        <View className="gap-3">
          <View className="flex-row items-start gap-3">
            <Ionicons color={colors.accentSoft} name="document-text-outline" size={22} />
            <Text className="flex-1 text-dim" style={{ fontSize: 13, lineHeight: 18 }}>
              Sign a snapshot of this analysis – score, grades, reclaimable rent – with your wallet. It proves you own
              the wallet, costs nothing and needs no SOL.
            </Text>
          </View>
          {sign.isError ? (
            <Banner
              title={
                isWalletCancellation(sign.error)
                  ? 'Signing cancelled – nothing was shared.'
                  : walletErrorMessage(sign.error)
              }
              tone="warning"
            />
          ) : null}
          <AppButton
            disabled={!ready}
            icon="create-outline"
            loading={sign.isPending}
            onPress={() => sign.mutate()}
            testID="sign-report"
            variant="secondary"
          >
            {ready ? 'Sign health report' : 'Waiting for analysis…'}
          </AppButton>
        </View>
      )}
    </Card>
  )
}
