import { Text, View } from 'react-native'

import type { Subject } from '@/features/portfolio/subject'
import { isWalletCancellation, walletErrorMessage } from '@/features/wallet/wallet-errors'
import { DEMO_EMPTY_COUNT, DEMO_JUNK_COUNT, demoJunkCost } from '@/lib/demo-junk'
import { formatSol } from '@/lib/format'
import { AppButton, Banner, Card, SectionTitle } from '@/ui/primitives'
import { useCreateDemoJunk } from './use-create-demo-junk'

/** "Try it" helper on test networks: fills the wallet with junk so the sweep can be demoed. */
export function DemoJunkCard({ subject }: { subject: Subject }) {
  const create = useCreateDemoJunk(subject)
  const cost = demoJunkCost()
  if (subject.clusterKind === 'mainnet') return null
  return (
    <Card className="gap-3">
      <SectionTitle>Try a sweep · {subject.clusterLabel}</SectionTitle>
      <Text className="text-dim" style={{ fontSize: 13, lineHeight: 18 }}>
        Creates {DEMO_JUNK_COUNT} worthless test tokens and {DEMO_EMPTY_COUNT} empty token accounts in this wallet – one
        wallet approval. Costs ≈ {formatSol(cost.lamports)} of test SOL; sweeping returns {formatSol(cost.reclaimable)}{' '}
        of it.
      </Text>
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
