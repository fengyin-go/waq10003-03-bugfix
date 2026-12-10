import { describe, it, expect, beforeEach } from 'vitest'
import {
  adoptReceipt,
  inspectRegister,
  intakeReceipts,
  listReceipts,
  runAction,
} from '@/api/local-service'
import { resetRows } from '@/data/local-store'
import { BASIS_MODULE } from '@/domain/receipt'
import type { ReceiptInput } from '@/domain/receipt'

// 平差计算原单接件、依据替换与办结冻结的业务链路。
describe('平差计算原单接件', () => {
  beforeEach(() => {
    resetRows('errorbudget')
    resetRows('adjustment')
    resetRows('receipt')
    resetRows(BASIS_MODULE)
  })

  it('种子数据：北坡两份来件同登记编号，一班 -0.021 已纳入 AD-N17 且超限未办结', () => {
    const detail = inspectRegister('AD-N17')
    expect(detail).toBeDefined()
    expect(detail?.status).toBe('待确认')
    const basis = detail?.bases.find((b) => b.测段 === '北坡')
    expect(basis).toBeDefined()
    expect(basis?.采用测次).toBe('一班')
    expect(basis?.采用原单编号).toBe('YS-N17-01')
    expect(basis?.采用实测误差).toBe(-0.021)
    expect(basis?.超限).toBe(true)
    expect(basis?.已办结).toBe(false)
    // 两张来件都查得到，且都已核验，没有待补核件
    expect(basis?.全部原单.map((r) => r.原单编号).sort()).toEqual(['YS-N17-01', 'YS-N17-02'])
    expect(basis?.待补核).toEqual([])
    // 来件原文可查，二班补测 -0.017 已在送达时登记为备选
    const second = listReceipts().find((r) => r.原单编号 === 'YS-N17-02')
    expect(second?.原始实测误差).toBe('-0.017')
    expect(second?.实测误差).toBe(-0.017)
    expect(basis?.备选原单).toContain('YS-N17-02')
  })

  it('历史清单兼容：前置单引号、「原实测」字样与全角负号都能归一化，原文保留', () => {
    const result = intakeReceipts([
      {
        原单编号: 'YS-HIS-01',
        登记编号: 'AD-HIS',
        测段: '南坡',
        测次: '一班',
        观测单位: '南坡组',
        原始实测误差: "'-0.030",
        容许误差: 0.025,
        检查结论: '异常',
      },
      {
        原单编号: 'YS-HIS-02',
        登记编号: 'AD-HIS',
        测段: '西坡',
        测次: '一班',
        观测单位: '西坡组',
        原始实测误差: '原实测：－0.012',
        容许误差: '0.020',
        检查结论: '正常',
      },
    ])
    expect(result.ok).toBe(true)
    const rows = listReceipts()
    const his1 = rows.find((r) => r.原单编号 === 'YS-HIS-01')
    const his2 = rows.find((r) => r.原单编号 === 'YS-HIS-02')
    expect(his1?.原始实测误差).toBe("'-0.030")
    expect(his1?.实测误差).toBe(-0.03)
    expect(his2?.原始实测误差).toBe('原实测：－0.012')
    expect(his2?.实测误差).toBe(-0.012)
    const detail = inspectRegister('AD-HIS')
    expect(detail?.bases.find((b) => b.测段 === '南坡')?.超限).toBe(true)
    expect(detail?.bases.find((b) => b.测段 === '西坡')?.超限).toBe(false)
  })

  it('同批并发接件：同一登记编号测段测次只计一次，不同测次可作备选', () => {
    const payload = (测次: string, no: string): ReceiptInput => ({
      原单编号: no,
      登记编号: 'AD-C1',
      测段: '北坡',
      测次,
      观测单位: '北坡班',
      原始实测误差: '-0.019',
      容许误差: 0.02,
      检查结论: '正常',
    })
    const result = intakeReceipts([
      payload('一班', 'YS-C1-01'),
      payload('一班', 'YS-C1-DUP'), // 同批同测次，重复
      payload('二班', 'YS-C1-02'),
    ])
    expect(result.received.map((r) => r.原单编号).sort()).toEqual(['YS-C1-01', 'YS-C1-02'])
    expect(result.skipped).toHaveLength(1)
    expect(result.skipped[0].input.原单编号).toBe('YS-C1-DUP')
    const detail = inspectRegister('AD-C1')
    const basis = detail?.bases[0]
    expect(basis?.采用原单编号).toBe('YS-C1-01')
    expect(basis?.备选原单).toContain('YS-C1-02')
    // 再次接件同一测次仍被去重，不会多计
    const again = intakeReceipts([payload('一班', 'YS-C1-DUP2')])
    expect(again.received).toHaveLength(0)
    expect(listReceipts().filter((r) => r.登记编号 === 'AD-C1')).toHaveLength(2)
  })

  it('签认前可用已核验二班补测替换依据并重算，原一班来件仍可查、留痕', () => {
    const result = adoptReceipt('AD-N17', '北坡', 'YS-N17-02')
    expect(result.ok).toBe(true)
    const detail = inspectRegister('AD-N17')
    const basis = detail?.bases.find((b) => b.测段 === '北坡')
    expect(basis?.采用测次).toBe('二班')
    expect(basis?.采用原单编号).toBe('YS-N17-02')
    expect(basis?.采用实测误差).toBe(-0.017)
    expect(basis?.容许误差).toBe(0.02)
    expect(basis?.超限).toBe(false)
    // 两份来件都还在，历史痕迹完整
    expect(basis?.全部原单).toHaveLength(2)
    expect(basis?.依据历史.at(-1)?.备注).toContain('签认前替换')
    expect(basis?.依据历史[0].原单编号).toBe('YS-N17-01')
  })

  it('待核验原单不能替换依据；办结后依据冻结，已办成的计算按原号可核', () => {
    intakeReceipts([
      {
        原单编号: 'YS-N17-03',
        登记编号: 'AD-N17',
        测段: '北坡',
        测次: '三班',
        观测单位: '北坡三班',
        原始实测误差: '-0.010',
        容许误差: 0.02,
        检查结论: '正常',
        核验状态: '待核验',
      },
    ])
    const blocked = adoptReceipt('AD-N17', '北坡', 'YS-N17-03')
    expect(blocked.ok).toBe(false)
    expect(blocked.message).toContain('尚未核验')
    // 从原单即可知道这份还需补核
    const before = inspectRegister('AD-N17')
    expect(before?.bases[0].待补核.map((r) => r.原单编号)).toContain('YS-N17-03')

    // 办结（平差计算确认记录）
    const adjustmentId = Number(
      (resetRows('adjustment') as { id: number; 登记编号: string }[]).find(
        (r) => r.登记编号 === 'AD-N17',
      )?.id,
    )
    const confirmed = runAction('adjustment', adjustmentId, '确认记录')
    expect(confirmed.ok).toBe(true)
    const frozen = adoptReceipt('AD-N17', '北坡', 'YS-N17-02')
    expect(frozen.ok).toBe(false)
    expect(frozen.message).toContain('已办结')
    // 已办成的计算按原号核出实际用过的清单：仍是一班 YS-N17-01
    const after = inspectRegister('AD-N17')
    expect(after?.status).toBe('已确认')
    const basis = after?.bases.find((b) => b.测段 === '北坡')
    expect(basis?.已办结).toBe(true)
    expect(basis?.采用原单编号).toBe('YS-N17-01')
    expect(basis?.采用实测误差).toBe(-0.021)
  })

  it('无法解析为数值的来件不接件，避免污染平差依据', () => {
    const result = intakeReceipts([
      {
        原单编号: 'YS-BAD-01',
        登记编号: 'AD-BAD',
        测段: '东坡',
        测次: '一班',
        观测单位: '东坡组',
        原始实测误差: '待测',
        容许误差: 0.02,
        检查结论: '正常',
      },
    ])
    expect(result.ok).toBe(false)
    expect(result.received).toHaveLength(0)
    expect(result.skipped[0].reason).toContain('无法识别')
    expect(inspectRegister('AD-BAD')).toBeUndefined()
  })
})
