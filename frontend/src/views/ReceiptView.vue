<template>
  <section class="page" data-module="receipt">
    <header class="page-head">
      <div>
        <h2>平差计算原单</h2>
        <p class="page-desc">
          计算组按真正收到的测次、观测单位与异常结论接件，核对结果同步到平差计算台账；
          来件原文（含历史清单的前置单引号与「原实测」字样）原样留存。
        </p>
      </div>
      <div class="page-actions">
        <button class="btn primary" data-testid="open-intake" type="button" @click="openIntake">
          登记接件
        </button>
      </div>
    </header>

    <div class="stat-row">
      <article class="stat-card">
        <span class="stat-label">原单总数</span>
        <strong class="stat-value">{{ receipts.length }}</strong>
      </article>
      <article class="stat-card">
        <span class="stat-label">已核验</span>
        <strong class="stat-value">{{ receipts.filter((r) => r.核验状态 === '已核验').length }}</strong>
      </article>
      <article class="stat-card">
        <span class="stat-label">待补核</span>
        <strong class="stat-value">{{ receipts.filter((r) => r.核验状态 === '待核验').length }}</strong>
      </article>
      <article class="stat-card">
        <span class="stat-label">异常结论</span>
        <strong class="stat-value">{{ receipts.filter((r) => r.检查结论 === '异常').length }}</strong>
      </article>
    </div>

    <form class="filter-bar" @submit.prevent="reload">
      <label class="filter-item">
        <span>登记编号</span>
        <input v-model="registerNo" data-testid="filter-register" placeholder="如 AD-N17" />
      </label>
      <button class="btn primary" data-testid="inspect" type="submit">核查登记编号</button>
      <button class="btn ghost" type="button" @click="clearInspect">清空</button>
    </form>

    <div v-if="detail" data-testid="register-detail">
      <h3>登记编号 {{ detail.registerNo }}（平差状态：{{ detail.status }}）</h3>
      <div v-for="basis in detail.bases" :key="`${basis.登记编号}-${basis.测段}`" class="basis-card">
        <dl class="dag-detail">
          <dt>测段</dt><dd>{{ basis.测段 }}</dd>
          <dt>本次采用测次</dt><dd>{{ basis.采用测次 }}（原单 {{ basis.采用原单编号 }}）</dd>
          <dt>采用实测误差</dt>
          <dd :data-testid="`measure-${basis.测段}`">{{ basis.采用实测误差 }}</dd>
          <dt>容许误差</dt><dd>{{ basis.容许误差 }}</dd>
          <dt>是否超限</dt>
          <dd :data-testid="`overlimit-${basis.测段}`">
            <strong :class="basis.超限 ? 'error-text' : ''">{{ basis.超限 ? '超限' : '未超限' }}</strong>
          </dd>
          <dt>办结状态</dt><dd>{{ basis.已办结 ? '已办结（依据冻结）' : '未办结（签认前可替换重算）' }}</dd>
          <dt>备选原单</dt><dd>{{ basis.备选原单.join('、') || '—' }}</dd>
          <dt>待补核来件</dt>
          <dd :data-testid="`pending-${basis.测段}`">
            <span v-if="!basis.待补核.length">无，两张来件均已核验</span>
            <span v-else>{{ basis.待补核.map((r) => r.原单编号).join('、') }} 仍需补核</span>
          </dd>
        </dl>
        <div class="table-scroll">
          <table class="data-table">
            <thead>
              <tr><th>原单编号</th><th>测次</th><th>观测单位</th><th>来件原文（原实测）</th><th>归一化实测误差</th><th>检查结论</th><th>核验状态</th><th>操作</th></tr>
            </thead>
            <tbody>
              <tr v-for="receipt in basis.全部原单" :key="receipt.id" :data-testid="`receipt-row-${receipt.id}`">
                <td>{{ receipt.原单编号 }}</td>
                <td>{{ receipt.测次 }}</td>
                <td>{{ receipt.观测单位 }}</td>
                <td>{{ receipt.原始实测误差 }}</td>
                <td>{{ receipt.实测误差 }}</td>
                <td>{{ receipt.检查结论 }}</td>
                <td>{{ receipt.核验状态 }}</td>
                <td class="row-actions">
                  <button
                    v-if="receipt.原单编号 !== basis.采用原单编号"
                    class="link"
                    type="button"
                    :data-testid="`adopt-${receipt.id}`"
                    :disabled="basis.已办结 || receipt.核验状态 !== '已核验'"
                    @click="adopt(basis.测段, receipt.原单编号)"
                  >
                    替换本段依据并重算
                  </button>
                  <span v-else class="muted-text">当前采用</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <details class="history-box">
          <summary>依据流转痕迹（{{ basis.依据历史.length }} 条）</summary>
          <ol class="history-list">
            <li v-for="(item, index) in basis.依据历史" :key="index">
              {{ item.替换时间 }}｜{{ item.原单编号 }}（{{ item.测次 }}）实测 {{ item.实测误差 }}，
              容许 {{ item.容许误差 }}｜{{ item.备注 }}
            </li>
          </ol>
        </details>
      </div>
    </div>
    <p v-else class="page-desc">输入登记编号（如 AD-N17）可核查本次平差采用的测次与超限结论。</p>

    <h3>原单台账</h3>
    <div class="table-scroll">
      <table class="data-table">
        <thead>
          <tr>
            <th v-for="field in receiptFields" :key="field">{{ field }}</th>
            <th>接件批次</th><th>状态</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in filteredReceipts" :key="row.id" :data-testid="`ledger-row-${row.id}`">
            <td v-for="field in receiptFields" :key="field">{{ row[field] ?? '—' }}</td>
            <td>{{ row.接件批次 }}</td>
            <td>{{ row.状态 }}</td>
          </tr>
          <tr v-if="!filteredReceipts.length">
            <td :colspan="receiptFields.length + 2" class="empty-state">暂无原单来件</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div v-if="showIntake" class="modal-backdrop" data-testid="intake-modal">
      <form class="modal" @submit.prevent="submitIntake">
        <h3>登记接件（可同批多份）</h3>
        <p class="page-desc">每行一份原单；同登记编号、同测段、同测次只计一次。</p>
        <div v-for="(form, index) in intakeForms" :key="index" class="intake-row">
          <label class="create-field"><span>原单编号</span><input v-model="form.原单编号" required /></label>
          <label class="create-field"><span>登记编号</span><input v-model="form.登记编号" required /></label>
          <label class="create-field"><span>测段</span><input v-model="form.测段" required /></label>
          <label class="create-field"><span>测次</span><input v-model="form.测次" required /></label>
          <label class="create-field"><span>观测单位</span><input v-model="form.观测单位" required /></label>
          <label class="create-field">
            <span>原始实测误差（原文照录）</span>
            <input v-model="form.原始实测误差" data-testid="intake-measure" required />
          </label>
          <label class="create-field"><span>容许误差</span><input v-model="form.容许误差" required /></label>
          <label class="create-field">
            <span>检查结论</span>
            <select v-model="form.检查结论"><option value="正常">正常</option><option value="异常">异常</option></select>
          </label>
          <label class="create-field"><span>核验状态</span>
            <select v-model="form.核验状态"><option value="已核验">已核验</option><option value="待核验">待核验</option></select>
          </label>
          <label class="create-field"><span>备注</span><input v-model="form.备注" /></label>
          <label class="create-field"><span>接件批次</span><input v-model="form.接件批次" /></label>
          <button v-if="intakeForms.length > 1" class="btn ghost" type="button" @click="removeForm(index)">移除</button>
        </div>
        <div class="page-actions">
          <button class="btn" type="button" @click="addForm">再加一份</button>
          <button class="btn" type="button" @click="showIntake = false">取消</button>
          <button class="btn primary" data-testid="submit-intake" type="submit">确认接件</button>
        </div>
      </form>
    </div>

    <footer class="page-foot">
      <span>共 {{ filteredReceipts.length }} 份原单</span>
      <span v-if="message" class="error-text">{{ message }}</span>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'

