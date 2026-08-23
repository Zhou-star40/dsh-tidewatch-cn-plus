import assert from 'node:assert/strict'
import test from 'node:test'

import {
  DEEPSEEK_PRICING_URL,
  fetchOfficialPricing,
  parseOfficialPricingHtml,
} from '../lib/official-pricing.js'

const fixture = `
<table>
  <tr><td>模型</td><td>deepseek-v4-flash</td><td>deepseek-v4-pro</td><td>deepseek-v4-flash-vision-exp</td></tr>
  <tr><td>百万tokens输入（缓存命中）</td><td>空闲时段</td><td>0.05元</td><td>0.15元</td><td>0.05元</td></tr>
  <tr><td>高峰时段</td><td>0.10元</td><td>0.30元</td><td>0.10元</td></tr>
  <tr><td>百万tokens输入（缓存未命中）</td><td>空闲时段</td><td>1.5元</td><td>4.5元</td><td>1.5元</td></tr>
  <tr><td>高峰时段</td><td>3.0元</td><td>9.0元</td><td>3.0元</td></tr>
  <tr><td>百万tokens输出</td><td>空闲时段</td><td>4.5元</td><td>13.5元</td><td>4.5元</td></tr>
  <tr><td>高峰时段</td><td>9.0元</td><td>27.0元</td><td>9.0元</td></tr>
  <tr><td>并发限制</td></tr>
</table>
<p>高峰时段为北京时间周一至周五 9:00 - 12:00、14:00 - 18:00。</p>`

test('严格解析官网三模型人民币价格表', () => {
  const snapshot = parseOfficialPricingHtml(fixture, 123)
  assert.equal(snapshot.checkedAt, 123)
  assert.equal(snapshot.source, DEEPSEEK_PRICING_URL)
  assert.deepEqual(snapshot.prices['deepseek-v4-pro'], {
    offPeak: { cacheHit: 0.15, cacheMiss: 4.5, output: 13.5 },
    peak: { cacheHit: 0.30, cacheMiss: 9.0, output: 27.0 },
  })
  assert.deepEqual(snapshot.prices['deepseek-v4-flash-vision-exp'], {
    offPeak: { cacheHit: 0.05, cacheMiss: 1.5, output: 4.5 },
    peak: { cacheHit: 0.10, cacheMiss: 3.0, output: 9.0 },
  })
})

test('官网结构或规则不完整时拒绝猜价', () => {
  assert.throws(() => parseOfficialPricingHtml(fixture.replace('周一至周五', '每日')), /工作日峰谷规则/)
  assert.throws(() => parseOfficialPricingHtml(fixture.replace('27.0元', '26.0元')), /峰谷价格关系/)
})

test('官网请求只访问固定价格页', async () => {
  let observed
  const snapshot = await fetchOfficialPricing(async (url, options) => {
    observed = { url, options }
    return { ok: true, status: 200, async text() { return fixture } }
  })
  assert.equal(observed.url, DEEPSEEK_PRICING_URL)
  assert.equal(observed.options.redirect, 'error')
  assert.equal(snapshot.prices['deepseek-v4-flash'].offPeak.cacheHit, 0.05)
})
