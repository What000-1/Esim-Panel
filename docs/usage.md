# eSIM Panel 使用指南

[返回 README](../README.md) · [Telegram 续期](#telegram-按钮续期) · [备份与恢复](#备份与恢复)

## 添加号码

1. 点击「添加号码」，按品牌或地区搜索。例如选择「英国 · giffgaff」会预填 180 天周期和保号要求。
2. 把开始日期设为上次实际充值、发短信或余额变动的日期。月租卡按实际账单日修正到期日。
3. 核对运营商规则后保存。没有固定周期的卡需手动填写，标为「无需保号」的卡不会触发提醒。

[电话卡预设](../shared/phone-cards.js)来自 BankNav 静态目录，规则以运营商最新说明为准。One NZ 的首次有效期为 4 年，后续充值按每年计算。

## 续期与提醒

| 操作 | 规则 |
| --- | --- |
| 基于到期日续延 | 从原到期日增加一个周期，保留剩余有效期。 |
| 基于今天续延 | 从当天增加一个周期，适合按实际保号日重新计算。 |
| 自动延期 | 到期或过期时从执行当天增加一个周期。只改日期，不产生实际充值或支出记录。 |
| 批量管理 | 先筛选号码，再勾选卡片。全选、批量续期和批量删除只影响当前列表。 |
| 提醒频率 | 默认提前 15 天。可选每天提醒，或在提醒窗口开始及窗口内剩余 7、3、1 天时提醒。提前天数设为 0 时从到期当天开始提醒。 |
| 到期与过期 | 到期当天提醒，过期后每 7 天提醒一次。归档、静音和无需保号的卡不发送提醒。 |

日期按北京时间计算。月、季度、年周期遇到不存在的日期时取当月最后一天。例如 1 月 31 日加一个月到平年 2 月 28 日，再加一个月到 3 月 28 日。

每个面板最多 500 张卡，每张卡保留最近 20 条续期记录。筛选只改变列表，顶部统计基于全部活跃卡片。

## Telegram 按钮续期

通过公网 HTTPS 地址登录，点击「启用 TG 按钮续期」。面板会将 `/api/telegram/webhook` 注册为机器人 Webhook。完成实际保号操作后，点击提醒消息下的「从到期日续期」或「从今天续期」。

| 命令 | 用途 |
| --- | --- |
| `/due` | 查看进入提醒窗口和已过期的卡片 |
| `/stats` | 查看统计 |
| `/list` | 列出活跃卡片 |
| `/search 关键词` | 按关键词查找卡片 |

- 续期、撤销、归档或修改号码、到期日、周期、费用、币种会使旧按钮失效。用 `/search 号码` 获取新按钮。
- 启用 Webhook 后，[getUpdates](https://core.telegram.org/bots/api#getupdates) 无法获取更新。更换机器人 Token 后，关闭再重新启用按钮续期。
- 使用群组 ID 时，群内成员能看到登录验证码，也能点击续期按钮。
- 修复推送配置后，可点击「重试失败提醒」。跨日的旧到期提醒会被跳过。

## 费用与汇率

新增或编辑卡片时可设置默认续期费用和币种。手动续期时修改本次金额或币种，面板按记录汇总支出。可按代码或名称搜索[币种目录](../shared/currencies.js)，也可输入自定义币种。

在「汇率设置」中补充人民币参考汇率。未填币种的费用归入「未知币种」，缺少汇率的金额仅显示原币种。

## 备份与恢复

1. 刷新列表，确认已加载最新记录。在「备份与恢复」中导出加密备份并妥善保存密码。
2. 恢复时选择备份文件并输入密码。**合并**会更新相同 ID 的卡片并追加新卡，**完全覆盖**会替换全部卡片。
3. 所有记录通过校验后才会写入。遇到版本冲突时，先刷新并核对当前数据。

备份在浏览器中加密和解密，兼容 `version: "1.0"`。备份密码不会发给服务端，恢复时解密后的卡片会通过站点 API 保存。旧版迁移产生的待修正记录下载文件为明文。

## 维护

- 验证码有效期 5 分钟，最多尝试 5 次。请求 IP 改变后需重新获取。会话最长 30 天，退出登录会注销当前会话。
- [定时任务](https://developers.cloudflare.com/workers/configuration/cron-triggers/)使用 `0 2 * * *`，每天 UTC 02:00 执行。每条通知片段最多尝试 5 次，投递记录保留 35 天。
- 保留 Worker 名称、`ESIM_STORE` 绑定、`EsimStore` 类和 `esim-panel-v2` 对象名。回退旧版前先导出最新备份，原 KV 不包含迁移后的变动。
- `npm test` 使用本地数据和模拟 Telegram 响应。`npm run check` 另做 Wrangler 发布预演，不上传代码。

<details>
<summary>主要卡片字段</summary>

| 字段               | 类型           | 说明                                                       |
| ------------------ | -------------- | ---------------------------------------------------------- |
| `id`               | string         | 新记录使用 UUID，兼容旧时间戳 ID                           |
| `name`             | string         | 必填名称                                                   |
| `brandId`          | string         | 选填的 BankNav 电话卡品牌                                  |
| `noRenewal`        | boolean        | 明确无需保号时为 true，不提醒、不续期                      |
| `number`、`remark` | string         | 选填号码和备注                                             |
| `startDate`        | string / null  | `YYYY-MM-DD`，旧记录可能缺失，新建必填                     |
| `expireDate`       | string / null  | 必须为真实日历日期，无需保号时为 null                      |
| `cycle`            | integer / null | 正整数周期，无需保号时为 null                              |
| `cycleUnit`        | string         | `day` / `month` / `quarter` / `year`                       |
| `renewCost`        | number / null  | 选填的单次保号费用                                         |
| `renewCurrency`    | string         | 默认保号费用币种，未指定时为空                             |
| `reminderDays`     | integer        | 默认为 15，可为 0                                          |
| `autoRenew`        | boolean        | 默认为 false                                               |
| `createdAt`        | string / null  | 新增时由服务端写入，旧时间戳 ID 可恢复，否则保留 null      |
| `renewalHistory`   | array          | 最近 20 条续期记录，包含时间、来源、方式、周期及新旧到期日 |

</details>

<details>
<summary>源码结构</summary>

| 路径                                         | 职责                                       |
| -------------------------------------------- | ------------------------------------------ |
| `web/index.html`、`web/styles.css`、`web/scenery.svg` | 页面、样式与玻璃背景               |
| `web/app.js`、`web/flags.js`                 | 页面交互、备份与国旗显示                   |
| `shared/phone-cards.js`                      | BankNav 电话卡品牌与保号规则静态目录       |
| `shared/currencies.js`                       | ISO 4217 币种代码静态目录                   |
| `shared/dates.js`、`shared/costs.js`          | 前后端共享的日期规则、分币种费用统计与人民币估算 |
| `worker/entry.js`                            | HTTP 入口、静态资源、同源规则与 Cron 入口  |
| `worker/store.js`                            | Durable Object、迁移、认证、事务与通知状态 |
| `worker/validation.js`、`worker/telegram.js` | 输入校验、消息投递与续期按钮               |
| `scripts/build.mjs`、`scripts/icons.mjs`      | 生成本地图标、CSS 与静态资源模块            |
| `tests/`                                     | 回归及 Workers 运行时测试                  |

</details>
