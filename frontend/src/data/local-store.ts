import { SEED_ROWS } from './seed'
import type { StoredRow } from './types'

// 本地持久化：数据放在 localStorage 里，刷新、关掉再打开都还在。
const STORAGE_KEY = 'survey-station:entries'

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function readStorage(): Record<string, StoredRow[]> {
  const fallback = clone(SEED_ROWS)
  if (typeof window === 'undefined' || !window.localStorage) {
    return fallback
  }
  const raw = window.localStorage.getItem(STORAGE_KEY)
  if (!raw) {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(fallback))
    return fallback
  }
  try {
    const parsed = JSON.parse(raw) as Record<string, StoredRow[]>
    // 只接受种子里已知的模块键，未知/旧版本残留一律回退到种子，避免脏数据顶掉示例数据。
    const merged: Record<string, StoredRow[]> = { ...fallback }
    for (const key of Object.keys(fallback)) {
      if (Array.isArray(parsed[key])) {
        merged[key] = parsed[key]
      }
    }
    return merged
  } catch {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(fallback))
    return fallback
  }
}

let cache: Record<string, StoredRow[]> | null = null

export function allRows(): Record<string, StoredRow[]> {
  if (cache === null) {
    cache = readStorage()
  }
  return cache
}

export function listRows<T extends StoredRow = StoredRow>(key: string): T[] {
  return (allRows()[key] ?? []) as T[]
}

export function saveRows(key: string, rows: StoredRow[]): void {
  const next = { ...allRows(), [key]: rows }
  cache = next
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  }
}

export function resetRows(key: string): StoredRow[] {
  const rows = clone(SEED_ROWS[key] ?? [])
  saveRows(key, rows)
  return rows
}

export function storageKey(): string {
  return STORAGE_KEY
}
