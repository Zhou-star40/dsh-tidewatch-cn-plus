import assert from 'node:assert/strict'
import test from 'node:test'

import {
  DEFAULT_PRICE_TABLE,
  WEEKEND_OFFPEAK_BOUNDARY,
  costOf,
  isPeakHour,
  peakPhaseAt,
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

test('weekends are entirely off-peak after the 2026-08-23 policy boundary', () => {
  assert.equal(WEEKEND_OFFPEAK_BOUNDARY, '2026-08-22T16:00:00Z')
  assert.equal(isPeakHour(Date.parse('2026-08-22T01:00:00Z')), true)  // 边界前的周六仍按旧规则
  assert.equal(isPeakHour(Date.parse('2026-08-23T01:00:00Z')), false) // 周日 09:00 北京
  assert.equal(isPeakHour(Date.parse('2026-08-24T01:00:00Z')), true)  // 周一 09:00 北京
  assert.equal(isPeakHour(Date.parse('2026-08-29T06:00:00Z')), false) // 周六 14:00 北京
})

test('Friday evening countdown skips the weekend and enters peak on Monday', () => {
  const phase = peakPhaseAt(Date.parse('2026-08-28T10:00:00Z')) // 周五 18:00 北京
  assert.equal(phase?.inPeak, false)
  assert.equal(phase?.nextIntoPeak, true)
  assert.equal(phase?.nextAtMs, Date.parse('2026-08-31T01:00:00Z')) // 周一 09:00 北京
})

test('vision experimental model uses the same prices as V4 Flash', () => {
  const flash = priceEntryFor('deepseek-v4-flash')
  const vision = priceEntryFor('deepseek-v4-flash-vision-exp')
  assert.equal(vision, DEFAULT_PRICE_TABLE.models['deepseek-v4-flash-vision-exp'])
  assert.notEqual(vision, flash)
  assert.deepEqual(vision.offPeak, flash.offPeak)
  assert.deepEqual(vision.peak, flash.peak)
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
