import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { useToast } from 'heroui-native/toast'
import { useCallback, useState } from 'react'

import { isWalletCancellation, walletErrorMessage } from './wallet-errors'

const TOAST_ID = 'wallet-connect'

/** Connect through Mobile Wallet Adapter (`transact` → `authorize`) with friendly error toasts. */
export function useConnectWallet() {
  const { connect } = useMobileWallet()
  const { toast } = useToast()
  const [connecting, setConnecting] = useState(false)

  const run = useCallback(async () => {
    if (connecting) return
    setConnecting(true)
    toast.hide(TOAST_ID)
    try {
      await connect()
    } catch (error) {
      const cancelled = isWalletCancellation(error)
      toast.show({
        id: TOAST_ID,
        label: cancelled ? 'Connection cancelled' : 'Could not connect wallet',
        description: cancelled ? 'The wallet request was dismissed. Nothing was shared.' : walletErrorMessage(error),
        placement: 'bottom',
        variant: cancelled ? 'warning' : 'danger',
      })
    } finally {
      setConnecting(false)
    }
  }, [connect, connecting, toast])

  return { connect: run, connecting }
}
