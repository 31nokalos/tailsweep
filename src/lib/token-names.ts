/**
 * Token names/symbols come from on-chain metadata that anyone can set. Tokens CoinGecko
 * hasn't listed as a coin (no `coingecko_coin_id`) are treated as untrusted: their names are
 * truncated, lightly profanity-masked and labelled "unverified" in the UI.
 */
const BLOCKLIST = [
  'fuck',
  'shit',
  'bitch',
  'cunt',
  'nigg',
  'faggot',
  'pussy',
  'porn',
  'whore',
  'penis',
  'vagina',
  'rape',
  'nazi',
  'hitler',
  'retard',
  'slut',
  'dildo',
]

export function maskProfanity(text: string): string {
  let out = text
  for (const word of BLOCKLIST) {
    const re = new RegExp(word.split('').join('[^a-z0-9]?'), 'gi')
    out = out.replace(re, (m) => m[0] + '•'.repeat(Math.max(1, m.length - 2)) + m[m.length - 1])
  }
  return out
}

export function truncate(text: string, max: number): string {
  const chars = Array.from(text)
  return chars.length > max
    ? `${chars
        .slice(0, max - 1)
        .join('')
        .trimEnd()}…`
    : text
}

/** Collapse whitespace and strip control / zero-width characters often used in spoofed names. */
export function cleanName(text: string): string {
  return text
    .replace(/[\u0000-\u001f\u007f​-‏‪-‮⁠-⁯]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

export interface DisplayName {
  symbol: string
  name: string
  verified: boolean
}

export function displayTokenName(input: {
  symbol: string | null | undefined
  name: string | null | undefined
  coingeckoCoinId: string | null | undefined
  fallbackSymbol: string
}): DisplayName {
  const verified = !!input.coingeckoCoinId
  const symbol = cleanName(input.symbol ?? '') || input.fallbackSymbol
  const name = cleanName(input.name ?? '') || 'Unknown token'
  if (verified) return { name: truncate(name, 40), symbol: truncate(symbol, 16), verified }
  return { name: truncate(maskProfanity(name), 26), symbol: truncate(maskProfanity(symbol), 12), verified }
}
