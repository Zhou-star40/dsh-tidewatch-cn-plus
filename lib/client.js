/**
 * dsh-tidewatch-cn-plus 浏览器端 bundle（单文件，经 __ModuleLoader__ 加载）。
 *
 * 提供一张「峰谷时刻」悬浮徽章：以纯 CSS fixed 固定在主内容区左上方，
 * 不监听聊天 DOM，不随流式内容移动。视觉为浮动胶囊风格。
 *
 *  - 折叠态：状态点（峰=橙红 / 谷=蓝绿）+ 当前档位 + 距下一阶段倒计时
 *    （小时:分钟，展开态提供秒级精度）+ 本次会话花费（¥，2 位小数）；
 *  - 展开态：官方峰谷时段表（北京时间）、空闲/高峰价格切换、Flash/Pro/
 *    Vision 完整价格表，以及当前模型和 Token 明细（输入/缓存/输出/推理）。
 *
 * 架构：会话作用域的 conversation.input.dock 只挂载无界面的 ProjectionProbe，
 * 负责读取 costUsageCnPlusV2；可见卡片挂在根级 shell.overlay，避免输入区
 * 父级层叠上下文遮住顶部按钮。卡片使用纯 CSS fixed 定位，不需要 DOM 观察器。
 *
 * 样式全部使用 --dsw-* 主题变量，跟随全局亮/暗主题。
 * 峰谷窗口/价格表常量与 lib/pricing.js 保持同步（含 2026-08-23 周末全天空闲规则）。
 */

