/**
 * Devnet/localnet helper so anyone (e.g. hackathon judges) can try a sweep without scripts:
 * creates throw-away SPL mints owned by the wallet, an associated token account for each,
 * and mints a worthless balance into the "junk" ones. The wallet pays and signs once (MWA);
 * the fresh mint keypairs sign locally and are discarded.
 */
import {
  address,
  appendTransactionMessageInstructions,
  type Blockhash,
  createNoopSigner,
  createTransactionMessage,
  generateKeyPairSigner,
  type Instruction,
  type KeyPairSigner,
  partiallySignTransactionMessageWithSigners,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  type Transaction,
} from '@solana/kit'
import { getCreateAccountInstruction } from '@solana-program/system'
import {
  findAssociatedTokenPda,
  getCreateAssociatedTokenIdempotentInstruction,
  getInitializeMint2Instruction,
  getMintSize,
  getMintToInstruction,
  TOKEN_PROGRAM_ADDRESS,
} from '@solana-program/token'

export const DEMO_JUNK_COUNT = 5
export const DEMO_EMPTY_COUNT = 3
/** Each new mint adds a signature, so keep transactions small. */
export const DEMO_TOKENS_PER_TX = 2
export const MINT_RENT_LAMPORTS = 1_461_600n
export const ATA_RENT_LAMPORTS = 2_039_280n

export function demoJunkCost(junk = DEMO_JUNK_COUNT, empty = DEMO_EMPTY_COUNT) {
  const n = BigInt(junk + empty)
  const txs = BigInt(Math.ceil((junk + empty) / DEMO_TOKENS_PER_TX))
  // fee: wallet + each mint signs → 5000 lamports per signature
  return {
    lamports: n * (MINT_RENT_LAMPORTS + ATA_RENT_LAMPORTS) + (txs + n) * 5000n,
    reclaimable: n * ATA_RENT_LAMPORTS,
  }
}

async function tokenInstructions(
  owner: ReturnType<typeof createNoopSigner>,
  mint: KeyPairSigner,
  decimals: number,
  amount: bigint,
) {
  const [ata] = await findAssociatedTokenPda({
    mint: mint.address,
    owner: owner.address,
    tokenProgram: TOKEN_PROGRAM_ADDRESS,
  })
  const ixs: Instruction[] = [
    getCreateAccountInstruction({
      lamports: MINT_RENT_LAMPORTS,
      newAccount: mint,
      payer: owner,
      programAddress: TOKEN_PROGRAM_ADDRESS,
      space: getMintSize(),
    }),
    getInitializeMint2Instruction({
      decimals,
      freezeAuthority: null,
      mint: mint.address,
      mintAuthority: owner.address,
    }),
    getCreateAssociatedTokenIdempotentInstruction({ ata, mint: mint.address, owner: owner.address, payer: owner }),
  ]
  if (amount > 0n) ixs.push(getMintToInstruction({ amount, mint: mint.address, mintAuthority: owner, token: ata }))
  return ixs
}

export async function buildDemoJunkTransactions({
  owner: ownerAddress,
  latestBlockhash,
  junk = DEMO_JUNK_COUNT,
  empty = DEMO_EMPTY_COUNT,
  random = Math.random,
}: {
  owner: string
  latestBlockhash: { blockhash: string; lastValidBlockHeight: bigint }
  junk?: number
  empty?: number
  random?: () => number
}): Promise<Transaction[]> {
  const owner = createNoopSigner(address(ownerAddress))
  const perToken: Instruction[][] = []
  for (let i = 0; i < junk + empty; i++) {
    const decimals = [0, 6, 9][i % 3]
    const amount = i < junk ? BigInt(Math.floor(1_000 + random() * 1_000_000)) * 10n ** BigInt(decimals) : 0n
    perToken.push(await tokenInstructions(owner, await generateKeyPairSigner(), decimals, amount))
  }
  const lifetime = {
    blockhash: latestBlockhash.blockhash as Blockhash,
    lastValidBlockHeight: latestBlockhash.lastValidBlockHeight,
  }
  const txs: Transaction[] = []
  for (let i = 0; i < perToken.length; i += DEMO_TOKENS_PER_TX) {
    const message = pipe(
      createTransactionMessage({ version: 0 }),
      (m) => setTransactionMessageFeePayerSigner(owner, m),
      (m) => setTransactionMessageLifetimeUsingBlockhash(lifetime, m),
      (m) => appendTransactionMessageInstructions(perToken.slice(i, i + DEMO_TOKENS_PER_TX).flat(), m),
    )
    // Mint keypairs sign here; the owner's slot stays empty for the wallet to fill via MWA.
    txs.push(await partiallySignTransactionMessageWithSigners(message))
  }
  return txs
}
