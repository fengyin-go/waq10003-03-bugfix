import type { AdjustmentBasisRow, BasisHistoryEntry, ReceiptRow } from '@/data/types'

/**
 * 平差计算原单（交接清单）接件领域。
 *
 * 计算组从「平差计算原单」入口按真正收到的测次、单位以及异常结论接件；
 * 历史流转的清单里实测误差可能被写成带前置单引号的文本，或带「原实测」
 * 字样，这里只做只读归一化，来件原文始终保留可查。
 */

export const RECEIPT_MODULE = 'receipt'
export const RECEIPT_ENTITY = '平差计算原单'
export const BASIS_MODULE = 'adjustment_basis'

export const RECEIPT_FIELDS = [
  '原单编号',
  '登记编号',
  '测段',
  '测次',
  '观测单位',
  '原始实测误差',
  '实测误差',
  '容许误差',
  '检查结论',
  '备注',
  '核验状态',
  '接件批次',
] as const

export type ReceiptInput = {
  原单编号: string
  登记编号: string
  测段: string
  测次: string
  观测单位: string
  原始实测误差: string
  容许误差: number | string
  检查结论: '正常' | '异常'
  备注?: string
  核验状态?: '已核验' | '待核验'
  接件批次?: string
}

/**
 * 把来件里的实测误差归一化为数值。
 * 兼容先前流转的历史清单：前置单引号（CSV 防注入产物）、「原实测」字样、
 * 全角符号与空白都剥掉，只解析带正负号的数字；无法解析时返回 NaN。
 */
export function normalizeMeasure(raw: string | number | null | undefined): number {
  if (raw === null || raw === undefined) return NaN
  if (typeof raw === 'number') return raw
  const text = String(raw)
    .replace(/原实测[:：]?/g, '')
    .replace(/^[''‘’]+/, '')
    .replace(/[＋]/g, '+')
    .replace(/[－]/g, '-')
    .replace(/[,\s]/g, '')
    .trim()
  if (!/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(text)) return NaN
  return Number(text)
}

/** |实测误差| > 容许误差 即超限；容许误差本身不是有效正数时按无法判定处理。 */
export function isOverLimit(measure: number, tolerance: number): boolean {
  if (!Number.isFinite(measure) || !(tolerance > 0)) return false
  return Math.abs(measure) > tolerance
}

/** 同批接件的去重键：同一登记编号下同一测段的同一测次只算一份。 */
export function receiptKey(input: Pick<ReceiptInput, '登记编号' | '测段' | '测次'>): string {
  return `${input.登记编号}#${input.测段}#${input.测次}`
}

export function nowText(): string {
  return new Date().toISOString()
}

/** 由一份来件构造原单台账行（不落盘，纯数据）。 */
export function buildReceipt(id: number, input: ReceiptInput, now: string = nowText()): ReceiptRow {
  const measure = normalizeMeasure(input.原始实测误差)
  const tolerance = normalizeMeasure(input.容许误差)
  return {
    id,
    原单编号: input.原单编号.trim(),
    登记编号: input.登记编号.trim(),
    测段: input.测段.trim(),
    测次: input.测次.trim(),
    观测单位: input.观测单位.trim(),
    原始实测误差: String(input.原始实测误差),
    实测误差: measure,
    容许误差: tolerance,
    检查结论: input.检查结论 === '异常' ? '异常' : '正常',
    备注: input.备注?.trim() ?? '',
    核验状态: input.核验状态 === '待核验' ? '待核验' : '已核验',
    接件批次: input.接件批次?.trim() || now,
    状态: '已接件',
    接件时间: now,
  }
}

/** 首次接件时生成平差依据。 */
export function buildBasis(id: number, receipt: ReceiptRow): AdjustmentBasisRow {
  return {
    id,
    登记编号: receipt.登记编号,
    测段: receipt.测段,
    采用原单编号: receipt.原单编号,
    采用测次: receipt.测次,
    采用实测误差: receipt.实测误差,
    容许误差: receipt.容许误差,
    超限: isOverLimit(receipt.实测误差, receipt.容许误差),
    备选原单: [],
    已办结: false,
    依据历史: [historyEntry(receipt, '接件纳入')],
  }
}

export function historyEntry(receipt: ReceiptRow, remark: string): BasisHistoryEntry {
  return {
    receiptId: receipt.id,
    原单编号: receipt.原单编号,
    测次: receipt.测次,
    实测误差: receipt.实测误差,
    容许误差: receipt.容许误差,
    替换时间: receipt.接件时间,
    备注: remark,
  }
}

/**
 * 签认前用已核验的补测原单替换本段依据并重算。
 * 纯函数：返回替换后的新依据；不允许替换时抛出带业务说明的错误。
 */
export function replaceBasis(
  basis: AdjustmentBasisRow,
  receipt: ReceiptRow,
  now: string = nowText(),
): AdjustmentBasisRow {
  if (basis.已办结) {
    throw new Error(`登记编号 ${basis.登记编号} 已办结，依据已冻结，不能再替换`)
  }
  if (receipt.核验状态 !== '已核验') {
    throw new Error(`原单 ${receipt.原单编号} 尚未核验，不能作为替换依据`)
  }
  if (basis.登记编号 !== receipt.登记编号 || basis.测段 !== receipt.测段) {
    throw new Error(`原单 ${receipt.原单编号} 不属于 ${basis.登记编号} 的 ${basis.测段} 测段`)
  }
  if (receipt.原单编号 === basis.采用原单编号) {
    throw new Error(`原单 ${receipt.原单编号} 已是当前采用依据，无需替换`)
  }
  const previous = basis.依据历史[basis.依据历史.length - 1]
  const alternatives = basis.备选原单.includes(receipt.原单编号)
    ? basis.备选原单
    : [...basis.备选原单, receipt.原单编号]
  return {
    ...basis,
    采用原单编号: receipt.原单编号,
    采用测次: receipt.测次,
    采用实测误差: receipt.实测误差,
    容许误差: receipt.容许误差,
    超限: isOverLimit(receipt.实测误差, receipt.容许误差),
    备选原单: alternatives,
    已办结: false,
    依据历史: [
      ...basis.依据历史,
      {
        receiptId: receipt.id,
        原单编号: receipt.原单编号,
        测次: receipt.测次,
        实测误差: receipt.实测误差,
        容许误差: receipt.容许误差,
        替换时间: now,
        备注: `签认前替换，原采用 ${previous ? previous.原单编号 : ''}（${previous ? previous.测次 : ''}）`,
      },
    ],
  }
}
