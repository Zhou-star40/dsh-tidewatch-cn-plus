import assert from 'node:assert/strict'
import test from 'node:test'

import {
  DEFAULT_PRICE_TABLE,
  costOf,
  isPeakHour,
  priceEntryFor,
  tierFor,
} from '../lib/pricing.js'

test('official CNY prices match the published table', () => {
  const flash = DEFAULT_PRICE_TABLE.models['deepseek-v4-flash']
  const pro = DEFAULT_PRICE_TABLE.models['deepseek-v4-pro']

  assert.deepEqual(flash.offPeak, { cacheHit: 0.05, cacheMiss: 1.5, output: 4.5 })
  assert.deepEqual(flash.peak, { cacheHit: 0.10, cacheMiss: 3.0, output: 9.0 })
  assert.deepEqual(pro.offPeak, { cacheHit: 0.15, cacheMiss: 4.5, output: 13.5 })
  assert.deepEqual(pro.peak, { cacheHit: 0.30, cacheMiss: 9.0, output: 27.0 })
})

test('Beijing peak windows use half-open boundaries', () => {
  assert.equal(isPeakHour(Date.parse('2026-08-21T01:00:00Z')), true)  // 09:00 Beijing
  assert.equal(isPeakHour(Date.parse('2026-08-21T04:00:00Z')), false) // 12:00 Beijing
  assert.equal(isPeakHour(Date.parse('2026-08-21T06:00:00Z')), true)  // 14:00 Beijing
  assert.equal(isPeakHour(Date.parse('2026-08-21T10:00:00Z')), false) // 18:00 Beijing
})

test('cost uses non-overlapping input and cache buckets', () => {
  const flash = priceEntryFor('DeepSeek-V4-Flash')
  const offPeakTime = Date.parse('2026-08-21T12:00:00Z')
  assert.deepEqual(tierFor(flash, offPeakTime), flash.offPeak)

  const cost = costOf({
    input: 1_000_000,
    cacheRead: 1_000_000,
    cacheWrite: 0,
    output: 1_000_000,
    reasoning: 0,
  }, flash, offPeakTime)

  assert.equal(cost, 1.5 + 0.05 + 4.5)
})
