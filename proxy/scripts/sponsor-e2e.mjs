// End-to-end check of the fee sponsor with a brand-new 0-SOL wallet:
//   node proxy/scripts/sponsor-e2e.mjs <api-base> <rpc-url>
// 1. sponsor creates demo junk for the wallet, 2. the wallet signs a burn+close sweep with the sponsor as
// fee payer, 3. the Worker co-signs and sends it, 4. the wallet ends with the reclaimed rent, sponsor paid fees.
// Also checks a few attacks are refused.
import {
  address,
  appendTransactionMessageInstructions,
  compileTransaction,
  createNoopSigner,
  createSolanaRpc,
  createTransactionMessage,
  generateKeyPairSigner,
  getBase64Decoder,
  getTransactionEncoder,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signBytes,
} from '@solana/kit'
import { getTransferSolInstruction } from '@solana-program/system'
import { getBurnInstruction, getCloseAccountInstruction } from '@solana-program/token'

const [api = 'http://127.0.0.1:8795', rpcUrl = 'http://127.0.0.1:8899'] = process.argv.slice(2)
const rpc = createSolanaRpc(rpcUrl)
const post = async (path, body) => {
  const r = await fetch(`${api}${path}`, {
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json' },
    method: 'POST',
  })
  return { status: r.status, body: await r.json() }
}

const status = await (await fetch(`${api}/v1/sponsor`)).json()
const bal = async (a) => (await rpc.getBalance(address(a), { commitment: 'confirmed' }).send()).value
console.log('sponsor', status.sponsor, 'balance', await bal(status.sponsor), 'cluster', status.cluster)
const sendB64 = async (b64) => {
  const sig = await rpc.sendTransaction(b64, { encoding: 'base64', preflightCommitment: 'confirmed' }).send()
  for (let i = 0; i < 40; i++) {
    const { value } = await rpc.getSignatureStatuses([sig]).send()
    if (value[0]?.err) throw new Error(JSON.stringify(value[0].err))
    if (value[0]?.confirmationStatus === 'confirmed' || value[0]?.confirmationStatus === 'finalized') return sig
    await new Promise((r) => setTimeout(r, 700))
  }
  throw new Error('not confirmed')
}
const sponsor = status.sponsor
const owner = await generateKeyPairSigner()
console.log('fresh wallet', owner.address)

const { value: bh0 } = await rpc.getLatestBlockhash({ commitment: 'confirmed' }).send()
const { value: mintAccs } = await rpc
  .getMultipleAccounts(
    status.demoMints.map((m) => address(m.mint)),
    { encoding: 'base64' },
  )
  .send()
const setupMints = mintAccs.some((a) => !a)
const demo = await post('/v1/sponsor/demo-junk', {
  blockhash: bh0.blockhash,
  lastValidBlockHeight: String(bh0.lastValidBlockHeight),
  owner: owner.address,
  setupMints,
})
console.log(
  'demo-junk',
  demo.status,
  setupMints ? '(with mint setup)' : '',
  demo.body.transactions?.length ?? demo.body,
)
if (demo.status !== 200) process.exit(1)
for (const tx of demo.body.transactions) console.log('  sent', await sendB64(tx))

const { value: accounts } = await rpc
  .getTokenAccountsByOwner(
    owner.address,
    { programId: address('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA') },
    { commitment: 'confirmed', encoding: 'jsonParsed' },
  )
  .send()
console.log('token accounts now', accounts.length)

async function signedTx(instructions, feePayer = sponsor) {
  const { value: bh } = await rpc.getLatestBlockhash({ commitment: 'confirmed' }).send()
  const msg = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayerSigner(createNoopSigner(address(feePayer)), m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(bh, m),
    (m) => appendTransactionMessageInstructions(instructions, m),
  )
  const tx = compileTransaction(msg)
  const sig = await signBytes(owner.keyPair.privateKey, tx.messageBytes)
  const wire = Uint8Array.from(getTransactionEncoder().encode(tx))
  const idx = Object.keys(tx.signatures).indexOf(owner.address)
  if (idx >= 0) wire.set(sig, 1 + 64 * idx)
  return getBase64Decoder().decode(wire)
}

const o = createNoopSigner(owner.address)
// Attack 1: sneak a transfer from the sponsor in.
const evil = await post('/v1/sponsor/sweep', {
  transaction: await signedTx([
    getTransferSolInstruction({
      amount: 1_000_000n,
      destination: owner.address,
      source: createNoopSigner(address(sponsor)),
    }),
  ]),
})
console.log('attack transfer-from-sponsor →', evil.status, evil.body.message)
// Attack 2: a valid-looking close that fails on-chain (account not empty, no burn) – must be refused by simulation.
const funded = accounts.find((a) => a.account.data.parsed.info.tokenAmount.amount !== '0')
const failing = await post('/v1/sponsor/sweep', {
  transaction: await signedTx([
    getCloseAccountInstruction({ account: funded.pubkey, destination: owner.address, owner: o }),
  ]),
})
console.log('attack failing-close →', failing.status, failing.body.message)

// The real sweep: burn + close everything.
const ixs = accounts.flatMap((a) => {
  const info = a.account.data.parsed.info
  const out = []
  if (info.tokenAmount.amount !== '0')
    out.push(
      getBurnInstruction({
        account: a.pubkey,
        amount: BigInt(info.tokenAmount.amount),
        authority: o,
        mint: address(info.mint),
      }),
    )
  out.push(getCloseAccountInstruction({ account: a.pubkey, destination: owner.address, owner: o }))
  return out
})
const before = await bal(owner.address)
const sponsorBefore = await bal(sponsor)
const sweep = await post('/v1/sponsor/sweep', { transaction: await signedTx(ixs) })
console.log('sweep cosigned', sweep.status, sweep.body.signature ?? sweep.body)
if (sweep.status !== 200) process.exit(1)
console.log('  sent', await sendB64(sweep.body.transaction))
const after = await bal(owner.address)
const sponsorAfter = await bal(sponsor)
console.log(
  `wallet ${before} → ${after} lamports (+${after - before}); sponsor paid ${sponsorBefore - sponsorAfter} lamports in fees`,
)
