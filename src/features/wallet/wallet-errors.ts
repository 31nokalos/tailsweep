function getErrorCode(error: unknown) {
  if (error !== null && typeof error === 'object' && 'code' in error) return String((error as { code: unknown }).code)
  return ''
}

function getErrorMessage(error: unknown) {
  if (error instanceof Error) return error.message
  if (error !== null && typeof error === 'object' && 'message' in error)
    return String((error as { message: unknown }).message)
  return typeof error === 'string' ? error : ''
}

/** User dismissed the wallet (connect or sign). A normal outcome, not a failure. */
export function isWalletCancellation(error: unknown) {
  const code = getErrorCode(error)
  const message = getErrorMessage(error)
  return (
    code === 'ERROR_ASSOCIATION_CANCELLED' ||
    code === 'ERROR_AUTHORIZATION_FAILED' ||
    code === 'ERROR_NOT_SIGNED' ||
    code === '-3' ||
    code === '-1' ||
    message.includes('CancellationException') ||
    message.includes('cancelled by user') ||
    /declined|rejected by user|not signed/i.test(message)
  )
}

export function isNoWalletInstalled(error: unknown) {
  const message = getErrorMessage(error)
  return /no installed wallet|ActivityNotFoundException|Found no installed wallet/i.test(message)
}

export function walletErrorMessage(error: unknown): string {
  if (isNoWalletInstalled(error))
    return 'No Mobile Wallet Adapter wallet found. Install a Solana wallet (or Fake Wallet for testing).'
  const message = getErrorMessage(error)
  return message || 'Unknown wallet error'
}
