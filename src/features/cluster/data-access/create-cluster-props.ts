import { createClusterStore, type ClusterStore } from '@/features/cluster/data-access/cluster-store'
import { createMmkvCache } from '@/features/cluster/data-access/mmkv-cache'
import { storage } from '@/data/storage'

export const APP_CLUSTER_STORAGE_KEY = 'wallet-ui:cluster'

export interface ClusterProviderConfig {
  store: ClusterStore
}

export function createClusterProps(): ClusterProviderConfig {
  const store = createClusterStore({
    cache: createMmkvCache({ storage, storageKey: APP_CLUSTER_STORAGE_KEY }),
  })
  return { store }
}
