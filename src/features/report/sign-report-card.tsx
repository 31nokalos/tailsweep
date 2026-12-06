import Ionicons from '@expo/vector-icons/Ionicons'
import { address, getBase58Decoder, getPublicKeyFromAddress, type SignatureBytes, verifySignature } from '@solana/kit'
import { useMutation } from '@tanstack/react-query'
import { MobileWalletProviderContext, transact, useAuthorization } from '@wallet-ui/react-native-kit'
import { useContext } from 'react'
import { Share, Text, View } from 'react-native'

import type { Subject } from '@/features/portfolio/subject'
import type { Portfolio } from '@/features/portfolio/use-portfolio'
import { isWalletCancellation, walletErrorMessage } from '@/features/wallet/wallet-errors'
import { GRADE_ORDER, type Grade } from '@/lib/grading'
import { shortAddress } from '@/lib/format'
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

/** The wallet authorised a different account than the one analysed (e.g. Fake Wallet after a network switch). */
export class AccountChangedError extends Error {
  constructor(
    readonly expected: string,
    readonly actual: string,
    network: string,
  ) {
    super(
      `Your wallet answered with a different account for ${network} (${shortAddress(actual)} instead of ${shortAddress(expected)}), so nothing was signed. TailSweep now shows that account – tap “Sign health report” again once its analysis has loaded.`,
    )
    this.name = 'AccountChangedError'
  }
}

/**
 * Sign a wallet health report with Mobile Wallet Adapter `signMessages`.
 * Costs nothing (no transaction, works with 0 SOL) and proves the analysed wallet is yours.
 */
export function SignReportCard({ subject, portfolio }: { subject: Subject; portfolio: Portfolio }) {
  const { authorizeSession } = useAuthorization(useContext(MobileWalletProviderContext))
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
      // One MWA session: authorise, then sign only if the wallet still answers with the analysed account.
      // (After a network switch some wallets – Fake Wallet – hand out a new account; the report would
      // then name the wrong wallet, so we stop and explain instead of signing.)
      const outcome = await transact(async (wallet) => {
        const account = await authorizeSession(wallet)
        const signer = String(account.address)
        if (signer !== subject.owner) return { changedTo: signer, signed: null }
        const [signed] = await wallet.signMessages({ addresses: [account.addressBase64], payloads: [message] })
        return { changedTo: null, signed }
      })
      if (outcome.changedTo || !outcome.signed) {
        throw new AccountChangedError(subject.owner, outcome.changedTo ?? '?', subject.clusterLabel)
      }
      const signature = extractSignature(message, outcome.signed)
      const verified = await verify(subject.owner, message, signature)
      return { owner: subject.owner, signature: getBase58Decoder().decode(signature), text, verified }
    },
  })

  const ready = !portfolio.accountsQ.isLoading && !portfolio.isMarketLoading
  // A report signed for another account (before a wallet/account switch) is never shown for this one.
  const report = sign.data && sign.data.owner === subject.owner ? sign.data : null

  return (
    <Card className="gap-3">
      <SectionTitle>Signed health report</SectionTitle>
      {report ? (
        <View className="gap-3">
          <View className="rounded-2xl bg-card2 p-3">
            <Text className="text-fg" selectable style={{ fontFamily: 'monospace', fontSize: 11, lineHeight: 16 }}>
              {report.text}
            </Text>
          </View>
          <View className="flex-row flex-wrap items-center gap-2">
            {report.verified ? (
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
            Signature: {report.signature}
          </Text>
          <View className="flex-row gap-2">
            <View className="flex-1">
              <AppButton
                icon="share-outline"
                onPress={() =>
                  void Share.share({
                    message: `${report.text}\nSignature (base58, ed25519): ${report.signature}`,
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
            sign.error instanceof AccountChangedError ? (
              <Banner message={sign.error.message} title="Wallet switched accounts" tone="warning" />
            ) : (
              <Banner
                title={
                  isWalletCancellation(sign.error)
                    ? 'Signing cancelled – nothing was shared.'
                    : walletErrorMessage(sign.error)
                }
                tone="warning"
              />
            )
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
