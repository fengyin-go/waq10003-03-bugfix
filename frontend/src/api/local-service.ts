import { MODULE_BY_KEY } from '@/data/modules'
import { allRows, listRows, resetRows, saveRows } from '@/data/local-store'
import type {
  ActionResult,
  AdjustmentBasisRow,
  EntryRow,
  ModuleMeta,
  OverviewResult,
  PageResult,
  ReceiptRow,
} from '@/data/types'
import {
  BASIS_MODULE,
  RECEIPT_MODULE,
  buildBasis,
  buildReceipt,
  historyEntry,
  normalizeMeasure,
  receiptKey,
  replaceBasis,
  type ReceiptInput,
} from '@/domain/receipt'
import { domainFor } from '@/domain'

// 会写进数据的「往回走」动作：命中就把这条记录标成异常态，看板上能一眼看出来。
const NEGATIVE_ACTIONS = ['撤回', '撤销', '作废', '拒绝', '驳回', '停用', '忽略', '下线', '回滚']

export function moduleMeta(key: string): ModuleMeta {
  const meta = MODULE_BY_KEY.get(key)
  if (!meta) {
    throw new Error(`没有登记名为 ${key} 的业务模块`)
  }
  return meta
}

export function filterRows(rows: EntryRow[], filters: Record<string, string>): EntryRow[] {
  const pairs = Object.entries(filters).filter(([, value]) => value.trim() !== '')
  if (pairs.length === 0) {
    return rows
  }
  return rows.filter((row) =>
    pairs.every(([field, value]) => String(row[field] ?? '').includes(value.trim())),
  )
}

export function listEntries(key: string, filters: Record<string, string> = {}): PageResult {
  const matched = filterRows(listRows<EntryRow>(key), filters)
  return { items: matched, total: matched.length, page: 1, size: matched.length }
}

export function createEntry(key: string, values: Record<string, string>): ActionResult {
  const meta = moduleMeta(key)
  const missing = domainFor(key).validate(values)
  if (missing.length) {
    return { ok: false, message: `缺少必填字段：${missing.join('、')}` }
  }
  const rows = listRows<EntryRow>(key)
  const id = Math.max(0, ...rows.map((row) => Number(row.id) || 0)) + 1
  const entry: EntryRow = {
    id,
    ...Object.fromEntries(meta.fields.map((field) => [field, values[field]?.trim() ?? ''])),
    status: meta.statuses[0],
    pending: true,
    abnormal: false,
  }
  saveRows(key, [...rows, entry])
  return { ok: true, message: `${meta.entity}已登记` }
}

export function runAction(key: string, id: number, action: string): ActionResult {
  const meta = moduleMeta(key)
  const target = domainFor(key).actionTarget(action)
  if (!target) {
    return { ok: false, message: `${meta.entity}没有登记「${action}」这个动作` }
  }
  const rows = listRows<EntryRow>(key)
  const index = rows.findIndex((row) => Number(row.id) === id)
  if (index < 0) {
    return { ok: false, message: `没有找到编号为 ${id} 的${meta.entity}` }
  }
  const hold = meta.hold
  if (hold && action === hold.action) {
    const link = rows[index][hold.match_field]
    if (!link || listRows<EntryRow>(hold.source).some(row => row[hold.match_field] === link && row.status === hold.source_status)) {
      return { ok: false, message: hold.message }
    }
  }
  const lastStatus = meta.statuses[meta.statuses.length - 1]
  const updated: EntryRow = {
    ...rows[index],
    status: target,
    pending: target !== lastStatus && target !== '已确认',
    abnormal: NEGATIVE_ACTIONS.some((verb) => action.startsWith(verb)),
  }
  const next = [...rows]
  next[index] = updated
  saveRows(key, next)
  // 平差计算「确认记录」即办结：冻结该登记编号下全部测段的依据，已办成的计算按原号留存。
  if (key === 'adjustment' && target === '已确认') {
    freezeBasisForRegister(String(updated['登记编号'] ?? ''))
  }
  return { ok: true, message: `${meta.entity}已${action}，当前状态「${target}」` }
}

export function resetModule(key: string): PageResult {
  resetRows(key)
  return listEntries(key)
}

/**
 * CSV 单元格转义。
 * 只对电子表格公式注入（=、+、@ 开头）加前置单引号；带正负号的实测误差是
 * 合法数值，必须原样导出，保证下载清单与台账一致，不能被写成文本。
 */
function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value)
  const guarded = /^[=@+]/.test(text) ? `'${text}` : text
  return `"${guarded.replace(/"/g, '""')}"`
}