window.__ModuleLoader__.load({
  id: 'dsh-tidewatch-cn-plus',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })

    const React = require('react')
    const { useState, useEffect, useRef } = React
    const el = React.createElement

    // ── 常量：官方峰谷窗口（UTC 小时，半开区间）与价格表（人民币/1M tokens）──

    const PEAK_WINDOWS = [
      { start: 1, end: 4 },
      { start: 6, end: 10 },
    ]

    const WEEKEND_OFFPEAK_BOUNDARY_MS = Date.parse('2026-08-22T16:00:00Z')
    const BEIJING_UTC_OFFSET_MS = 8 * 60 * 60 * 1000

    const BUILTIN_DISPLAY_PRICES = {
      'deepseek-v4-flash': {
        label: 'V4-Flash',
        offPeak: { cacheHit: 0.05, cacheMiss: 1.5, output: 4.5 },
        peak: { cacheHit: 0.10, cacheMiss: 3.0, output: 9.0 },
      },
      'deepseek-v4-pro': {
        label: 'V4-Pro',
        offPeak: { cacheHit: 0.15, cacheMiss: 4.5, output: 13.5 },
        peak: { cacheHit: 0.30, cacheMiss: 9.0, output: 27.0 },
      },
      'deepseek-v4-flash-vision-exp': {
        label: 'V4-Flash Vision',
        offPeak: { cacheHit: 0.05, cacheMiss: 1.5, output: 4.5 },
        peak: { cacheHit: 0.10, cacheMiss: 3.0, output: 9.0 },
      },
    }

    // 北京时间时段表（北京 = UTC+8，无夏令时）。
    const BEIJING_SLOTS = [
      { start: '09:00', end: '12:00', phase: 'peak', text: '高峰' },
      { start: '12:00', end: '14:00', phase: 'offpeak', text: '空闲' },
      { start: '14:00', end: '18:00', phase: 'peak', text: '高峰' },
      { start: '18:00', end: '次日 09:00', phase: 'offpeak', text: '空闲' },
    ]

    const EXPANDED_KEY = 'dsh-tidewatch-cn-plus:expanded'

    // ── 纯函数：峰谷判定 / 倒计时 / 格式化 ──────────────────────────────────

    function isWeekendOffPeak(atMs) {
      if (!Number.isFinite(atMs) || atMs < WEEKEND_OFFPEAK_BOUNDARY_MS) return false
      const beijingDay = new Date(atMs + BEIJING_UTC_OFFSET_MS).getUTCDay()
      return beijingDay === 0 || beijingDay === 6
    }

    function isPeakHourUTC(atMs) {
      if (!Number.isFinite(atMs) || isWeekendOffPeak(atMs)) return false
      const hour = new Date(atMs).getUTCHours()
      return PEAK_WINDOWS.some(w => hour >= w.start && hour < w.end)
    }

    /** 当前相位与下一次切换点（UTC）。 */
    function nextPhase(atMs) {
      const hourAt = (dayOffset, hour) => {
        const d = new Date(atMs)
        d.setUTCDate(d.getUTCDate() + dayOffset)
        d.setUTCHours(hour, 0, 0, 0)
        return d.getTime()
      }
      const candidates = new Set([WEEKEND_OFFPEAK_BOUNDARY_MS])
      for (let day = -8; day <= 8; day += 1) {
        for (const w of PEAK_WINDOWS) {
          candidates.add(hourAt(day, w.start))
          candidates.add(hourAt(w.end <= w.start ? day + 1 : day, w.end))
        }
      }
      const points = [...candidates]
        .filter(Number.isFinite)
        .sort((a, b) => a - b)
        .flatMap(at => {
          const before = isPeakHourUTC(at - 1)
          const after = isPeakHourUTC(at)
          return before === after ? [] : [{ at, intoPeak: after }]
        })
      const inPeak = isPeakHourUTC(atMs)
      let prev = null
      let next = null
      for (const p of points) {
        if (p.at <= atMs && (prev === null || p.at > prev.at)) prev = p
        if (p.at > atMs && (next === null || p.at < next.at)) next = p
      }
      if (prev === null || next === null) return null
      return { inPeak, nextAtMs: next.at, nextIntoPeak: next.intoPeak }
    }

    function fmtCountdown(ms) {
      const s = Math.max(0, Math.floor(ms / 1000))
      const h = Math.floor(s / 3600)
      const m = Math.floor((s % 3600) / 60)
      const sec = s % 60
      const p = n => String(n).padStart(2, '0')
      return p(h) + ':' + p(m) + ':' + p(sec)
    }

    /** 折叠态倒计时：小时:分钟（向上取整，避免每秒闪动；秒级精度在展开态提供）。 */
    function fmtCountdownShort(ms) {
      const total = Math.max(0, Math.ceil(ms / 1000))
      const h = Math.floor(total / 3600)
      const m = Math.ceil((total % 3600) / 60)
      return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0')
    }

    function fmtMoney(cny) {
      return '¥' + cny.toFixed(2)
    }

    function fmtTokens(n) {
      n = Math.max(0, Math.round(Number(n) || 0))
      if (n >= 1e6) return (n / 1e6).toFixed(2) + 'M'
      if (n >= 1e4) return (n / 1e3).toFixed(1) + 'K'
      if (n >= 1e3) return (n / 1e3).toFixed(2) + 'K'
      return String(n)
    }

    /** 模型名归一化匹配（与 lib/pricing.js 一致）。 */
    function priceEntryForModel(model) {
      const normalize = s => String(s ?? '').toLowerCase().replace(/[\s\-_.()（）]/g, '')
      const id = normalize(model)
      for (const key of Object.keys(BUILTIN_DISPLAY_PRICES)) {
        if (id.length > 0 && id === normalize(key)) return key
      }
      const keys = Object.keys(BUILTIN_DISPLAY_PRICES)
        .sort((a, b) => normalize(b).length - normalize(a).length)
      for (const key of keys) {
        if (id.includes(normalize(key))) return key
      }
      return 'deepseek-v4-flash'
    }

    function beijingSlotIndex(atMs) {
      if (isWeekendOffPeak(atMs)) return -1
      const h = (new Date(atMs).getUTCHours() + 8) % 24
      if (h >= 9 && h < 12) return 0
      if (h >= 12 && h < 14) return 1
      if (h >= 14 && h < 18) return 2
      return 3
    }

    // ── 样式（--dsw-* 主题变量，跟随亮/暗主题）─────────────────────────────

    const CSS_TAG_ID = 'dsh-tidewatch-cn-plus'
    const css = [
      '/* dsh-tidewatch-cn-plus: 峰谷时刻悬浮徽章 */',
      '.tw-root{position:fixed;z-index:1001;pointer-events:auto;top:12px;right:154px;left:auto}',
      '@media (max-width:760px){.tw-root{top:52px;right:16px;left:auto}}',
      '.tw-chip{display:inline-flex;align-items:center;gap:5px;height:28px;padding:0 12px;border-radius:999px;border:1px solid var(--dsw-alias-border-l2-darkmode-thin,var(--dsw-alias-border-l1,#444));background:var(--dsw-alias-button-floating-fill,var(--dsw-alias-bg-layer-2,#222));color:var(--dsw-alias-label-secondary,#8b8b8b);font-size:11px;line-height:28px;white-space:nowrap;cursor:pointer;user-select:none;box-sizing:border-box;box-shadow:var(--dsw-shadow-lv2,0 4px 12px rgba(0,0,0,.2));transition:background .15s ease,border-color .15s ease}',
      '.tw-chip:hover{background:var(--dsw-alias-button-floating-hover,var(--dsw-alias-bg-layer-2,#222));border-color:var(--dsw-alias-border-l3,#666)}',
      '.tw-dot{flex:none;width:9px;height:9px;border-radius:50%;box-shadow:0 0 0 4px color-mix(in srgb,currentColor 18%,transparent)}',
      '.tw-chip.peak .tw-dot{background:var(--dsw-alias-state-warn-primary,#f59e0b);color:var(--dsw-alias-state-warn-primary,#f59e0b)}',
      '.tw-chip.offpeak .tw-dot{background:var(--dsw-alias-state-success-primary,#10b981);color:var(--dsw-alias-state-success-primary,#10b981)}',
      '.tw-phase{font-weight:600;font-variant-numeric:tabular-nums}',
      '.tw-chip.peak .tw-phase{color:var(--dsw-alias-state-warn-primary,#f59e0b)}',
      '.tw-chip.offpeak .tw-phase{color:var(--dsw-alias-state-success-primary,#10b981)}',
      '.tw-countdown{font-variant-numeric:tabular-nums}',
      '.tw-sep{flex:none;width:1px;height:12px;background:var(--dsw-alias-border-l1,#444)}',
      '.tw-cost{font-weight:600;color:var(--dsw-alias-label-primary,#e8e8e8);font-variant-numeric:tabular-nums}',
      '.tw-panel{position:absolute;right:0;left:auto;top:calc(100% + 10px);z-index:1002;width:430px;max-width:calc(100vw - 32px);max-height:calc(100vh - 72px);overflow:auto;box-sizing:border-box;padding:12px 14px;border-radius:14px;border:1px solid var(--dsw-alias-border-l2,var(--dsw-alias-border-l1,#444));background:var(--dsw-alias-bg-overlay,var(--dsw-alias-bg-layer-2,#1f1f1f));box-shadow:var(--dsw-shadow-lv2,0 14px 36px rgba(0,0,0,.24));font-size:12px;color:var(--dsw-alias-label-primary,#e8e8e8);text-align:left;white-space:normal}',
      '.tw-panel-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px}',
      '.tw-panel-phase{display:inline-flex;align-items:center;gap:7px;font-size:14px;font-weight:700}',
      '.tw-panel-phase .tw-dot{width:10px;height:10px}',
      '.tw-panel-phase.peak{color:var(--dsw-alias-state-warn-primary,#f59e0b)}',
      '.tw-panel-phase.offpeak{color:var(--dsw-alias-state-success-primary,#10b981)}',
      '.tw-panel-countdown{font-size:12px;color:var(--dsw-alias-label-tertiary,#9b9b9b);font-variant-numeric:tabular-nums}',
      '.tw-h{font-size:11px;font-weight:600;letter-spacing:.3px;color:var(--dsw-alias-label-tertiary,#9b9b9b);margin:10px 0 6px}',
      '.tw-h:first-of-type{margin-top:0}',
      '.tw-slots{display:flex;flex-direction:column;gap:3px}',
      '.tw-slot{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:3px 8px;border-radius:7px;font-variant-numeric:tabular-nums}',
      '.tw-slot.now{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.1))}',
      '.tw-slot .tw-slot-time{color:var(--dsw-alias-label-secondary,#c5c5c5)}',
      '.tw-slot .tw-slot-tag{flex:none;min-width:30px;text-align:center;font-weight:600;border-radius:999px;padding:0 8px;font-size:11px;line-height:18px}',
      '.tw-slot .tw-slot-tag.peak{color:var(--dsw-alias-state-warn-primary,#f59e0b);background:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#f59e0b) 14%,transparent)}',
      '.tw-slot .tw-slot-tag.offpeak{color:var(--dsw-alias-state-success-primary,#10b981);background:color-mix(in srgb,var(--dsw-alias-state-success-primary,#10b981) 14%,transparent)}',
      '.tw-slot-now-tip{margin-left:6px;font-size:11px;color:var(--dsw-alias-label-tertiary,#9b9b9b)}',
      '.tw-price-tabs{display:flex;gap:4px;margin-bottom:7px;padding:3px;border-radius:9px;background:var(--dsw-alias-bg-layer-1,rgba(127,127,127,.08))}',
      '.tw-price-tab{flex:1;border:0;border-radius:7px;padding:4px 8px;background:transparent;color:var(--dsw-alias-label-secondary,#c5c5c5);font:inherit;font-size:11px;cursor:pointer}',
      '.tw-price-tab.active{background:var(--dsw-alias-button-floating-fill,var(--dsw-alias-bg-layer-2,#222));color:var(--dsw-alias-label-primary,#e8e8e8);font-weight:600;box-shadow:0 1px 4px rgba(0,0,0,.12)}',
      '.tw-price-table{display:grid;grid-template-columns:1.2fr repeat(3,1fr);overflow:hidden;border:1px solid var(--dsw-alias-border-l1,#444);border-radius:9px;font-variant-numeric:tabular-nums}',
      '.tw-price-cell{padding:5px 7px;border-right:1px solid var(--dsw-alias-border-l1,#444);border-bottom:1px solid var(--dsw-alias-border-l1,#444);text-align:right}',
      '.tw-price-cell:nth-child(4n){border-right:0}',
      '.tw-price-cell:nth-last-child(-n+4){border-bottom:0}',
      '.tw-price-head{font-size:10px;color:var(--dsw-alias-label-tertiary,#9b9b9b);background:var(--dsw-alias-bg-layer-1,rgba(127,127,127,.06))}',
      '.tw-price-model{text-align:left;font-weight:600;color:var(--dsw-alias-label-secondary,#c5c5c5)}',
      '.tw-price-model.current{color:var(--dsw-alias-state-business-primary,#4d9fff)}',
      '.tw-price-note{margin-top:5px;color:var(--dsw-alias-label-tertiary,#9b9b9b);font-size:10px;text-align:right}',
      '.tw-price-title-row{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:10px}',
      '.tw-price-title-row .tw-h{margin:0}',
      '.tw-price-refresh{border:1px solid var(--dsw-alias-border-l1,#444);border-radius:7px;padding:3px 8px;background:var(--dsw-alias-button-floating-fill,var(--dsw-alias-bg-layer-2,#222));color:var(--dsw-alias-label-secondary,#c5c5c5);font:inherit;font-size:10px;cursor:pointer}',
      '.tw-price-refresh:disabled{cursor:wait;opacity:.65}',
      '.tw-price-status{margin:5px 0 7px;color:var(--dsw-alias-label-tertiary,#9b9b9b);font-size:10px;line-height:1.4}',
      '.tw-price-status.error{color:var(--dsw-alias-state-warn-primary,#f59e0b)}',
      '.tw-tokens{display:grid;grid-template-columns:1fr 1fr;gap:3px 12px;font-variant-numeric:tabular-nums}',
      '.tw-token-row{display:flex;justify-content:space-between;gap:8px;padding:3px 8px}',
      '.tw-token-row .tw-token-label{color:var(--dsw-alias-label-secondary,#c5c5c5)}',
      '.tw-token-row .tw-token-val{color:var(--dsw-alias-label-primary,#e8e8e8);font-weight:600}',
      '.tw-cost-rows{display:flex;flex-direction:column;gap:4px;font-variant-numeric:tabular-nums}',
      '.tw-cost-row{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:3px 8px}',
      '.tw-cost-row-label{color:var(--dsw-alias-label-secondary,#c5c5c5)}',
      '.tw-cost-row-val{color:var(--dsw-alias-label-primary,#e8e8e8);font-weight:600}',
      '.tw-cost-warning{margin-top:5px;padding:6px 8px;border-radius:7px;color:var(--dsw-alias-state-warn-primary,#f59e0b);background:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#f59e0b) 10%,transparent);font-size:10px;line-height:1.45}',
      '.tw-total{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:10px;padding:8px 10px;border-radius:10px;background:var(--dsw-alias-bg-layer-1,transparent);border:1px solid var(--dsw-alias-border-l1,#444)}',
      '.tw-total-label{font-size:12px;color:var(--dsw-alias-label-secondary,#c5c5c5)}',
      '.tw-total-val{font-size:16px;font-weight:700;color:var(--dsw-alias-label-primary,#e8e8e8);font-variant-numeric:tabular-nums}',
      '.tw-empty-note{padding:3px 8px;color:var(--dsw-alias-label-tertiary,#9b9b9b)}',
      '.tw-balance-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:10px}',
      '.tw-balance-head .tw-h{margin:0}',
      '.tw-balance-button{border:1px solid var(--dsw-alias-border-l1,#444);border-radius:7px;padding:3px 9px;background:var(--dsw-alias-button-floating-fill,var(--dsw-alias-bg-layer-2,#222));color:var(--dsw-alias-label-primary,#e8e8e8);font:inherit;font-size:11px;cursor:pointer}',
      '.tw-balance-button:disabled{cursor:wait;opacity:.65}',
      '.tw-balance-grid{margin-top:6px;padding:7px 8px;border-radius:9px;background:var(--dsw-alias-bg-layer-1,rgba(127,127,127,.06));font-variant-numeric:tabular-nums}',
      '.tw-balance-row{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:2px 0}',
      '.tw-balance-muted{color:var(--dsw-alias-label-tertiary,#9b9b9b);font-size:10px}',
      '.tw-balance-error{margin-top:6px;padding:6px 8px;border-radius:7px;color:var(--dsw-alias-state-danger-primary,#ef4444);background:color-mix(in srgb,var(--dsw-alias-state-danger-primary,#ef4444) 10%,transparent);font-size:10px}',
    ].join('\n')

    if (typeof document !== 'undefined' && document.querySelector('style[data-plugin-css=' + JSON.stringify(CSS_TAG_ID) + ']') === null) {
      const tag = document.createElement('style')
      tag.setAttribute('data-plugin-css', CSS_TAG_ID)
      tag.textContent = css
      document.head.appendChild(tag)
    }

    // ── 当前会话投影 → 根级悬浮层的数据桥 ─────────────────────────────────

    const projectionBridge = {
      value: undefined,
      listeners: new Set(),
      set(value) {
        if (Object.is(this.value, value)) return
        this.value = value
        for (const listener of [...this.listeners]) listener(value)
      },
      subscribe(listener) {
        this.listeners.add(listener)
        return () => { this.listeners.delete(listener) }
      },
    }

    function ProjectionProbe(props) {
      const usageV2 = props.useProjection('costUsageCnPlusV2')
      const usageLegacy = props.useProjection('costUsageCnPlus')
      const usage = usageV2 ?? usageLegacy
      useEffect(() => {
        projectionBridge.set(usage)
        return () => {
          if (Object.is(projectionBridge.value, usage)) projectionBridge.set(undefined)
        }
      }, [usage])
      return null
    }

    // ── 根级悬浮徽章（shell.overlay，fixed 定位）───────────────────────────

    function TideCard(props) {
      const [usage, setUsage] = useState(projectionBridge.value)
      const [now, setNow] = useState(() => Date.now())
      const [expanded, setExpanded] = useState(() => {
        try { return localStorage.getItem(EXPANDED_KEY) === '1' } catch { return false }
      })
      const [pricePeriod, setPricePeriod] = useState('current')
      const [balance, setBalance] = useState({ status: 'idle', value: null, error: '' })
      const [officialPricing, setOfficialPricing] = useState({ status: 'idle', value: null, error: '' })
      const rootRef = useRef(null)

      useEffect(() => projectionBridge.subscribe(setUsage), [])
      useEffect(() => {
        const t = setInterval(() => setNow(Date.now()), expanded ? 1000 : 30000)
        return () => clearInterval(t)
      }, [expanded])
      useEffect(() => {
        if (typeof props.queryOfficialPricing !== 'function') return undefined
        let active = true
        const refresh = async () => {
          if (active) setOfficialPricing(current => ({ status: 'loading', value: current.value, error: '' }))
          try {
            const value = await props.queryOfficialPricing()
            if (active) setOfficialPricing({ status: 'ready', value, error: '' })
          } catch (error) {
            if (active) setOfficialPricing(current => ({
              status: 'error',
              value: current.value,
              error: error instanceof Error ? error.message : String(error),
            }))
          }
        }
        refresh()
        const timer = setInterval(refresh, 15 * 60 * 1000)
        return () => { active = false; clearInterval(timer) }
      }, [props.queryOfficialPricing])
      useEffect(() => {
        if (!expanded) return
        const onDown = e => {
          if (rootRef.current !== null && !rootRef.current.contains(e.target)) setExpanded(false)
        }
        document.addEventListener('mousedown', onDown)
        return () => document.removeEventListener('mousedown', onDown)
      }, [expanded])

      const phase = nextPhase(now)
      const weekendOffPeak = isWeekendOffPeak(now)
      const phaseText = phase !== null && phase.inPeak ? '高峰' : (weekendOffPeak ? '周末空闲' : '空闲')
      const countdown = phase === null ? 0 : Math.max(0, phase.nextAtMs - now)
      const nextLabel = phase === null ? '下一阶段' : (phase.nextIntoPeak ? '高峰' : '空闲')
      const costCny = Number(usage?.cost) || 0
      const mainCostCny = Number(usage?.mainCost ?? costCny) || 0
      const auxCostCny = Number(usage?.auxCost) || 0
      const mainCalls = Math.max(0, Number(usage?.mainCalls) || 0)
      const auxCalls = Math.max(0, Number(usage?.auxCalls) || 0)
      const auxRequests = Math.max(0, Number(usage?.auxRequests) || 0)
      const pendingAux = Math.max(0, auxRequests - auxCalls)
      const totalText = (pendingAux > 0 ? '≥' : '') + fmtMoney(costCny)

      const queryBalance = async () => {
        if (balance.status === 'loading' || typeof props.queryBalance !== 'function') return
        setBalance({ status: 'loading', value: balance.value, error: '' })
        try {
          const value = await props.queryBalance()
          setBalance({ status: 'ready', value, error: '' })
        } catch (error) {
          setBalance({ status: 'error', value: balance.value, error: error instanceof Error ? error.message : String(error) })
        }
      }

      const refreshOfficialPricing = async () => {
        if (officialPricing.status === 'loading' || typeof props.queryOfficialPricing !== 'function') return
        setOfficialPricing(current => ({ status: 'loading', value: current.value, error: '' }))
        try {
          const value = await props.queryOfficialPricing()
          setOfficialPricing({ status: 'ready', value, error: '' })
        } catch (error) {
          setOfficialPricing(current => ({
            status: 'error',
            value: current.value,
            error: error instanceof Error ? error.message : String(error),
          }))
        }
      }

      const toggle = () => {
        const v = !expanded
        setExpanded(v)
        try { localStorage.setItem(EXPANDED_KEY, v ? '1' : '0') } catch { /* ignore */ }
      }

      // 当前模型必须来自最近一次 request/header。旧版取 byModel 首键，会在会话
      // 中途切换模型后一直停留在第一个模型，导致 Vision 被误显示为普通 Flash。
      const modelKeys = usage?.byModel !== undefined ? Object.keys(usage.byModel) : []
      const currentModelId = typeof usage?.currentModel === 'string' && usage.currentModel.length > 0
        ? usage.currentModel
        : (modelKeys.length > 0 ? modelKeys[modelKeys.length - 1] : 'deepseek-v4-flash')
      const modelKey = priceEntryForModel(currentModelId)
      const displayPrices = Object.fromEntries(Object.entries(BUILTIN_DISPLAY_PRICES).map(([key, entry]) => [key, {
        ...entry,
        ...(officialPricing.value?.prices?.[key] ?? {}),
      }]))
      const currentModelLabel = displayPrices[modelKey]?.label ?? currentModelId
      const currentPeriod = (phase !== null && phase.inPeak) ? 'peak' : 'offPeak'
      const shownPeriod = pricePeriod === 'current' ? currentPeriod : pricePeriod
      const slotIdx = beijingSlotIndex(now)
      const input = Number(usage?.input) || 0
      const cache = (Number(usage?.cacheRead) || 0) + (Number(usage?.cacheWrite) || 0)
      const output = Number(usage?.output) || 0
      const reasoning = Number(usage?.reasoning) || 0

      return el('div', { ref: rootRef, className: 'tw-root' },
        el('button', {
          className: 'tw-chip ' + (phase !== null && phase.inPeak ? 'peak' : 'offpeak') + (expanded ? ' open' : ''),
          onClick: toggle,
          title: '点击展开 / 收起峰谷详情',
        },
          el('span', { className: 'tw-dot' }),
          el('span', { className: 'tw-phase' }, phaseText),
          el('span', { className: 'tw-countdown' }, '距' + nextLabel + ' ' + fmtCountdownShort(countdown)),
          el('span', { className: 'tw-sep' }),
          el('span', { className: 'tw-cost' }, totalText)),
        expanded ? el('div', { className: 'tw-panel' },
          // 头部：当前档位 + 倒计时
          el('div', { className: 'tw-panel-head' },
            el('span', { className: 'tw-panel-phase ' + (phase !== null && phase.inPeak ? 'peak' : 'offpeak') },
              el('span', { className: 'tw-dot' }),
              el('span', null, phase !== null && phase.inPeak ? '高峰时段进行中' : (weekendOffPeak ? '周末全天空闲' : '空闲时段进行中'))),
            el('span', { className: 'tw-panel-countdown' }, '距' + nextLabel + ' ' + fmtCountdown(countdown))),
          // 峰谷时段表（北京时间）
          el('div', { className: 'tw-h' }, '官方峰谷时段（北京时间，周一至周五）'),
          weekendOffPeak ? el('div', { className: 'tw-price-note' }, '今天是周末，全天按空闲时段价格计费') : null,
          el('div', { className: 'tw-slots' },
            BEIJING_SLOTS.map((slot, i) => el('div', {
              key: slot.start + slot.end,
              className: 'tw-slot' + (i === slotIdx ? ' now' : ''),
            },
              el('span', { className: 'tw-slot-time' }, slot.start + ' – ' + slot.end),
              el('span', null,
                i === slotIdx ? el('span', { className: 'tw-slot-now-tip' }, '现在') : null,
                el('span', { className: 'tw-slot-tag ' + slot.phase }, slot.text))))),
          // 不同时段价格：当前 / 空闲 / 高峰可切换，同时展示两个模型。
          el('div', { className: 'tw-price-title-row' },
            el('div', { className: 'tw-h' }, '模型价格（人民币元 / 百万 tokens）'),
            el('button', {
              type: 'button',
              className: 'tw-price-refresh',
              disabled: officialPricing.status === 'loading',
              onClick: refreshOfficialPricing,
            }, officialPricing.status === 'loading' ? '官网核验中…' : '刷新官网价格')),
          el('div', { className: 'tw-price-status' + (officialPricing.status === 'error' ? ' error' : '') },
            officialPricing.status === 'ready'
              ? '官网已核验 · ' + new Date(officialPricing.value.checkedAt).toLocaleTimeString() + ' · 每 15 分钟自动刷新'
              : officialPricing.status === 'error'
                ? '官网刷新失败，沿用上次已核验价格：' + officialPricing.error
                : '显示插件内置的最近已验证价格'),
          el('div', { className: 'tw-price-tabs' },
            [['current', '当前时段'], ['offPeak', '空闲时段'], ['peak', '高峰时段']].map(item =>
              el('button', {
                key: item[0],
                type: 'button',
                className: 'tw-price-tab' + (pricePeriod === item[0] ? ' active' : ''),
                onClick: () => setPricePeriod(item[0]),
              }, item[1]))),
          el('div', { className: 'tw-price-table' },
            el('div', { className: 'tw-price-cell tw-price-head tw-price-model' }, '模型'),
            el('div', { className: 'tw-price-cell tw-price-head' }, '缓存命中'),
            el('div', { className: 'tw-price-cell tw-price-head' }, '缓存未命中'),
            el('div', { className: 'tw-price-cell tw-price-head' }, '输出'),
            ...Object.entries(displayPrices).flatMap(([key, entry]) => {
              const shown = entry[shownPeriod]
              return [
                el('div', { key: key + '-model', className: 'tw-price-cell tw-price-model' + (key === modelKey ? ' current' : '') }, entry.label),
                el('div', { key: key + '-hit', className: 'tw-price-cell' }, '¥' + shown.cacheHit.toFixed(2)),
                el('div', { key: key + '-miss', className: 'tw-price-cell' }, '¥' + shown.cacheMiss.toFixed(2)),
                el('div', { key: key + '-out', className: 'tw-price-cell' }, '¥' + shown.output.toFixed(2)),
              ]
            })),
          el('div', { className: 'tw-price-note' }, shownPeriod === 'peak'
            ? '周一至周五 09:00–12:00、14:00–18:00'
            : '工作日高峰以外，以及周六、周日全天'),
          // Token 明细
          el('div', { className: 'tw-h' }, '本次会话 Token · 当前模型 ' + currentModelLabel),
          usage === undefined || ((input + cache + output + reasoning) === 0 && mainCalls + auxCalls === 0)
            ? el('div', { className: 'tw-empty-note' }, '会话尚无模型调用')
            : el('div', { className: 'tw-tokens' },
                el('div', { className: 'tw-token-row' },
                  el('span', { className: 'tw-token-label' }, '输入'),
                  el('span', { className: 'tw-token-val' }, fmtTokens(input))),
                el('div', { className: 'tw-token-row' },
                  el('span', { className: 'tw-token-label' }, '缓存(读+写)'),
                  el('span', { className: 'tw-token-val' }, fmtTokens(cache))),
                el('div', { className: 'tw-token-row' },
                  el('span', { className: 'tw-token-label' }, '输出'),
                  el('span', { className: 'tw-token-val' }, fmtTokens(output))),
                reasoning > 0 ? el('div', { className: 'tw-token-row' },
                  el('span', { className: 'tw-token-label' }, '推理'),
                  el('span', { className: 'tw-token-val' }, fmtTokens(reasoning))) : null),
          // 主模型与辅助调用费用拆分；旧会话没有辅助 usage 时明确标为下限。
          el('div', { className: 'tw-h' }, '费用明细'),
          el('div', { className: 'tw-cost-rows' },
            el('div', { className: 'tw-cost-row' },
              el('span', { className: 'tw-cost-row-label' }, '主模型调用 · ' + mainCalls + ' 次'),
              el('span', { className: 'tw-cost-row-val' }, fmtMoney(mainCostCny))),
            el('div', { className: 'tw-cost-row' },
              el('span', { className: 'tw-cost-row-label' }, '辅助调用 · ' + auxCalls + ' / ' + auxRequests + ' 次已记录'),
              el('span', { className: 'tw-cost-row-val' }, fmtMoney(auxCostCny)))),
          pendingAux > 0 ? el('div', { className: 'tw-cost-warning' },
            pendingAux + ' 次辅助调用发生在 usage 记录功能启用前，无法从旧日志精确补算；总额显示为已知下限。') : null,
          // 余额仅在用户点击时查询；API Key 留在宿主进程，不进入浏览器。
          el('div', { className: 'tw-balance-head' },
            el('div', { className: 'tw-h' }, 'DeepSeek API 余额'),
            el('button', {
              type: 'button',
              className: 'tw-balance-button',
              disabled: balance.status === 'loading',
              onClick: queryBalance,
            }, balance.status === 'loading' ? '查询中…' : (balance.value === null ? '查询余额' : '刷新'))),
          balance.value !== null ? el('div', { className: 'tw-balance-grid' },
            ...balance.value.balances.map(item => el('div', { key: item.currency },
              el('div', { className: 'tw-balance-row' },
                el('span', null, item.currency + ' 可用余额'),
                el('strong', null, item.currency === 'CNY' ? '¥' + item.totalBalance : '$' + item.totalBalance)),
              el('div', { className: 'tw-balance-row tw-balance-muted' },
                el('span', null, '充值 ' + item.toppedUpBalance),
                el('span', null, '赠送 ' + item.grantedBalance)))),
            el('div', { className: 'tw-balance-muted' },
              (balance.value.available ? '账户可用' : '余额不足') + ' · ' + new Date(balance.value.checkedAt).toLocaleTimeString())) : null,
          balance.status === 'error' ? el('div', { className: 'tw-balance-error' }, balance.error) : null,
          el('div', { className: 'tw-total' },
            el('span', { className: 'tw-total-label' }, '本次会话费用'),
            el('span', { className: 'tw-total-val' }, totalText)),
          el('div', { className: 'tw-price-note' }, '仅统计当前会话；开放平台显示所选日期与 API Key 的汇总账单'))
          : null)
    }

    // ── 插件主体 ────────────────────────────────────────────────────────────

    const balanceResultSchema = {
      parse(value) {
        if (value === null || typeof value !== 'object' || typeof value.available !== 'boolean'
          || !Array.isArray(value.balances) || !Number.isFinite(value.checkedAt)) {
          throw new TypeError('余额响应格式无效')
        }
        const balances = value.balances.map(item => {
          if (item === null || typeof item !== 'object' || (item.currency !== 'CNY' && item.currency !== 'USD')
            || typeof item.totalBalance !== 'string' || typeof item.grantedBalance !== 'string'
            || typeof item.toppedUpBalance !== 'string') throw new TypeError('余额明细格式无效')
          return {
            currency: item.currency,
            totalBalance: item.totalBalance,
            grantedBalance: item.grantedBalance,
            toppedUpBalance: item.toppedUpBalance,
          }
        })
        return { available: value.available, balances, checkedAt: value.checkedAt }
      },
    }
    const officialPricingResultSchema = {
      parse(value) {
        if (value === null || typeof value !== 'object' || typeof value.source !== 'string'
          || !Number.isFinite(value.checkedAt) || value.prices === null || typeof value.prices !== 'object') {
          throw new TypeError('官网价格响应格式无效')
        }
        const prices = {}
        for (const key of Object.keys(BUILTIN_DISPLAY_PRICES)) {
          const entry = value.prices[key]
          if (entry === null || typeof entry !== 'object') throw new TypeError('官网模型价格缺失：' + key)
          prices[key] = {}
          for (const period of ['offPeak', 'peak']) {
            const row = entry[period]
            if (row === null || typeof row !== 'object'
              || !Number.isFinite(row.cacheHit) || !Number.isFinite(row.cacheMiss) || !Number.isFinite(row.output)) {
              throw new TypeError('官网模型价格格式无效：' + key + '/' + period)
            }
            prices[key][period] = { cacheHit: row.cacheHit, cacheMiss: row.cacheMiss, output: row.output }
          }
        }
        return { source: value.source, checkedAt: value.checkedAt, prices }
      },
    }
    const CONTRIBUTION = {
      package: 'dsh-tidewatch-cn-plus',
      descriptors: [{
        id: 'dsh-tidewatch-cn-plus#tidewatchBalance/query',
        service: 'tidewatchBalance',
        namespace: 'tidewatchBalance',
        method: 'query',
        invocation: { kind: 'direct' },
        parameters: [],
        result: {
          mode: 'strict',
          typeSymbol: 'dsh-tidewatch-cn-plus#BalanceSnapshot',
          schema: balanceResultSchema,
        },
      }, {
        id: 'dsh-tidewatch-cn-plus#tidewatchOfficialPricing/query',
        service: 'tidewatchOfficialPricing',
        namespace: 'tidewatchOfficialPricing',
        method: 'query',
        invocation: { kind: 'direct' },
        parameters: [],
        result: {
          mode: 'strict',
          typeSymbol: 'dsh-tidewatch-cn-plus#OfficialPricingSnapshot',
          schema: officialPricingResultSchema,
        },
      }],
    }
    // tidewatchBalance 是本插件在 apply 内通过 remote.$mount 动态创建的服务。
    // 不能把它列为顶层前置依赖，否则 apply 尚未执行就会等待自己创建服务，
    // 形成启动死锁。挂载完成后通过 ctx.get 按需取得该命名空间。
    const inject = ['slots', 'remote']

    async function apply(ctx) {
      try {
        const remote = ctx.remote
        if (remote !== undefined && typeof remote.$mount === 'function') {
          const unmount = await remote.$mount(CONTRIBUTION)
          ctx.effect(() => () => { unmount() }, 'dsh-tidewatch-cn-plus: contribution unmount')
        }
      } catch (error) {
        console.warn('[dsh-tidewatch-cn-plus] contribution mount skipped:', error)
      }
      const slots = ctx.get('slots')
      if (slots === undefined) {
        console.warn('[dsh-tidewatch-cn-plus] slots unavailable, tide card not mounted')
        return
      }
      const queryBalance = async () => {
        const balanceRemote = ctx.get('remote.tidewatchBalance')
        if (balanceRemote === undefined || typeof balanceRemote.query !== 'function') {
          throw new Error('余额服务尚未就绪，请刷新页面后重试')
        }
        const result = await balanceRemote.query()
        if (!result.ok) throw new Error(result.error?.message ?? '余额查询失败')
        return result.value
      }
      const queryOfficialPricing = async () => {
        const pricingRemote = ctx.get('remote.tidewatchOfficialPricing')
        if (pricingRemote === undefined || typeof pricingRemote.query !== 'function') {
          throw new Error('官网价格服务尚未就绪')
        }
        const result = await pricingRemote.query()
        if (!result.ok) throw new Error(result.error?.message ?? '官网价格查询失败')
        return result.value
      }
      // 会话插槽只读取当前 session 投影；可见卡片必须进入根级 overlay，
      // 否则 input.dock 的父级层叠上下文会把顶部胶囊压在页面顶栏下面。
      slots.inject('conversation.input.dock', () => slots.register(
        {
          name: 'conversation.input.dock',
          id: 'dsh-tidewatch-cn-plus-projection-probe',
          order: 1000,
        },
        ProjectionProbe,
      ))
      slots.inject('shell.overlay', () => slots.register(
        {
          name: 'shell.overlay',
          id: 'dsh-tidewatch-cn-plus',
          order: 1000,
          inject: () => ({ queryBalance, queryOfficialPricing }),
        },
        TideCard,
      ))
    }

    exports.apply = apply
    exports.inject = inject
    return module.exports
  },
})
