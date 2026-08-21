# Tidewatch 中文增强版

面向 DeepSeek Harness Web 的人民币峰谷价格与会话费用卡片。

![Tidewatch 中文增强版界面](./assets/tidewatch-cn-plus.png)

它会显示：

- 当前处于高峰或空闲时段，以及距下一时段的倒计时；
- `V4-Flash`、`V4-Pro` 当前/空闲/高峰三档人民币价格；
- 本次会话的输入、缓存、输出、推理 Token 与估算费用；
- 会话标题生成和 DeepSeek 联网搜索产生的辅助模型费用。

价格单位为人民币元 / 百万 tokens，采用 [DeepSeek 官方价格表](https://api-docs.deepseek.com/zh-cn/quick_start/pricing)：

| 模型 | 时段 | 缓存命中 | 缓存未命中 | 输出 |
|---|---:|---:|---:|---:|
| V4-Flash | 空闲 | ¥0.05 | ¥1.50 | ¥4.50 |
| V4-Flash | 高峰 | ¥0.10 | ¥3.00 | ¥9.00 |
| V4-Pro | 空闲 | ¥0.15 | ¥4.50 | ¥13.50 |
| V4-Pro | 高峰 | ¥0.30 | ¥9.00 | ¥27.00 |

高峰时段为北京时间 `09:00–12:00`、`14:00–18:00`，其余为空闲时段。

## 兼容性

- DeepSeek Harness：**仅验证 `0.1.0-rc.7`**
- Node.js：`>=20`

插件会覆盖 rc.7 内置的会话标题与 DeepSeek 搜索提供器，以记录真实 usage；因此没有把其他 DSH 版本标成兼容。

## 安装

先把本仓库上传至 GitHub，然后运行：

```sh
dsh plugin --profile web add https://github.com/Zhou-star40/dsh-tidewatch-cn-plus
```

安装完成后，由用户自己重启 `dsh web`。本仓库不包含自动重启脚本。

> 如果已经安装原版 `dsh-tidewatch`，应先移除原版，避免出现两张价格卡片。

## 一条命令为什么能完成安装

`package.json` 的 `dsh.bundle.patch` 指向 `cordis.patch.yml`。DSH 会把本插件追加到 Web profile 的 bundles。补丁先停用两个 rc.7 内置 provider，再插入兼容的增强 provider：

- `tidewatch-cn-plus`：注册费用投影和客户端价格卡片；
- `session-title-llm`：按原名称停用内置标题提供器；
- `tidewatch-title-provider`：启用本仓库的标题提供器并记录 usage；
- `web-search-deepseek`：按原名称停用内置搜索提供器；
- `tidewatch-search-deepseek`：启用本仓库的搜索提供器并记录 usage。

标题和搜索仍使用 DSH rc.7 已知的事件类型：

- `session/title-llm-request`
- `web/deepseek-search-llm-request`

usage 记录用 `recordKind: "usage"` 区分，不引入新的未知事件类型。

## 上传 GitHub 前

1. 把整个仓库目录上传，确保 `package.json` 位于仓库根目录。
2. 在 GitHub 仓库页面复制安装命令，在一台未安装本插件的 rc.7 环境测试。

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
- 插件不会读取或打包 API Key，搜索模块仍通过 DSH 的凭据服务取密钥。
- 移除插件后重启 DSH，内置标题和搜索 row 会由基础 bundle 恢复。

## License

MIT。第三方版权与改动来源见 `THIRD_PARTY_NOTICES.md` 和 `licenses/`。