import {
  adoptReceipt,
  inspectRegister,
  intakeReceipts,
  listReceipts,
  type IntakeResult,
  type RegisterDetail,
} from '@/api/local-service'
import { RECEIPT_FIELDS, type ReceiptInput } from '@/domain/receipt'
import type { ReceiptRow } from '@/data/types'

const receiptFields = [...RECEIPT_FIELDS]
const receipts = ref<ReceiptRow[]>([])
const registerNo = ref('AD-N17')
const detail = ref<RegisterDetail | undefined>()
const showIntake = ref(false)
const message = ref('')

const emptyForm = (): ReceiptInput => ({
  原单编号: '',
  登记编号: registerNo.value || 'AD-N17',
  测段: '',
  测次: '',
  观测单位: '',
  原始实测误差: '',
  容许误差: '',
  检查结论: '正常',
  核验状态: '已核验',
  备注: '',
  接件批次: '',
})
const intakeForms = ref<ReceiptInput[]>([emptyForm()])

const filteredReceipts = computed(() =>
  registerNo.value.trim()
    ? receipts.value.filter((row) => row.登记编号.includes(registerNo.value.trim()))
    : receipts.value,
)

function reload() {
  receipts.value = listReceipts()
  if (registerNo.value.trim()) {
    detail.value = inspectRegister(registerNo.value.trim())
    if (!detail.value) message.value = `没有查到登记编号 ${registerNo.value}`
    else message.value = ''
  } else {
    detail.value = undefined
  }
}

function clearInspect() {
  registerNo.value = ''
  detail.value = undefined
  message.value = ''
  reload()
}

function openIntake() {
  intakeForms.value = [emptyForm()]
  message.value = ''
  showIntake.value = true
}
function addForm() {
  intakeForms.value.push(emptyForm())
}
function removeForm(index: number) {
  intakeForms.value.splice(index, 1)
}

function submitIntake() {
  const result: IntakeResult = intakeReceipts(intakeForms.value)
  message.value = result.message + (result.skipped.length ? `；${result.skipped.map((s) => s.reason).join('；')}` : '')
  showIntake.value = false
  reload()
}

function adopt(segment: string, receiptNo: string) {
  const result = adoptReceipt(registerNo.value.trim(), segment, receiptNo)
  message.value = result.message
  reload()
}

onMounted(reload)
</script>

<style scoped>
.basis-card {
  background: #fff;
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 14px;
  margin-bottom: 16px;
}
.muted-text { color: var(--muted); font-size: 12px; }
.history-box { margin-top: 10px; font-size: 12px; color: var(--muted); }
.history-list { margin: 8px 0 0; padding-left: 18px; line-height: 1.8; }
.intake-row {
  border: 1px dashed var(--border);
  border-radius: 8px;
  padding: 10px;
  margin-bottom: 10px;
}
select {
  width: 100%;
  border: 1px solid #9eafa4;
  border-radius: 6px;
  padding: 8px;
  font: inherit;
}
</style>
