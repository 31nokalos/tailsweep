import { useStore } from '@nanostores/react'
import { atom } from 'nanostores'

import { storage } from './storage'

/** Production proxy (Cloudflare Worker). Keeps the CoinGecko API key out of the APK. */
export const PRODUCTION_API_BASE = 'https://tailsweep-api.zuhause-server.workers.dev'
export const ENV_API_BASE = (process.env.EXPO_PUBLIC_API_BASE ?? '').trim()
export const DEFAULT_API_BASE = (ENV_API_BASE || PRODUCTION_API_BASE).replace(/\/+$/, '')

const API_OVERRIDE_KEY = 'settings:api-base-override'
const RECENT_KEY = 'settings:recent-addresses'

export const $apiBaseOverride = atom<string>(storage.getString(API_OVERRIDE_KEY) ?? '')

export function setApiBaseOverride(value: string) {
  const v = value.trim().replace(/\/+$/, '')
  if (v && !/^https?:\/\/[^\s]+$/.test(v)) throw new Error('Enter a full URL, e.g. https://example.workers.dev')
  if (v) storage.set(API_OVERRIDE_KEY, v)
  else storage.remove(API_OVERRIDE_KEY)
  $apiBaseOverride.set(v)
}

export function getApiBase() {
  return $apiBaseOverride.get() || DEFAULT_API_BASE
}

export function useApiBase() {
  const override = useStore($apiBaseOverride)
  return override || DEFAULT_API_BASE
}

function readRecent(): string[] {
  try {
    const v = JSON.parse(storage.getString(RECENT_KEY) ?? '[]')
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, 5) : []
  } catch {
    return []
  }
}

export const $recentAddresses = atom<string[]>(readRecent())

export function rememberAddress(address: string) {
  const next = [address, ...$recentAddresses.get().filter((a) => a !== address)].slice(0, 5)
  storage.set(RECENT_KEY, JSON.stringify(next))
  $recentAddresses.set(next)
}

export function forgetAddresses() {
  storage.remove(RECENT_KEY)
  $recentAddresses.set([])
}
