import { useQuery } from '@tanstack/react-query'
import { address } from '@solana/kit'
import * as Linking from 'expo-linking'
import { Text, View } from 'react-native'

import { getRpc } from '@/data/rpc'
import type { Subject } from '@/features/portfolio/subject'
import { FAUCET_URL } from '@/features/report/low-sol-banner'
import { isWalletCancellation, walletErrorMessage } from '@/features/wallet/wallet-errors'
import { DEMO_EMPTY_COUNT, DEMO_JUNK_COUNT, demoJunkCost } from '@/lib/demo-junk'
import { formatSol } from '@/lib/format'
import { AppButton, Banner, Card, SectionTitle } from '@/ui/primitives'
import { useCreateDemoJunk } from './use-create-demo-junk'

/** "Try it" helper on test networks: fills the wallet with junk so the sweep can be demoed. */
export function DemoJunkCard({ subject }: { subject: Subject }) {
  const create = useCreateDemoJunk(subject)
  const cost = demoJunkCost()
  const balance = useQuery({
    queryFn: async () =>
      (await getRpc(subject.rpcUrl).getBalance(address(subject.owner), { commitment: 'confirmed' }).send()).value,
    queryKey: ['sol-balance', subject.rpcUrl, subject.owner],
    staleTime: 20_000,
  })
  if (subject.clusterKind === 'mainnet') return null
  const notEnough = balance.data !== undefined && balance.data < cost.lamports
  return (
    <Card className="gap-3">
      <SectionTitle>Try a sweep · {subject.clusterLabel}</SectionTitle>
      <Text className="text-dim" style={{ fontSize: 13, lineHeight: 18 }}>
        Creates {DEMO_JUNK_COUNT} worthless test tokens and {DEMO_EMPTY_COUNT} empty token accounts in this wallet with
        one wallet approval, so you can try a sweep.
      </Text>
      <Text className="text-dim" style={{ fontSize: 13, lineHeight: 18 }}>
        Needs ≈ {formatSol(cost.lamports)} of {subject.clusterLabel} SOL (free test SOL); sweeping returns{' '}
        {formatSol(cost.reclaimable)} of it.
      </Text>
      {notEnough ? (
        <Banner
          actionLabel={subject.clusterKind === 'devnet' ? 'Open faucet.solana.com' : undefined}
          message={`This wallet has ${formatSol(balance.data ?? 0n)}. ${
            subject.clusterKind === 'devnet'
              ? 'Request free devnet SOL for the address above at faucet.solana.com, then pull to refresh.'
              : 'Airdrop SOL on your local validator first.'
          }`}
          onAction={subject.clusterKind === 'devnet' ? () => void Linking.openURL(FAUCET_URL) : undefined}
          title="A little test SOL is needed first"
          tone="info"
        />
      ) : null}
      {create.isSuccess ? (
        <Banner
          message={
            create.data.failed
              ? `${create.data.failed} transaction(s) failed.`
              : 'They show up as Dead / unknown and Empty. Pull to refresh if needed.'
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
          disabled={notEnough}
          icon="construct-outline"
          loading={create.isPending}
          onPress={() => create.mutate()}
          testID="create-demo-junk"
          variant="secondary"
        >
          {create.isPending ? 'Creating…' : 'Create demo junk tokens'}
        </AppButton>
      </View>
    </Card>
  )
}
