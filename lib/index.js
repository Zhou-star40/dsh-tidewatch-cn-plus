/**
 * dsh-tidewatch-cn-plus 宿主插件。
 *
 * 职责只有一个：注册 `costUsage` 会话投影——从会话事件流（request/header、
 * assistant/chunk、assistant/message，以及标题/搜索辅助调用）收集每次模型
 * 调用的 usage 块，按事件时刻（event.time）用官方人民币峰谷两档价格逐次
 * 计费，产出 token 桶与人民币成本。前端经 useProjection('costUsageCnPlus') 读取。
 *
 * 投影工厂结构借鉴自 dsh-cost-meter（MIT License），按精简目标改写：
 * 无账本、无 RPC、无配置，峰谷恒启用（官方 2026-08-17 起两档方案已即时生效）。
 */

import { z } from 'zod'
import { costOf, priceEntryFor } from './pricing.js'

export const name = 'tidewatch-cn-plus'

const bucketSchema = z.object({
  input: z.number(),
  output: z.number(),
  cacheRead: z.number(),
  cacheWrite: z.number(),
  reasoning: z.number(),
  cost: z.number(),
})

const usageProjectionSchema = z.object({
  input: z.number(),
  output: z.number(),
  cacheRead: z.number(),
  cacheWrite: z.number(),
  reasoning: z.number(),
  cost: z.number(),
  mainCost: z.number(),
  auxCost: z.number(),
  mainCalls: z.number(),
  auxCalls: z.number(),
  auxRequests: z.number(),
  byModel: z.record(z.string(), bucketSchema),
})

/**
 * costUsage 会话投影工厂：闭包无状态（不依赖账本/配置），按事件时刻
 * (event.time) 用当时的价格档位逐次计费，保证会话徽章历史正确。
 */
