import { describe, it, expect, beforeEach } from 'vitest'
import { createEntry, exportEntries } from '@/api/local-service'
import { resetRows, saveRows } from '@/data/local-store'
import { MODULES } from '@/data/modules'
import type { EntryRow } from '@/data/types'

// 误差预算清单导出：带正负号的实测误差必须按数值原样导出，与台账一致。
describe('误差预算导出', () => {
  beforeEach(() => {
    MODULES.forEach((m) => resetRows(m.key))
  })

  function parseCsv(content: string): string[][] {
    return content
      .replace(/^﻿/, '')
      .split('\n')
      .filter((line) => line.length > 0)
      .map((line) => {
        const cells: string[] = []
        let current = ''
        let inQuotes = false
        for (let i = 0; i < line.length; i += 1) {
          const char = line[i]
          if (char === '"') {
            if (inQuotes && line[i + 1] === '"') {
              current += '"'
              i += 1
            } else {
              inQuotes = !inQuotes
            }
          } else if (char === ',' && !inQuotes) {
            cells.push(current)
            current = ''
          } else {
            current += char
          }
        }
        cells.push(current)
        return cells
      })
  }

  it('北坡负实测误差导出无数值前缀，东台正实测误差保留数值，与台账一致', () => {
    const { content } = exportEntries('errorbudget')
    const grid = parseCsv(content)
    const header = grid[0]
    const measureIndex = header.indexOf('实测误差')
    const registerIndex = header.indexOf('登记编号')
    const north = grid.find((row) => row[registerIndex] === 'EB-00001')
    const east = grid.find((row) => row[registerIndex] === 'EB-00002')
    expect(north).toBeDefined()
    expect(east).toBeDefined()
    // 负号是数值的一部分，不得加前置单引号变成文本
    expect(north?.[measureIndex]).toBe('-0.021')
    expect(north?.[measureIndex].startsWith("'")).toBe(false)
    expect(east?.[measureIndex]).toBe('0.021')
    expect(east?.[measureIndex].startsWith("'")).toBe(false)
    // 导出值与台账存储值逐字一致
    for (const row of grid.slice(1)) {
      expect(row[measureIndex]).not.toMatch(/^'[-+]?\d/)
    }
  })

  it('公式注入字符仍加前置单引号，普通负值不再被误伤', () => {
    const values: Record<string, string> = {
      预算项目: '注入用例',
      容许误差: '0.020',
      实测误差: '=CMD|1',
      登记编号: 'EB-SEC',
      负责人: '安全',
      生效版本: 'v1',
      附注: '+1 与 @ 开头也要拦',
    }
    expect(createEntry('errorbudget', values).ok).toBe(true)
    const { content } = exportEntries('errorbudget')
    expect(content).toContain('"\'=CMD|1"')
    expect(content).not.toContain('"\'-')
    expect(content).toContain('"\'+1 与 @ 开头也要拦"')
  })

  it('2400 条误差预算清单完整导出，三次导出的中位耗时不超过 45ms', () => {
    // 不依赖 beforeEach 之后的状态：同进程别的测试文件可能重写过该模块。
    const base = resetRows('errorbudget') as EntryRow[]
    const startId = base.reduce((max, row) => Math.max(max, Number(row.id)), 0)
    const rows: EntryRow[] = [...base]
    // 补齐到 2400 条（种子已有若干条）
    const target = 2400
    let i = 0
    while (rows.length < target) {
      const seq = i + 1
      rows.push({
        id: startId + seq,
        status: '已确认',
        pending: false,
        abnormal: i % 2 === 0,
        预算项目: `压测测段${seq}`,
        容许误差: '0.020',
        实测误差: `${i % 2 === 0 ? '-' : ''}0.0${(i % 9) + 10}`,
        登记编号: `EB-P${String(seq).padStart(5, '0')}`,
        负责人: '压测',
        生效版本: 'v1',
        附注: '',
      })
      i += 1
    }
    expect(rows).toHaveLength(2400)
    saveRows('errorbudget', rows)

    const { content } = exportEntries('errorbudget')
    const lineCount = content.replace(/^﻿/, '').split('\n').filter(Boolean).length
    expect(lineCount).toBe(2401) // 表头 + 2400 条
    expect(rows.at(-1)?.登记编号).toBe('EB-P02395')
    expect(content).toContain('EB-P02395')

    // 「三次导出点击到下一次页面计时回调」的同步构建耗时，取中位数
    const timings: number[] = []
    for (let round = 0; round < 3; round += 1) {
      const begin = performance.now()
      exportEntries('errorbudget')
      timings.push(performance.now() - begin)
    }
    timings.sort((a, b) => a - b)
    expect(timings[1]).toBeLessThanOrEqual(45)
  })
})
