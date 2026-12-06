import { createMMKV } from 'react-native-mmkv'

/** App-wide key/value storage (cluster choice, settings, recent addresses). */
export const storage = createMMKV({ id: 'app' })