export function exportEntries(
  key: string,
  filters: Record<string, string> = {},
): { filename: string; content: string } {
  const meta = moduleMeta(key)
  const header = ['id', ...meta.fields, 'status']
  const lines = [header.map(csvCell).join(',')]
  for (const row of filterRows(listRows<EntryRow>(key), filters)) {
    lines.push([row.id, ...meta.fields.map((field) => row[field] ?? ''), row.status].map(csvCell).join(','))
  }
  return { filename: `${meta.key}.csv`, content: `﻿${lines.join('\n')}` }
}

export function downloadEntries(key: string, filters: Record<string, string> = {}): void {
  const { filename, content } = exportEntries(key, filters)
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  URL.revokeObjectURL(url)
}

function nextId(rows: { id: number }[]): number {
  return Math.max(0, ...rows.map((row) => Number(row.id) || 0)) + 1
}

export function listReceipts(filters: Record<string, string> = {}): ReceiptRow[] {
  const rows = listRows<ReceiptRow>(RECEIPT_MODULE)
  const pairs = Object.entries(filters).filter(([, value]) => value.trim() !== '')
  if (pairs.length === 0) return rows
  return rows.filter((row) =>
    pairs.every(([field, value]) => String((row as Record<string, unknown>)[field] ?? '').includes(value.trim())),
  )
}

export function listBasis(): AdjustmentBasisRow[] {
  return listRows<AdjustmentBasisRow>(BASIS_MODULE)
}

export type IntakeResult = {
  ok: boolean
  message: string
  received: ReceiptRow[]
  skipped: { input: ReceiptInput; reason: string }[]
}

/**
 * 同批接件：按真正收到的测次、观测单位与异常结论登记原单，并把核对结果同步到
 * 平差计算台账。同一登记编号 + 测段 + 测次的来件在同批及历史里只计一次，
 * 并发接件不会让同一测段被多计。
 */
export function intakeReceipts(inputs: ReceiptInput[]): IntakeResult {
  const receipts = listRows<ReceiptRow>(RECEIPT_MODULE)
  const bases = listRows<AdjustmentBasisRow>(BASIS_MODULE)
  const existingKeys = new Set(receipts.map((row) => receiptKey(row)))
  const batchKeys = new Set<string>()
  const received: ReceiptRow[] = []
  const skipped: { input: ReceiptInput; reason: string }[] = []
  let receiptId = nextId(receipts)
  let basisId = nextId(bases)
  const now = new Date().toISOString()

  for (const input of inputs) {
    const key = receiptKey(input)
    if (existingKeys.has(key) || batchKeys.has(key)) {
      skipped.push({ input, reason: '同批接件中该测段同一测次已登记，不重复计数' })
      continue
    }
    const measure = normalizeMeasure(input.原始实测误差)
    if (!Number.isFinite(measure)) {
      skipped.push({ input, reason: `原单 ${input.原单编号} 的实测误差无法识别为数值` })
      continue
    }
    batchKeys.add(key)
    const receipt = buildReceipt(receiptId++, input, now)
    receipts.push(receipt)
    received.push(receipt)
    syncBasis(receipt, bases, () => basisId++, now)
  }

  if (received.length) saveRows(RECEIPT_MODULE, receipts)
  if (received.length) saveRows(BASIS_MODULE, bases)
  return {
    ok: skipped.length === 0,
    message: `接件 ${received.length} 份${skipped.length ? `，跳过重复/无效 ${skipped.length} 份` : ''}`,
    received,
    skipped,
  }
}

/** 把一份已接件原单的核对结果同步进平差依据台账。 */
function syncBasis(receipt: ReceiptRow, bases: AdjustmentBasisRow[], takeId: () => number, now: string): void {
  const index = bases.findIndex(
    (row) => row.登记编号 === receipt.登记编号 && row.测段 === receipt.测段,
  )
  if (index < 0) {
    bases.push(buildBasis(takeId(), receipt))
    return
  }
  const basis = bases[index]
  if (receipt.原单编号 === basis.采用原单编号) return
  const alternatives = basis.备选原单.includes(receipt.原单编号)
    ? basis.备选原单
    : [...basis.备选原单, receipt.原单编号]
  bases[index] = {
    ...basis,
    备选原单: alternatives,
    依据历史: [...basis.依据历史, { ...historyEntry(receipt, '接件登记为备选'), 替换时间: now }],
  }
}

