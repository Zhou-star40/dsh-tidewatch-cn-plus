# Tidewatch 中文增强版

面向 DeepSeek Harness Web 的人民币峰谷价格与会话费用卡片。

![Tidewatch 中文增强版界面](./assets/tidewatch-cn-plus.png)

它会显示：

- 当前处于高峰或空闲时段，以及距下一时段的倒计时；
- `V4-Flash`、`V4-Pro`、`V4-Flash Vision` 当前/空闲/高峰三档人民币价格；
- 启动时及每 15 分钟从 DeepSeek 官方价格页严格核验价格，也可手动刷新；
- 本次会话的输入、缓存、输出、推理 Token 与估算费用；
- 会话标题生成和 DeepSeek 联网搜索产生的辅助模型费用。
- 手动查询 DeepSeek API 账户余额（密钥只在宿主进程读取，不进入浏览器）。

卡片只统计当前会话。DeepSeek 开放平台的“消费金额”是所选日期和 API Key 的
全部请求汇总，两者统计范围不同，不能直接用金额是否相等来判断单价算法。

价格单位为人民币元 / 百万 tokens，采用 [DeepSeek 官方价格表](https://api-docs.deepseek.com/zh-cn/quick_start/pricing)：

| 模型 | 时段 | 缓存命中 | 缓存未命中 | 输出 |
|---|---:|---:|---:|---:|
| V4-Flash | 空闲 | ¥0.05 | ¥1.50 | ¥4.50 |
| V4-Flash | 高峰 | ¥0.10 | ¥3.00 | ¥9.00 |
| V4-Pro | 空闲 | ¥0.15 | ¥4.50 | ¥13.50 |
| V4-Pro | 高峰 | ¥0.30 | ¥9.00 | ¥27.00 |
| V4-Flash Vision | 空闲 | ¥0.05 | ¥1.50 | ¥4.50 |
| V4-Flash Vision | 高峰 | ¥0.10 | ¥3.00 | ¥9.00 |

自北京时间 `2026-08-23 00:00` 起，高峰时段仅为周一至周五的
`09:00–12:00`、`14:00–18:00`；工作日其余时间及周六、周日全天均为空闲时段。
插件保留政策边界，旧会话仍按调用发生时适用的规则估算。

官网刷新会更新卡片中的当前价格表。解析器要求三模型、两时段、三类 Token 的
18 个价格全部存在，并校验空闲价与高峰价关系；官网不可访问或页面结构变化时，
插件保留上次已验证价格并显示警告，不会猜测价格。由于官网当前页面不提供历史
价格变更的精确生效时间，历史会话费用继续使用版本化价格规则，避免把旧调用按
新价格追溯重算。

## 兼容性

- DeepSeek Harness：`>=0.1.0-rc.7 <0.2.0`（已在 `0.1.0-rc.7` 完整运行验证；
  已对 `0.1.1-rc.2` 做接口复核，等待安装后的运行验证）
- Node.js：`>=20`

插件兼容 `0.1.0-rc.7` 至 `0.2.0` 之前的 DSH 版本，并已针对当前
`0.1.1-rc.2` 的已知事件类型复核。它会覆盖内置的会话标题与 DeepSeek 搜索
提供器，以便额外记录真实 usage；跨出上述版本范围时不要强装。

## 安装

先把本仓库上传至 GitHub，然后运行：

```sh
dsh plugin --profile web add https://github.com/Zhou-star40/dsh-tidewatch-cn-plus
```

安装完成后，由用户自己重启 `dsh web`。本仓库不包含自动重启脚本。

> 如果已经安装原版 `dsh-tidewatch`，应先移除原版，避免出现两张价格卡片。

## 一条命令为什么能完成安装

`package.json` 的 `dsh.bundle.patch` 指向 `cordis.patch.yml`。DSH 会把本插件追加到 Web profile 的 bundles。补丁先停用两个内置 provider，再插入兼容的增强 provider：

- `tidewatch-cn-plus`：注册费用投影和客户端价格卡片；
- `session-title-llm`：按原名称停用内置标题提供器；
- `tidewatch-title-provider`：启用本仓库的标题提供器并记录 usage；
- `web-search-deepseek`：按原名称停用内置搜索提供器；
- `tidewatch-search-deepseek`：启用本仓库的搜索提供器并记录 usage。

标题和搜索仍使用上述兼容范围内 DSH 已知的事件类型：

- `session/title-llm-request`
- `web/deepseek-search-llm-request`

usage 记录用 `recordKind: "usage"` 区分，不引入新的未知事件类型。

## 上传 GitHub 前

1. 把整个仓库目录上传，确保 `package.json` 位于仓库根目录。
2. 在 GitHub 仓库页面复制安装命令，在一台未安装本插件的兼容 DSH 环境测试。

## 加入 DSH“社区插件”卡片

截图中的卡片由社区索引统一渲染，不是每个插件自己仿写一套设置界面。

本仓库已经提供 `community-entry.template.json`。替换用户名后，将该对象追加到：

`zhu1090093659/dsh-web-ui/packages/dsh-community-plugins/community.json`

然后向 [dsh-web-ui](https://github.com/zhu1090093659/dsh-web-ui) 提交 Pull Request。未填写 `npm` 字段时，卡片会自动显示仓库安装命令：

```sh
dsh plugin --profile web add https://github.com/Zhou-star40/dsh-tidewatch-cn-plus
```

## 本地验证

```sh
npm test
npm pack --dry-run
```

测试不会启动或重启 DSH。

## 风险与恢复

- 这是费用估算界面，平台账单仍是最终依据。
- DSH 版本不匹配时不要强装；标题/搜索 provider API 可能发生变化。
- 插件不会把 API Key 打包进仓库或传给浏览器；搜索与余额模块都只在宿主进程
  通过 DSH 的凭据服务读取密钥。
- 余额只在点击“查询余额”时访问 DeepSeek 官方 `/user/balance`；宿主仅向界面
  返回币种与余额数值，不返回 API Key。
- 价格核验只访问 DeepSeek 官方文档价格页，不携带 API Key；失败时沿用上次已
  验证价格。
- 移除插件后重启 DSH，内置标题和搜索 row 会由基础 bundle 恢复。

## License

MIT。第三方版权与改动来源见 `THIRD_PARTY_NOTICES.md` 和 `licenses/`。
