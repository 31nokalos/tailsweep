export const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'
export const TOKEN_2022_PROGRAM = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'
export const WRAPPED_SOL_MINT = 'So11111111111111111111111111111111111111112'

export type TokenProgramKind = 'token' | 'token-2022'

/** A token account owned by the analysed wallet, normalised from RPC `jsonParsed` data. */
export interface TokenAccountInfo {
  pubkey: string
  mint: string
  owner: string
  program: TokenProgramKind
  programAddress: string
  amountRaw: bigint
  decimals: number
  uiAmount: number
  /** Lamports held by the token account (rent deposit, plus wrapped SOL for native accounts). */
  lamports: bigint
  state: 'initialized' | 'frozen' | 'uninitialized' | string
  isNative: boolean
  closeAuthority: string | null
  /** Token-2022 transfer-fee extension: fees withheld in the account block closing it. */
  withheldAmount: bigint
  /** Token-2022 non-transferable (soulbound) account. */
  nonTransferable: boolean
}

export interface PoolInfo {
  address: string
  name: string
  dexId: string | null
  reserveUsd: number | null
  volume24hUsd: number | null
  priceChange24hPct: number | null
  baseMint: string | null
  quoteMint: string | null
  baseTokenPriceUsd: number | null
  quoteTokenPriceUsd: number | null
  createdAt: string | null
}

/** CoinGecko on-chain market data for a mint. */
export interface MarketInfo {
  mint: string
  name: string | null
  symbol: string | null
  decimals: number | null
  imageUrl: string | null
  priceUsd: number | null
  fdvUsd: number | null
  marketCapUsd: number | null
  reserveUsd: number | null
  volume24hUsd: number | null
  coingeckoCoinId: string | null
  topPoolAddress: string | null
  topPool: PoolInfo | null
}

export interface OhlcvPoint {
  /** unix seconds */
  t: number
  o: number
  h: number
  l: number
  c: number
  v: number
}