function makeCostUsageProjection() {
  const zeroBuckets = () => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, cost: 0 })
  const harnessBuckets = usage => ({
    input: Math.max(0, Number(usage?.inputTokens) || 0),
    output: Math.max(0, Number(usage?.outputTokens) || 0),
    cacheRead: Math.max(0, Number(usage?.cacheReadTokens) || 0),
    cacheWrite: Math.max(0, Number(usage?.cacheWriteTokens) || 0),
    reasoning: Math.max(0, Number(usage?.reasoningTokens) || 0),
  })
  /** DeepSeek Anthropic 响应 usage → DSH 不重叠 token 桶。 */
  const anthropicBuckets = usage => {
    const cacheRead = Math.max(0, Number(usage?.cache_read_input_tokens
      ?? usage?.prompt_cache_hit_tokens
      ?? usage?.prompt_tokens_details?.cached_tokens) || 0)
    const cacheCreation = Math.max(0, Number(usage?.cache_creation_input_tokens) || 0)
    const promptTotal = Number(usage?.prompt_tokens)
    const explicitMiss = Number(usage?.prompt_cache_miss_tokens)
    let input
    if (Number.isFinite(explicitMiss)) input = Math.max(0, explicitMiss)
    else if (Number.isFinite(promptTotal)) input = Math.max(0, promptTotal - cacheRead)
    else input = Math.max(0, Number(usage?.input_tokens) || 0) + cacheCreation
    return {
      input,
      output: Math.max(0, Number(usage?.output_tokens ?? usage?.completion_tokens) || 0),
      cacheRead,
      // DeepSeek 只区分命中/未命中；Anthropic cache creation 计入未命中 input。
      cacheWrite: 0,
      reasoning: Math.max(0, Number(usage?.completion_tokens_details?.reasoning_tokens) || 0),
    }
  }
  return {
    key: 'costUsageCnPlus',
    schema: usageProjectionSchema,
    stateVersion: 3,
    init: () => ({
      provider: 'deepseek',
      model: 'default',
      totals: zeroBuckets(),
      byModel: {},
      mainCost: 0,
      auxCost: 0,
      mainCalls: 0,
      auxCalls: 0,
      auxRequests: 0,
      last: null,
    }),
    apply(state, event) {
      if (event.type === 'request/header') {
        const model = event.data?.header?.config?.model
        const provider = event.data?.header?.config?.provider
        const nextModel = typeof model === 'string' && model.length > 0 ? model : 'default'
        const nextProvider = typeof provider === 'string' && provider.length > 0 ? provider : 'deepseek'
        return nextModel === state.model && nextProvider === state.provider ? state : { ...state, model: nextModel, provider: nextProvider }
      }

      if ((event.type === 'session/title-llm-request' || event.type === 'web/deepseek-search-llm-request')
        && event.data?.recordKind !== 'usage') {
        return { ...state, auxRequests: state.auxRequests + 1 }
      }

      const atMs = Number.isFinite(Number(event.time)) && Number(event.time) > 0 ? Number(event.time) : Date.now()
      const addUsage = (model, buckets, kind, previous = null) => {
        const entry = priceEntryFor(model)
        const billed = costOf(buckets, entry, atMs)
        const totals = { ...state.totals }
        const byModel = { ...state.byModel }
        const shift = (shiftModel, bucket, cost, sign) => {
          totals.input += sign * bucket.input
          totals.output += sign * bucket.output
          totals.cacheRead += sign * bucket.cacheRead
          totals.cacheWrite += sign * bucket.cacheWrite
          totals.reasoning += sign * bucket.reasoning
          totals.cost += sign * cost
          const current = byModel[shiftModel] ?? zeroBuckets()
          byModel[shiftModel] = {
            input: current.input + sign * bucket.input,
            output: current.output + sign * bucket.output,
            cacheRead: current.cacheRead + sign * bucket.cacheRead,
            cacheWrite: current.cacheWrite + sign * bucket.cacheWrite,
            reasoning: current.reasoning + sign * bucket.reasoning,
            cost: current.cost + sign * cost,
          }
        }
        if (previous !== null) shift(previous.model, previous.buckets, previous.cost, -1)
        shift(model, buckets, billed, 1)
        if (kind === 'aux') {
          return {
            ...state,
            totals,
            byModel,
            auxCost: state.auxCost + billed,
            auxCalls: state.auxCalls + 1,
          }
        }
        return {
          ...state,
          totals,
          byModel,
          mainCost: state.mainCost + billed - (previous?.cost ?? 0),
          mainCalls: state.mainCalls + (previous === null ? 1 : 0),
        }
      }

      if (event.type === 'session/title-llm-request' && event.data?.recordKind === 'usage' && event.data?.usage !== undefined) {
        const model = event.data?.route?.model ?? 'deepseek-v4-flash'
        return addUsage(model, harnessBuckets(event.data.usage), 'aux')
      }
      if (event.type === 'web/deepseek-search-llm-request' && event.data?.recordKind === 'usage' && event.data?.usage !== undefined) {
        const model = event.data?.model ?? 'deepseek-v4-flash'
        return addUsage(model, anthropicBuckets(event.data.usage), 'aux')
      }

      let usage = null
      let turn = 0
      let step = 0
      if (event.type === 'assistant/chunk' && event.data?.chunk?.type === 'usage' && event.data.chunk.usage !== undefined) {
        usage = event.data.chunk.usage
        turn = event.data.turn
        step = event.data.step
      } else if (event.type === 'assistant/message' && event.data?.usage !== undefined) {
        usage = event.data.usage
        turn = event.data.turn
        step = event.data.step
      } else {
        return state
      }
      const buckets = harnessBuckets(usage)
      const key = `${turn}:${step}`
      const prev = state.last !== null && state.last.key === key ? state.last : null
      if (prev !== null && prev.provider === state.provider && prev.model === state.model
        && prev.buckets.input === buckets.input && prev.buckets.output === buckets.output
        && prev.buckets.cacheRead === buckets.cacheRead && prev.buckets.cacheWrite === buckets.cacheWrite
        && prev.buckets.reasoning === buckets.reasoning) {
        return state
      }
      // 同一 (turn, step) 的最终样本替换流式样本，先减后加，避免重复计数。
      const next = addUsage(state.model, buckets, 'main', prev)
      const billed = costOf(buckets, priceEntryFor(state.model), atMs)
      return { ...next, last: { key, model: state.model, buckets, cost: billed } }
    },
    view(state) {
      return {
        input: state.totals.input,
        output: state.totals.output,
        cacheRead: state.totals.cacheRead,
        cacheWrite: state.totals.cacheWrite,
        reasoning: state.totals.reasoning,
        cost: state.totals.cost,
        mainCost: state.mainCost,
        auxCost: state.auxCost,
        mainCalls: state.mainCalls,
        auxCalls: state.auxCalls,
        auxRequests: state.auxRequests,
        byModel: state.byModel,
      }
    },
  }
}

/**
 * 挂载：注册 costUsage 会话投影。无其他宿主职责。
 * @param ctx - 宿主插件上下文。
 */
export function apply(ctx) {
  console.log('[dsh-tidewatch-cn-plus] loaded (peak/off-peak tide card)')
  ctx.inject(['sessionProjections'], (projectionCtx) => {
    projectionCtx.sessionProjections.register(makeCostUsageProjection())
  })
}