/** 签认前用已核验的二班补测（或任一已核验备选原单）替换本段依据并重算。 */
export function adoptReceipt(registerNo: string, segment: string, receiptNo: string): ActionResult {
  if (listRows<EntryRow>('adjustment').some(
    (row) => String(row['登记编号'] ?? '') === registerNo && row.status === '已确认',
  )) {
    return { ok: false, message: `登记编号 ${registerNo} 已办结，依据已冻结，不能再替换` }
  }
  const bases = listRows<AdjustmentBasisRow>(BASIS_MODULE)
  const basisIndex = bases.findIndex((row) => row.登记编号 === registerNo && row.测段 === segment)
  if (basisIndex < 0) {
    return { ok: false, message: `没有找到登记编号 ${registerNo} 下 ${segment} 测段的平差依据` }
  }
  const receipt = listRows<ReceiptRow>(RECEIPT_MODULE).find((row) => row.原单编号 === receiptNo)
  if (!receipt) {
    return { ok: false, message: `没有查到原单 ${receiptNo}` }
  }
  try {
    bases[basisIndex] = replaceBasis(bases[basisIndex], receipt)
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : '替换依据失败' }
  }
  saveRows(BASIS_MODULE, bases)
  const adopted = bases[basisIndex]
  return {
    ok: true,
    message: `已改用 ${receiptNo}（${receipt.测次}）重算，实测误差 ${adopted.采用实测误差}，${adopted.超限 ? '超过' : '未超'}容许误差 ${adopted.容许误差}`,
  }
}

export type RegisterDetail = {
  registerNo: string
  status: string
  bases: (AdjustmentBasisRow & {
    采用原单: ReceiptRow | undefined
    全部原单: ReceiptRow[]
    待补核: ReceiptRow[]
  })[]
}

/**
 * 经办人在平差登记编号上「确认记录」前核查：本次平差采用了哪个测次、
 * 采用误差是否超限；两张来件都查得到，并从原单知道另一份是否还要补核。
 * 依据台账里有该登记编号即可核查，不要求平差登记已建单。
 */
export function inspectRegister(registerNo: string): RegisterDetail | undefined {
  const bases = listRows<AdjustmentBasisRow>(BASIS_MODULE).filter((row) => row.登记编号 === registerNo)
  if (!bases.length) return undefined
  const register = listRows<EntryRow>('adjustment').find(
    (row) => String(row['登记编号'] ?? '') === registerNo,
  )
  const receipts = listRows<ReceiptRow>(RECEIPT_MODULE).filter((row) => row.登记编号 === registerNo)
  return {
    registerNo,
    status: register?.status ?? '未建单',
    bases: bases.map((basis) => ({
      ...basis,
      采用原单: receipts.find((row) => row.原单编号 === basis.采用原单编号),
      全部原单: receipts.filter((row) => row.测段 === basis.测段),
      待补核: receipts.filter((row) => row.测段 === basis.测段 && row.核验状态 === '待核验'),
    })),
  }
}

function freezeBasisForRegister(registerNo: string): void {
  if (!registerNo) return
  const bases = listRows<AdjustmentBasisRow>(BASIS_MODULE)
  let changed = false
  const next = bases.map((basis) => {
    if (basis.登记编号 === registerNo && !basis.已办结) {
      changed = true
      return { ...basis, 已办结: true }
    }
    return basis
  })
  if (changed) saveRows(BASIS_MODULE, next)
}

export function loadOverview(): OverviewResult {
  const rows = allRows()
  const modules = [...MODULE_BY_KEY.values()].map((meta) => {
    const entries = (rows[meta.key] ?? []) as EntryRow[]
    return {
      name: meta.name,
      created: entries.length,
      pending: entries.filter((row) => row.pending).length,
      abnormal: entries.filter((row) => row.abnormal).length,
    }
  })
  const cards = [
    { label: '业务模块', value: modules.length },
    { label: '登记总量', value: modules.reduce((sum, item) => sum + item.created, 0) },
    { label: '待处理', value: modules.reduce((sum, item) => sum + item.pending, 0) },
    { label: '异常量', value: modules.reduce((sum, item) => sum + item.abnormal, 0) },
  ]
  return { cards, modules }
}


export function getOverview() {
  const all = allRows()
  const cpoints = (all['cpoint'] || []) as EntryRow[]
  const levelings = (all['leveling'] || []) as EntryRow[]
  const adjustments = (all['adjustment'] || []) as EntryRow[]
  const datapacks = (all['datapack'] || []) as EntryRow[]
  return {
    totalControlPoints: cpoints.length,
    confirmedControlPoints: cpoints.filter(c => c.status === '已确认').length,
    pendingLevelings: levelings.filter(l => l.pending).length,
    completedAdjustments: adjustments.filter(a => a.status === '已确认').length,
    pendingDeliveries: datapacks.filter(d => d.pending).length,
  }
}
