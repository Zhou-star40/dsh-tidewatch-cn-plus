# Tidewatch 中文增强版

为 **DeepSeek Harness Web** 提供人民币峰谷价格、当前会话费用统计和 API 余额查询。

![Tidewatch 中文增强版界面](./assets/tidewatch-cn-plus.png)

## 主要功能

- 在页面顶部显示当前为高峰或空闲时段，以及距下一时段的倒计时；
- 查看 `V4-Flash`、`V4-Pro`、`V4-Flash Vision` 的当前、空闲和高峰价格；
- 启动时从 DeepSeek 官方价格页核验价格，之后每 15 分钟自动刷新；
- 手动点击“刷新官网价格”，立即重新核验价格；
- 统计当前会话的输入、缓存、输出、推理 Token 和估算费用；
- 统计会话标题生成、DeepSeek 联网搜索等辅助模型调用；
- 手动查询 DeepSeek API 余额。

> [!IMPORTANT]
> 插件显示的是**当前会话估算费用**。DeepSeek 开放平台显示的是所选日期和
> API Key 的汇总账单，两者统计范围不同。实际扣费以 DeepSeek 开放平台为准。

## 安装

要求：

- DeepSeek Harness：`>=0.1.0-rc.7 <0.2.0`
- Node.js：`>=20`

在终端运行：

```sh
dsh plugin --profile web add https://github.com/Zhou-star40/dsh-tidewatch-cn-plus
```

安装完成后，请**自行重启** `dsh web`，然后刷新 Harness 页面。

如果已经安装原版 `dsh-tidewatch`，建议先移除原版，避免页面同时出现两张价格卡片：

```sh
dsh plugin --profile web remove dsh-tidewatch
```

## 使用方法

插件加载后，页面顶部、`Session log` 左侧会出现价格状态按钮。

点击按钮可展开详情：

1. **当前时段 / 空闲时段 / 高峰时段**：切换查看不同档位价格；
2. **刷新官网价格**：立即从 DeepSeek 官方价格页重新核验；
3. **费用明细**：查看当前会话的主模型与辅助模型调用；
4. **查询余额**：按需请求 DeepSeek 官方余额接口。

余额查询不会自动执行，只有点击“查询余额”后才会请求官方接口。

## 当前价格与时段

价格单位为人民币元 / 百万 tokens，来源为
[DeepSeek 官方价格页](https://api-docs.deepseek.com/zh-cn/quick_start/pricing)：

| 模型 | 时段 | 缓存命中 | 缓存未命中 | 输出 |
|---|---:|---:|---:|---:|
| V4-Flash | 空闲 | ¥0.05 | ¥1.50 | ¥4.50 |
| V4-Flash | 高峰 | ¥0.10 | ¥3.00 | ¥9.00 |
| V4-Pro | 空闲 | ¥0.15 | ¥4.50 | ¥13.50 |
| V4-Pro | 高峰 | ¥0.30 | ¥9.00 | ¥27.00 |
| V4-Flash Vision | 空闲 | ¥0.05 | ¥1.50 | ¥4.50 |
| V4-Flash Vision | 高峰 | ¥0.10 | ¥3.00 | ¥9.00 |

北京时间周一至周五：

- `09:00–12:00`：高峰
- `12:00–14:00`：空闲
- `14:00–18:00`：高峰
- `18:00–次日 09:00`：空闲
- 周六、周日：全天空闲

插件从北京时间 `2026-08-23 00:00` 起应用周末全天空闲规则，并保留历史政策边界，
避免把旧会话全部按新规则追溯计算。

官网暂时不可访问或页面结构发生变化时，插件会保留上一次验证成功的价格并显示警告，
不会根据不完整内容猜测价格。

## 更新

重新运行安装命令即可获取仓库的最新版本：

```sh
dsh plugin --profile web add https://github.com/Zhou-star40/dsh-tidewatch-cn-plus
```

更新后请自行重启 `dsh web` 并刷新页面。

## 卸载

```sh
dsh plugin --profile web remove dsh-tidewatch-cn-plus
```

卸载后请自行重启 `dsh web`。插件停用的 Harness 内置标题与搜索组件会随基础配置恢复。

## 隐私与安全

- 仓库和安装包中不包含用户的 API Key；
- API Key 只由 DSH 宿主进程通过凭据服务读取，不会发送到浏览器；
- 查询余额时只访问 DeepSeek 官方接口 `https://api.deepseek.com/user/balance`；
- 价格刷新只访问 DeepSeek 官方文档价格页，不携带 API Key；
- 浏览器只接收余额币种和金额，不接收 API Key；
- 插件不会自动查询余额。

## 常见问题

### 安装后看不到按钮

确认安装命令执行成功，然后自行重启 `dsh web` 并刷新现有 Harness 页面。

### 页面出现两张价格卡片

通常是原版 `dsh-tidewatch` 和本插件同时启用。移除原版后重启 DSH。

### 旧会话显示的费用与新会话不同

插件会按照调用发生时适用的价格政策估算旧会话，不会把所有历史调用强制套用当前规则。

### 插件金额与开放平台不完全一致

插件只统计当前会话；开放平台可能汇总同一天、同一 API Key 下的多个会话和其他请求。
此外，开放平台账单可能有延迟。请始终以平台最终账单为准。

### 官网价格刷新失败

插件会继续使用上一次核验成功的价格。可稍后点击“刷新官网价格”重试；如果官方页面
结构已经调整，请在 GitHub 提交 Issue。

## 问题反馈

请前往 [GitHub Issues](https://github.com/Zhou-star40/dsh-tidewatch-cn-plus/issues)
提交问题，并附上：

- DSH 版本；
- Node.js 版本；
- 浏览器截图；
- 终端报错文本（请先删除 API Key、用户名和本机隐私路径）。

## License

MIT。第三方版权与改动来源见 [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)
和 [`licenses/`](./licenses/)。
