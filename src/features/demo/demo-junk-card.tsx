import { useQuery } from '@tanstack/react-query'
import { address } from '@solana/kit'
import * as Linking from 'expo-linking'
import { Text, View } from 'react-native'

import { getRpc } from '@/data/rpc'
import type { Subject } from '@/features/portfolio/subject'
import { FAUCET_URL } from '@/features/report/low-sol-banner'
import { useSponsor } from '@/features/sponsor/use-sponsor'
import { isWalletCancellation, walletErrorMessage } from '@/features/wallet/wallet-errors'
import { DEMO_EMPTY_COUNT, DEMO_JUNK_COUNT, demoJunkCost } from '@/lib/demo-junk'
import { explorerUrl } from '@/lib/explorer'
import { formatSol } from '@/lib/format'
import { AppButton, Banner, Card, SectionTitle } from '@/ui/primitives'
import { useCreateDemoJunk } from './use-create-demo-junk'

/** "Try it" helper on test networks: fills the wallet with junk so the sweep can be demoed. */
export function DemoJunkCard({ subject }: { subject: Subject }) {
  const sponsor = useSponsor(subject)
  const cost = demoJunkCost()
  const balance = useQuery({
    queryFn: async () =>
      (await getRpc(subject.rpcUrl).getBalance(address(subject.owner), { commitment: 'confirmed' }).send()).value,
    queryKey: ['sol-balance', subject.rpcUrl, subject.owner],
    staleTime: 20_000,
  })
  const create = useCreateDemoJunk(
    subject,
    sponsor.usable && sponsor.status ? { apiBase: sponsor.apiBase, status: sponsor.status } : null,
  )
  if (subject.clusterKind === 'mainnet') return null
  const notEnough = balance.data !== undefined && balance.data < cost.lamports
  const blocked = !sponsor.usable && notEnough
  return (
    <Card className="gap-3">
      <SectionTitle>Try a sweep · {subject.clusterLabel}</SectionTitle>
      {sponsor.usable ? (
        <Text className="text-dim" style={{ fontSize: 13, lineHeight: 18 }}>
          Free and needs no SOL: the TailSweep {subject.clusterLabel} fee sponsor creates {DEMO_JUNK_COUNT} worthless
          test tokens and {DEMO_EMPTY_COUNT} empty token accounts in this wallet and pays their rent (≈{' '}
          {formatSol(cost.reclaimable)}). Sweeping them returns that rent to you – the sponsor pays the network fee.
        </Text>
      ) : (
        <>
          <Text className="text-dim" style={{ fontSize: 13, lineHeight: 18 }}>
            Creates {DEMO_JUNK_COUNT} worthless test tokens and {DEMO_EMPTY_COUNT} empty token accounts in this wallet
            with one wallet approval, so you can try a sweep.
          </Text>
          <Text className="text-dim" style={{ fontSize: 13, lineHeight: 18 }}>
            Needs ≈ {formatSol(cost.lamports)} of {subject.clusterLabel} SOL (free test SOL); sweeping returns{' '}
            {formatSol(cost.reclaimable)} of it.
          </Text>
        </>
      )}
      {sponsor.isLoading ? (
        <Text className="text-faint" style={{ fontSize: 12 }}>
          Checking the devnet fee sponsor…
        </Text>
      ) : null}
      {blocked ? (
        <Banner
          actionLabel={subject.clusterKind === 'devnet' ? 'Open faucet.solana.com' : undefined}
          message={`This wallet has ${formatSol(balance.data ?? 0n)}. ${
            sponsor.empty
              ? 'The TailSweep devnet fee sponsor is out of test SOL right now, so a little devnet SOL is needed: request it for the address above at faucet.solana.com, then pull to refresh.'
              : subject.clusterKind === 'devnet'
                ? `${sponsor.error ? 'The devnet fee sponsor could not be reached. ' : ''}Request free devnet SOL for the address above at faucet.solana.com, then pull to refresh.`
                : 'Airdrop SOL on your local validator first.'
          }`}
          onAction={subject.clusterKind === 'devnet' ? () => void Linking.openURL(FAUCET_URL) : undefined}
          title={sponsor.empty ? 'Sponsor out of funds' : 'A little test SOL is needed first'}
          tone={sponsor.empty ? 'warning' : 'info'}
        />
      ) : null}
      {create.isSuccess ? (
        <Banner
          actionLabel={create.data.signature ? 'View transaction' : undefined}
          message={
            create.data.failed
              ? `${create.data.failed} transaction(s) failed.`
              : `They show up as Dead / unknown and Empty below${create.data.sponsored ? ' – rent paid by the devnet sponsor' : ''}. Pull to refresh if needed.`
          }
          onAction={
            create.data.signature
              ? () =>
                  void Linking.openURL(explorerUrl(subject.clusterKind, `tx/${create.data.signature}`, subject.rpcUrl))
              : undefined
          }
          title="Demo tokens created"
          tone="success"
        />
      ) : null}
      {create.isError ? (
        <Banner
          title={
            isWalletCancellation(create.error)
              ? 'Cancelled in the wallet – nothing was sent.'
              : walletErrorMessage(create.error)
          }
          tone="warning"
        />
      ) : null}
      <View>
        <AppButton
          disabled={blocked || sponsor.isLoading}
          icon="construct-outline"
          loading={create.isPending}
          onPress={() => create.mutate()}
          testID="create-demo-junk"
          variant="secondary"
        >
          {create.isPending
            ? 'Creating…'
            : sponsor.usable
              ? 'Create demo junk (free, sponsored)'
              : 'Create demo junk tokens'}
        </AppButton>
      </View>
    </Card>
  )
}
