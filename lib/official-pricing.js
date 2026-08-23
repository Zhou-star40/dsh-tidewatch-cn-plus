/** DeepSeek 官方人民币价格页读取与严格解析。 */

export const DEEPSEEK_PRICING_URL = 'https://api-docs.deepseek.com/zh-cn/quick_start/pricing/'

const MODEL_IDS = [
  'deepseek-v4-flash',
  'deepseek-v4-pro',
  'deepseek-v4-flash-vision-exp',
]

function pageText(html) {
  return String(html ?? '')
    .replaceAll('\0', '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, value) => String.fromCodePoint(Number(value)))
    .replace(/\s+/g, ' ')
    .trim()
}

function tier(cacheHit, cacheMiss, output) {
  return { cacheHit, cacheMiss, output }
}

/**
 * 从官方服务端渲染 HTML 中提取三模型、两时段、三类 token 的 18 个价格。
 * 页面结构变化、模型缺失或峰/谷不再为 2 倍关系时直接失败，绝不猜价。
 */
export function parseOfficialPricingHtml(html, checkedAt = Date.now()) {
  const text = pageText(html)
  for (const model of MODEL_IDS) {
    if (!text.includes(model)) throw new Error(`官网价格页缺少模型：${model}`)
  }
  if (!text.includes('周一至周五')) throw new Error('官网价格页未识别到工作日峰谷规则')

  const start = text.indexOf('百万tokens输入')
  const end = text.indexOf('并发限制', start)
  if (start < 0 || end <= start) throw new Error('官网价格表范围无法识别')
  const prices = [...text.slice(start, end).matchAll(/(\d+(?:\.\d+)?)\s*元/g)]
    .map(match => Number(match[1]))
  if (prices.length !== 18 || prices.some(value => !Number.isFinite(value) || value <= 0)) {
    throw new Error(`官网价格表应含 18 个有效价格，实际识别 ${prices.length} 个`)
  }

  const [offHit, peakHit, offMiss, peakMiss, offOutput, peakOutput] = Array.from(
    { length: 6 },
    (_, row) => prices.slice(row * 3, row * 3 + 3),
  )
  for (let i = 0; i < MODEL_IDS.length; i += 1) {
    const pairs = [[offHit[i], peakHit[i]], [offMiss[i], peakMiss[i]], [offOutput[i], peakOutput[i]]]
    if (pairs.some(([offPeak, peak]) => Math.abs(peak - offPeak * 2) > 1e-9)) {
      throw new Error(`官网峰谷价格关系校验失败：${MODEL_IDS[i]}`)
    }
  }

  return {
    source: DEEPSEEK_PRICING_URL,
    checkedAt,
    prices: Object.fromEntries(MODEL_IDS.map((model, i) => [model, {
      offPeak: tier(offHit[i], offMiss[i], offOutput[i]),
      peak: tier(peakHit[i], peakMiss[i], peakOutput[i]),
    }])),
  }
}

export async function fetchOfficialPricing(fetchImpl = fetch) {
  const response = await fetchImpl(DEEPSEEK_PRICING_URL, {
    method: 'GET',
    headers: {
      accept: 'text/html;charset=UTF-8',
      'accept-encoding': 'gzip',
      'user-agent': 'dsh-tidewatch-cn-plus',
    },
    redirect: 'error',
  })
  if (!response.ok) throw new Error(`官网价格请求失败（HTTP ${response.status}）`)
  return parseOfficialPricingHtml(await response.text())
}
