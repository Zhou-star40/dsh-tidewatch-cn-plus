import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { DEEPSEEK_BALANCE_URL, fetchDeepSeekBalance, parseBalanceResponse } from '../lib/balance.js'

test('parseBalanceResponse 收窄官方余额字段', () => {
  const value = parseBalanceResponse({
    is_available: true,
    balance_infos: [{
      currency: 'CNY',
      total_balance: '44.05',
      granted_balance: '4.05',
      topped_up_balance: '40.00',
      ignored: '不会跨越 RPC',
    }],
    ignored: '不会跨越 RPC',
  })
  assert.equal(value.available, true)
  assert.deepEqual(value.balances, [{
    currency: 'CNY',
    totalBalance: '44.05',
    grantedBalance: '4.05',
    toppedUpBalance: '40.00',
  }])
  assert.ok(Number.isFinite(value.checkedAt))
  assert.equal('ignored' in value, false)
})

test('fetchDeepSeekBalance 只访问官方固定地址且不把密钥放进返回值', async () => {
  const secret = 'test-only-secret'
  let observed
  const result = await fetchDeepSeekBalance(secret, async (url, options) => {
    observed = { url, options }
    return {
      ok: true,
      status: 200,
      async json() {
        return {
          is_available: true,
          balance_infos: [{
            currency: 'CNY',
            total_balance: '1.00',
            granted_balance: '0.00',
            topped_up_balance: '1.00',
          }],
        }
      },
    }
  })
  assert.equal(observed.url, DEEPSEEK_BALANCE_URL)
  assert.equal(observed.options.redirect, 'error')
  assert.equal(observed.options.headers.authorization, `Bearer ${secret}`)
  assert.equal(JSON.stringify(result).includes(secret), false)
})

test('客户端用会话探针读取投影，并把可见卡片挂到根级 overlay', async () => {
  const source = await readFile(new URL('../lib/client.js', import.meta.url), 'utf8')
  assert.match(source, /function ProjectionProbe\(props\)/)
  assert.match(source, /function TideCard\(props\)/)
  assert.match(source, /props\.useProjection\('costUsageCnPlus'\)/)
  assert.match(source, /slots\.inject\('conversation\.input\.dock'/)
  assert.match(source, /slots\.inject\('shell\.overlay'/)
  assert.match(source, /projectionBridge\.subscribe\(setUsage\)/)
  assert.doesNotMatch(source, /useSessions/)
  assert.doesNotMatch(source, /new\s+(MutationObserver|ResizeObserver)\s*\(|requestAnimationFrame\s*\(/)
})

test('卡片固定在 Session log 左侧且面板向左展开', async () => {
  const source = await readFile(new URL('../lib/client.js', import.meta.url), 'utf8')
  assert.match(source, /\.tw-root\{[^}]*top:12px;right:154px;left:auto/)
  assert.match(source, /\.tw-chip\{[^}]*height:28px/)
  assert.match(source, /\.tw-panel\{[^}]*right:0;left:auto/)
  assert.doesNotMatch(source, /\.tw-root\{[^}]*left:270px/)
})

test('客户端先挂载余额贡献再按需取得命名空间，不形成启动依赖循环', async () => {
  const source = await readFile(new URL('../lib/client.js', import.meta.url), 'utf8')
  assert.match(source, /const inject = \['slots', 'remote'\]/)
  assert.doesNotMatch(source, /const inject = \[[^\]]*remote\.tidewatchBalance/)
  assert.match(source, /await remote\.\$mount\(CONTRIBUTION\)/)
  assert.match(source, /ctx\.get\('remote\.tidewatchBalance'\)/)
  assert.match(source, /balanceRemote\.query\(\)/)
  assert.match(source, /ctx\.get\('remote\.tidewatchOfficialPricing'\)/)
  assert.match(source, /pricingRemote\.query\(\)/)
  assert.match(source, /15 \* 60 \* 1000/)
})

test('宿主余额查询使用 DSH credentials 与官方启动环境读取器', async () => {
  const source = await readFile(new URL('../lib/index.js', import.meta.url), 'utf8')
  assert.match(source, /ctx\.get\('credentials'\)/)
  assert.match(source, /launchEnvironmentOf\(this\.ctx\)\.get\(ref\)\?\.value/)
  assert.doesNotMatch(source, /process\.env\[ref\]/)
})

test('会话费用投影声明 wire 视图，允许 DSH 同步到 Web 客户端', async () => {
  const source = await readFile(new URL('../lib/index.js', import.meta.url), 'utf8')
  assert.match(source, /makeCostUsageProjection\('costUsageCnPlusV2', 1\)/)
  assert.match(source, /makeCostUsageProjection\('costUsageCnPlus', 7\)/)
  assert.match(source, /stateSchema: usageProjectionStateSchema/)
  assert.match(source, /stateVersion,/)
  assert.match(source, /buckets: usageBucketSchema/)
  assert.match(source, /wire:\s*\{\s*viewSchema: usageProjectionSchema,/s)
  assert.doesNotMatch(source, /\n\s+schema: usageProjectionSchema,/)
})

test('客户端优先读取 V2 投影并兼容旧键', async () => {
  const source = await readFile(new URL('../lib/client.js', import.meta.url), 'utf8')
  assert.match(source, /useProjection\('costUsageCnPlusV2'\)/)
  assert.match(source, /useProjection\('costUsageCnPlus'\)/)
  assert.match(source, /const usage = usageV2 \?\? usageLegacy/)
})
