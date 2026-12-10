/** 工作台的记录、分页结果与操作回执。 */

export type EntryRow = {
  id: number
  status: string
  pending: boolean
  abnormal: boolean
  [field: string]: string | number | boolean
}

/** 平差计算原单（交接清单）接件记录。原始实测误差按来件原样保留，归一化值另存。 */
export type ReceiptRow = {
  id: number
  原单编号: string
  登记编号: string
  测段: string
  测次: string
  观测单位: string
  /** 来件原文，历史清单里可能带前置单引号或「原实测」字样，不得改写。 */
  原始实测误差: string
  /** 由原文归一化得到的数值，用于平差依据与超限判定。 */
  实测误差: number
  容许误差: number
  检查结论: '正常' | '异常'
  备注: string
  核验状态: '已核验' | '待核验'
  接件批次: string
  状态: '已接件'
  接件时间: string
}

/** 一条平差依据的历史痕迹：每次接件纳入或签认前替换都留痕。 */
export type BasisHistoryEntry = {
  receiptId: number
  原单编号: string
  测次: string
  实测误差: number
  容许误差: number
  替换时间: string
  备注: string
}

/** 某登记编号下某测段本次平差实际采用的依据。 */
export type AdjustmentBasisRow = {
  id: number
  登记编号: string
  测段: string
  采用原单编号: string
  采用测次: string
  采用实测误差: number
  容许误差: number
  超限: boolean
  备选原单: string[]
  已办结: boolean
  依据历史: BasisHistoryEntry[]
}

/** 本地数据层落盘的任意行类型。 */
export type StoredRow = EntryRow | ReceiptRow | AdjustmentBasisRow

export type ModuleMeta = {
  key: string
  name: string
  entity: string
  desc: string
  fields: string[]
  statuses: string[]
  actions: string[]
  actionTargets: Record<string, string>
  hold?: { action: string; source: string; match_field: string; source_status: string; message: string } | null
  metrics: string[]
}

export type PageResult = {
  items: EntryRow[]
  total: number
  page: number
  size: number
}

export type ActionResult = {
  ok: boolean
  message: string
}

export type OverviewResult = {
  cards: { label: string; value: number }[]
  modules: { name: string; created: number; pending: number; abnormal: number }[]
}
