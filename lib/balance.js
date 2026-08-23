/** DeepSeek 官方余额接口。固定域名，避免配置注入或意外把密钥发往第三方。 */
export const DEEPSEEK_BALANCE_URL = 'https://api.deepseek.com/user/balance'

const MONEY_PATTERN = /^\d+(?:\.\d+)?$/

function moneyString(value, field) {
  if (typeof value !== 'string' || !MONEY_PATTERN.test(value)) {
    throw new Error(`DeepSeek 余额响应字段 ${field} 无效`)
  }
  return value
}

/**
 * 校验并收窄 DeepSeek `/user/balance` 的响应。只保留界面需要的公开余额字段。
 * API Key、响应头和其他未知字段均不会跨越宿主 RPC 边界。
 */
export function parseBalanceResponse(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('DeepSeek 余额响应格式无效')
  }
  if (typeof value.is_available !== 'boolean' || !Array.isArray(value.balance_infos)) {
    throw new Error('DeepSeek 余额响应缺少必要字段')
  }
  const balances = value.balance_infos.map((item, index) => {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) {
      throw new Error(`DeepSeek 余额响应第 ${index + 1} 项无效`)
    }
    if (item.currency !== 'CNY' && item.currency !== 'USD') {
      throw new Error(`DeepSeek 余额响应第 ${index + 1} 项币种无效`)
    }
    return {
      currency: item.currency,
      totalBalance: moneyString(item.total_balance, 'total_balance'),
      grantedBalance: moneyString(item.granted_balance, 'granted_balance'),
      toppedUpBalance: moneyString(item.topped_up_balance, 'topped_up_balance'),
    }
  })
  return {
    available: value.is_available,
    balances,
    checkedAt: Date.now(),
  }
}

/**
 * 使用宿主侧 API Key 查询余额。`fetchImpl` 仅用于无网络单元测试。
 */
export async function fetchDeepSeekBalance(apiKey, fetchImpl = fetch, timeoutMs = 10_000) {
  if (typeof apiKey !== 'string' || apiKey.length === 0) {
    throw new Error('未配置 DEEPSEEK_API_KEY，无法查询余额')
  }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetchImpl(DEEPSEEK_BALANCE_URL, {
      method: 'GET',
      redirect: 'error',
      headers: {
        accept: 'application/json',
        authorization: `Bearer ${apiKey}`,
        'user-agent': 'dsh-tidewatch-cn-plus/1.4.12',
      },
      signal: controller.signal,
    })
    if (!response.ok) {
      if (response.status === 401) throw new Error('DeepSeek API Key 无效或已失效')
      throw new Error(`DeepSeek 余额查询失败（HTTP ${response.status}）`)
    }
    return parseBalanceResponse(await response.json())
  } catch (error) {
    if (controller.signal.aborted) throw new Error('DeepSeek 余额查询超时')
    throw error
  } finally {
    clearTimeout(timer)
  }
}
