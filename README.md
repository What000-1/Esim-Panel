# eSIM Panel

[**简体中文**](#简体中文)　·　[**English**](#english)　·　[**日本語**](#日本語)

Cloudflare Workers · SQLite Durable Objects · Telegram

---

## 简体中文

**eSIM 保号看板**把 eSIM 和实体 SIM 的到期日放在一起管理。通过 Telegram 验证码登录，在聊天中收到提醒；完成充值或发短信后，可以直接在提醒消息里登记续期。项目基于 [Number-preservation](https://github.com/GeniusZeroTwo/Number-preservation) 改进。

[全新安装](#全新安装) · [旧版升级](#从旧版升级) · [Telegram 续期](#telegram-按钮续期) · [备份与恢复](#备份与数据模型) · [本地开发](#本地开发与检查)

> [!IMPORTANT]
> **从旧版升级：首次部署前必须绑定原来的 `ESIM_DB` KV namespace。** 新版会一次性迁移卡片到 Durable Object，之后不再向 KV 写入卡片。请先导出备份，保留原 KV，升级后重新登录。不要在旧站点仍持续写入时切换版本。

### 功能与约定

| 用途 | 看板能做什么 |
| --- | --- |
| 录入卡片 | 从 BankNav 的 98 种电话卡预设中选择，自动填写保号操作、周期和初始到期日；所有预填值都可修改。 |
| 查找与管理 | 按名称、号码、账号、标签或备注搜索，按状态或标签筛选。可批量续期、删除，也可合并或覆盖导入加密备份。 |
| 设置提醒 | 默认提前 15 天，可设为 0–3650 天。在「通知与测试」中选择每天提醒，或只在窗口开始及窗口内的剩余 7、3、1 天提醒。到期当天仍会提醒，过期后每 7 天一次；设为 0 不会提前提醒。 |
| 登记续期 | 周期支持天、月、季度和年。每次可从原到期日或今天起算，也可直接点 [Telegram 消息里的按钮](#telegram-按钮续期)。每张卡保留最近 20 条记录，含时间、来源、计算方式和新旧到期日。 |
| 核对支出 | 按每次续期记录的币种汇总；未填币种的费用单列为「未知币种」，不折算人民币。自动延期不计入支出。 |

**费用币种：** 新增或编辑卡片时可选择默认币种；手动续期也可只修改本次币种。下拉列表收录了 [SIX ISO 4217 清单](https://www.six-group.com/en/products-services/financial-information/market-reference-data/data-standards.html)在 2026-09-17 快照中的 176 个代码，不含测试代码 `XTS` 和无币种代码 `XXX`。可按名称或代码搜索，也可输入自定义币种。没有参考汇率时仍按原币种统计；如需折算人民币，可在「汇率设置」中添加汇率。

**自动延期只修改看板日期，不会替你充值或发送保号短信。** 到期或过期时，以执行当天为基准增加一个周期。

日期一律按北京时间计算。月、季度、年周期遇到不存在的日期会取月末：`2026-01-31 + 1 月 = 2026-02-28`，下次从 2 月 28 日算起，不再回到 31 日。

每个面板最多 500 张卡；周期为 1–36500 的整数。名称、号码、备注上限分别为 100、50、500 字。筛选不影响总览统计；按添加时间排序使用 `createdAt`，无可靠时间的旧 UUID 记录排在末尾并保留相对顺序。

### 按品牌新增电话卡

1. 点击「添加号码」，在搜索框输入品牌或地区，也可在「海外电话卡」中按地区选择。例如选「英国 · giffgaff」，表单会填入 180 天周期和余额变动的保号要求。
2. 将「开始日期」设为上次实际充值、发短信或余额变动的日期，并核对计算出的到期日。月租卡请按实际账单日修正到期日。
3. 点开表单中的 BankNav 来源链接核对规则，必要时修改周期、保号要求或到期日，然后保存。BankNav 未注明固定周期的品牌需要自行填写周期；选择明确「无需保号」的品牌时，可直接保存且不会产生保号提醒。

[预设目录](shared/phone-cards.js)是 2026-09-26 的静态快照，不含「平台卡」和实体 eSIM 写卡工具；跨地区重复的卡只保留一项。One NZ 的预设区分初次有效期（4 年）和后续充值周期（每年）。运营商规则可能调整，预设不等于实时条款。

### Telegram 按钮续期

完成充值或发短信等保号操作后，可以直接在 Telegram 提醒消息里续期，不必再打开面板。

1. 部署完成并设置好 `TG_BOT_TOKEN`、`TG_CHAT_ID` 后，登录面板，点击状态栏中的「启用 TG 按钮续期」。面板会在本站的 `/api/telegram/webhook` 注册 HTTPS Webhook，接收按钮回调和机器人命令。
2. 之后发出的「保号提醒」「今天到期」「已过期」消息下会带两个按钮，含义与面板中的续期方式相同：「从到期日续期」为原到期日 + 周期，「从今天续期」为今天 + 周期。
3. 点击后机器人会弹出新到期日，并在原消息末尾注明续期结果、移除按钮；面板的续期记录来源显示为「TG 按钮续期」。

在指定会话中发送 `/due` 查看即将到期及已过期的卡片，`/stats` 查看统计，`/list` 列出活跃卡片，或用 `/search 关键词` 查找卡片。

说明：

- 续期按钮绑定发送时的卡片状态。卡片已续期（即使到期日没有变化）、撤销续期、调整到期日或归档后，旧按钮不会再次续期。
- Webhook 请求以由机器人 Token 派生的 `secret_token` 校验，并且只接受来自 `TG_CHAT_ID` 会话的按钮；`TG_CHAT_ID` 为群组时，群内任何成员都能点击。
- 自动延期的结果消息不带按钮，卡片已被看板自动延期。
- 启用 Webhook 后，Telegram 不再允许用 `getUpdates` 读取更新。如需重新查询 Chat ID，先点击「关闭 TG 按钮续期」；关闭后已发出的按钮会失效。
- 更换 `TG_BOT_TOKEN` 后，需要先关闭再重新启用一次。面板必须通过 HTTPS 访问，本地 `wrangler dev` 无法启用。

<a name="部署到-cloudflare全新安装"></a>

### 全新安装

准备一个 [Cloudflare 账号](https://dash.cloudflare.com/sign-up)、Node.js 22 或以上版本，以及 Telegram 机器人的 `TG_BOT_TOKEN` 和接收消息的 `TG_CHAT_ID`。在 Telegram 的 [@BotFather](https://core.telegram.org/bots/tutorial) 中发送 `/newbot` 创建机器人并取得 Token，然后向机器人发送 `/start`。按 [Telegram Bot API 的 getUpdates 文档](https://core.telegram.org/bots/api#getupdates)读取更新，从 `result[].message.chat.id` 取得私聊 ID；如要发给群组，先将机器人加入群组并在群内发送命令，填写对应群组的 Chat ID。

以下命令均在**本项目根目录**执行，使用仓库锁定的 Wrangler 版本。Cloudflare 的 [Workers CLI 入门文档](https://developers.cloudflare.com/workers/get-started/guide/)可用于检查账号和 `workers.dev` 子域名设置。

1. 安装依赖，并登录要部署的 Cloudflare 账号：

   ```sh
   npm ci
   npx wrangler login
   npx wrangler whoami
   ```

2. 修改 [wrangler.toml](wrangler.toml)。将 `name` 换成当前账号下未占用的 Worker 名称，例如 `my-esim-panel`。**删除文件末尾整个 `[[kv_namespaces]]` 配置块**；仓库里的该块指向旧版项目的 KV，不能用于全新安装。保留 `main`、`[build]`、`ESIM_STORE` 绑定、`v2-sqlite-store` 迁移和 Cron 配置，并在文件末尾加入：

   ```toml
   [vars]
   FRESH_INSTALL = "true"
   ```

   首次部署时，Wrangler 会根据 `new_sqlite_classes = ["EsimStore"]` 创建 SQLite Durable Object；数据保存在该对象中，**无需手动创建 D1 数据库或 KV**。以后部署到同一个面板时，保留原 Worker 名称、Durable Object 类名和迁移历史。

3. 检查代码并发布：

   ```sh
   npm run check
   npm run deploy
   ```

   `npm run check` 会运行测试及 Wrangler dry-run，不会上传 Worker。`npm run deploy` 会执行项目构建并发布；首次使用 `workers.dev` 时，按 Wrangler 提示启用子域名。成功后复制命令输出的 `https://…workers.dev` 地址。

4. 设置两个 [Worker Secrets](https://developers.cloudflare.com/workers/configuration/secrets/)。以下命令会分别提示输入值；**不要把机器人 Token 写进 `wrangler.toml` 或提交到仓库**：

   ```sh
   npx wrangler secret put TG_BOT_TOKEN
   npx wrangler secret put TG_CHAT_ID
   ```

   也可在 Cloudflare 控制台的 **Workers & Pages → 该 Worker → Settings → Variables and Secrets** 中添加。`secret put` 会立即部署一个包含新 Secret 的 Worker 版本，无需再执行一次 `npm run deploy`。

5. 打开刚才的 Worker 地址，点击获取验证码，确认指定 Telegram 会话收到消息并完成登录。新增一张测试卡，核对页面能保存和重新加载。`wrangler.toml` 中的 `0 2 * * *` 是每天 UTC 02:00（北京时间 10:00）的 [Cron Trigger](https://developers.cloudflare.com/workers/configuration/cron-triggers/)；可在 Worker 的触发器设置中核对。

后续更新代码时，在相同项目目录运行 `npm run check` 和 `npm run deploy`。不要把 `name` 改成新值，否则会部署为另一个 Worker，访问不到原面板的 Durable Object。若要迁移旧版数据，请按下一节操作，**不要设置 `FRESH_INSTALL=true`**。

### 从旧版升级

1. 在旧版面板导出加密备份，并保留密码。暂停其他标签页上的编辑操作。
2. 安装 Node.js 22 或以上版本，拉取新版源码，在项目根目录执行：

   ```sh
   npm ci
   npm test
   ```

3. 修改 `wrangler.toml`，保留已有的 Worker 名称，并核对末尾的 KV 配置块指向**原 namespace 的 ID**；仓库当前已包含一个旧版项目的 ID，其他部署应替换成自己的：

   ```toml
   [[kv_namespaces]]
   binding = "ESIM_DB"
   id = "ORIGINAL_KV_NAMESPACE_ID"
   ```

   把 `ORIGINAL_KV_NAMESPACE_ID` 换成原库的 namespace ID。它是标识符，不是访问凭据。不要新建空 namespace 替代原库；仅在控制台添加的绑定可能在 CLI 部署时被覆盖。

4. 保留 `ESIM_STORE` Durable Object 绑定和 `v2-sqlite-store` 迁移声明。已有其他迁移时，追加该迁移，不能删除旧迁移历史。
5. Telegram 配置可继续从原 KV 的 `TG_BOT_TOKEN` / `TG_CHAT_ID` 读取，也可以改为 Worker Secrets：

   ```sh
   npx wrangler secret put TG_BOT_TOKEN
   npx wrangler secret put TG_CHAT_ID
   ```

6. 先检查打包结果，再部署：

   ```sh
   npx wrangler deploy --dry-run
   npm run deploy
   ```

7. 用 TG 验证码重新登录。核对卡片数量、日期、备注和自动延期设置。迁移时无法通过校验的记录会隔离，面板提示数量，可下载待修正记录；下载内容是明文，请妥善保存。原始 `esim_list` 仍留在原 KV，便于对照和恢复。

迁移只在 Durable Object 首次初始化时执行。KV 读取失败或缺少绑定时会停止初始化，避免把旧数据误判为空库。**不要在升级环境设置 `FRESH_INSTALL=true`**。升级后的旧会话不会继承。

回退旧代码前，先在新版导出最新备份；原 KV 不会自动包含升级后的修改。旧版无法保证并发写入安全，不能与新版同时使用。

也可以使用 Cloudflare Git 构建：依赖安装使用 `npm ci`，部署命令使用 `npm run deploy`，Wrangler 会自动执行构建。不要直接把单个 JS 文件复制进网页编辑器。资源使用受 Cloudflare 账户配额和计费规则约束。

### 本地开发与检查

```sh
npm ci
npm run dev
npm test
npm run check
```

在项目根目录创建 `.dev.vars`，填入 `FRESH_INSTALL=true` 和测试机器人的 `TG_BOT_TOKEN`、`TG_CHAT_ID`；不要提交该文件。`npm run dev` 使用本地存储，但填写真实机器人配置后，获取验证码和触发通知会实际发送 TG 消息。可停止开发服务器或另开终端运行测试。

自动化测试完全使用本地数据和模拟 Telegram 响应，不会发送真实消息。`npm test` 包括日期边界、字段校验、并发与版本冲突、验证码隔离、迁移、通知重试、DOM 交互以及 workerd 集成测试。`npm run check` 还会执行 Wrangler dry-run，不上传代码。

依赖由 `package-lock.json` 固定。Miniflare 版本与锁定的 Wrangler 所用运行时一致；升级工具链时应同步更新并重新运行测试。

### 存储、认证与提醒

所有请求使用固定名称 `esim-panel-v2` 的 Durable Object。修改经过同一个串行队列，卡片列表更新使用 SQLite 事务。编辑、删除、导入和批量操作携带稳定的 `X-Data-Revision`，并保留 `If-Match` 兼容；基于旧快照的修改返回 409。独立版本头不会因中间层将 ETag 弱化为 `W/` 前缀而误报冲突。新增是独立插入，不会覆盖其他卡片。不要随意更换对象名称或移除绑定，否则会访问不同的数据空间。

验证码有效期 5 分钟，每个独立挑战最多输错 5 次，绑定请求 IP；网络变化后需重新获取。每 IP 60 秒可发送一次，面板每小时最多发送 60 次；验证另有 IP 频控。成功后验证码立即消费。会话最多有效 30 天，保存在浏览器 `sessionStorage`，退出会注销服务端会话并清理页面数据。

每天 UTC 02:00（北京时间 10:00），Cron 计算提醒并将通知与自动延期结果一起持久化。Alarm 逐条发送通知，文本按安全长度分段，并检查 HTTP 状态和 Telegram `ok` 字段。失败后退避重试，单个片段最多尝试 5 次；达到上限后保留失败记录并在面板中显示。正常响应已确认的通知不会再次发送；网络结果不明或进程在发送成功后中断时，仍可能出现重复消息，因为 Telegram 没有为此请求提供端到端幂等保证。

通知按“卡片 + 北京日期”去重，已发送和发送失败的记录都保留 35 天。投递或重试前会核对卡片的当前状态；卡片已删除、归档、静音或续期后，先前排队的旧提醒不会再发出。修复机器人配置后，点击面板中的“重试失败提醒”可重新发送仍有效的提醒。带有剩余天数、今天到期或过期天数的提醒只在生成的北京日期内有效；包含绝对日期的自动延期结果仍可跨天重试。

### 备份与数据模型

备份在浏览器中使用 AES 加密，密码不发送给服务端，兼容旧版 `version: "1.0"` 备份。恢复时解密后的卡片数据会通过当前站点的 API 保存到服务端。请选择足够强的备份密码并保存好；这不等于服务端卡片数据采用用户密码端到端加密。

导入先验证全部记录，再一次性保存；错误包含记录序号。合并模式覆盖同 ID 并追加新 ID；完全覆盖模式需要确认替换数量。导入不接受重复 ID 或无效模式。

<details>
<summary>查看卡片字段与类型</summary>

| 字段               | 类型           | 说明                                                       |
| ------------------ | -------------- | ---------------------------------------------------------- |
| `id`               | string         | 新记录使用 UUID；兼容旧时间戳 ID                           |
| `name`             | string         | 必填名称                                                   |
| `brandId`          | string         | 选填的 BankNav 电话卡品牌                                  |
| `noRenewal`        | boolean        | 明确无需保号时为 true；不提醒、不续期                      |
| `number`、`remark` | string         | 选填号码和备注                                             |
| `startDate`        | string / null  | `YYYY-MM-DD`；旧记录可能缺失，新建必填                     |
| `expireDate`       | string / null  | 必须为真实日历日期；无需保号时为 null                      |
| `cycle`            | integer / null | 正整数周期；无需保号时为 null                              |
| `cycleUnit`        | string         | `day` / `month` / `quarter` / `year`                       |
| `renewCost`        | number / null  | 选填的单次保号费用                                         |
| `renewCurrency`    | string         | 默认保号费用币种；未指定时为空                             |
| `reminderDays`     | integer        | 默认为 15，可为 0                                          |
| `autoRenew`        | boolean        | 默认为 false                                               |
| `createdAt`        | string / null  | 新增时由服务端写入；旧时间戳 ID 可恢复，否则保留 null      |
| `renewalHistory`   | array          | 最近 20 条续期记录，包含时间、来源、方式、周期及新旧到期日 |

</details>

### 源码结构

| 路径                                         | 职责                                       |
| -------------------------------------------- | ------------------------------------------ |
| `web/index.html`、`web/styles.css`           | 页面与样式                                 |
| `web/app.js`、`web/flags.js`                 | 页面交互、备份与国旗显示                   |
| `shared/phone-cards.js`                      | BankNav 电话卡品牌与保号规则静态目录       |
| `shared/currencies.js`                       | ISO 4217 币种代码静态目录                   |
| `shared/dates.js`、`shared/costs.js`          | 前后端共享的日期规则、分币种费用统计与人民币估算 |
| `worker/entry.js`                            | HTTP 入口、静态资源、同源规则与 Cron 入口  |
| `worker/store.js`                            | Durable Object、迁移、认证、事务与通知状态 |
| `worker/validation.js`、`worker/telegram.js` | 输入校验、消息投递与续期按钮               |
| `scripts/build.mjs`                          | 生成本地 CSS 与静态资源模块                |
| `tests/`                                     | 回归及 Workers 运行时测试                  |

HTML 中的静态事件声明在构建时转换为外部脚本监听器，部署页面不包含行内脚本；卡片事件使用委托监听器，用户字段按文本渲染。CSS 和备份库随 Worker 提供，图标字体和国旗图片仍从第三方 CDN 加载。

### 许可

[MIT](LICENSE)。请保留原作者与许可证信息。

[↑ 选择语言](#esim-panel)

---

## English

**eSIM Panel** tracks expiry dates for eSIMs and physical SIM cards. Sign in with a code from Telegram and get a reminder when a number needs attention. Once you have topped up or sent the required SMS, record the renewal from the same message. The project builds on [Number-preservation](https://github.com/GeniusZeroTwo/Number-preservation). The dashboard and bot use Simplified Chinese; the steps below include the labels you will see.

[Fresh install](#fresh-install) · [Upgrade from KV](#upgrade-from-kv) · [Telegram renewals](#renew-from-telegram) · [Backups](#backups-and-card-data) · [Local development](#local-development)

> [!IMPORTANT]
> **Upgrading an existing KV-backed panel? Bind its original `ESIM_DB` namespace before the first deployment.** Export a backup, keep the original KV and stop editing the old panel. Cards are migrated to a Durable Object once; later changes are not written back to KV. You will need to sign in again.

### Features and limits

| Task | What the panel does |
| --- | --- |
| Add a card | Choose from 98 BankNav presets. The form fills in the activity needed to keep the number, its interval and the first expiry date where known. You can edit every value. |
| Find and manage numbers | Search by name, number, account, tag or note. Filter by status or tag, renew or delete cards in bulk, and merge or replace cards from an encrypted backup. |
| Set reminders | The default window starts 15 days before expiry (range: 0–3650). In **通知与测试** (notifications and tests), choose daily alerts or just the start of the window and the 7-, 3- and 1-day marks that fall inside it. A due-date alert and reminders every 7 days overdue still apply. Set the window to 0 for no advance alerts. |
| Record a renewal | Add days, months, quarters or years to the previous expiry date or to today. You can also use the [buttons in Telegram](#renew-from-telegram). Each card keeps its last 20 entries with the time, source, calculation method and old and new dates. |
| Review costs | Spending is grouped by the currency recorded at the time. Entries with no currency are listed separately and are not converted to CNY. Automatic extensions are not counted as spending. |

**Fee currency:** Set a default currency when adding or editing a card, or choose a different one for a single manual renewal. Search by name or code among 176 entries from the 2026-09-17 snapshot of the [SIX ISO 4217 list](https://www.six-group.com/en/products-services/financial-information/market-reference-data/data-standards.html), excluding `XTS` (testing) and `XXX` (no currency), or enter a custom currency. Without an exchange rate, the amount is still counted in its original currency. Add a rate in **汇率设置** to include it in CNY estimates.

**An automatic extension changes the date on the dashboard only. It does not top up the SIM or send an SMS.** For a card due today or already overdue, it adds one cycle to the day the job runs.

The dashboard and scheduled jobs both use Beijing time (UTC+8). If a month, quarter or year has no matching calendar day, the date moves to the end of that month: `2026-01-31 + 1 month = 2026-02-28`. The following renewal starts from the 28th, not the original 31st.

Each panel holds up to 500 cards. Intervals must be integers from 1 to 36500. Names, numbers and notes allow up to 100, 50 and 500 characters respectively. Filters do not change the overview totals. Sorting by date added uses `createdAt`; older UUID records without a reliable date stay in their original order at the end.

### Add a card by brand

1. Select **添加号码** (add a number), then search by brand or region. For example, the UK **giffgaff** preset fills in a 180-day interval and an activity that changes the balance.
2. Set the start date to the last time you actually topped up, sent an SMS or changed the balance. Check the calculated expiry date; for a monthly plan, use the actual billing date.
3. Open the BankNav source link in the form and check the carrier’s terms before saving. Enter the interval yourself if none is specified. A preset explicitly marked **无需保号** (no activity required) can be saved without an expiry date and will not trigger reminders or renewals.

The [preset catalogue](shared/phone-cards.js) is a snapshot dated 2026-09-26, not a live feed. It combines regional listings without duplicates and excludes the “platform cards” category and physical eSIM writing tools. The One NZ preset distinguishes the initial four years from subsequent yearly top-ups.

### Renew from Telegram

1. With `TG_BOT_TOKEN` and `TG_CHAT_ID` configured on the Worker, sign in to the deployed HTTPS dashboard and select **启用 TG 按钮续期** (enable Telegram renewal buttons). This registers `/api/telegram/webhook` on your site for button callbacks and bot commands.
2. After completing the carrier’s required activity, choose **从到期日续期** to add a cycle to the *previous expiry date*, or **从今天续期** to add it to *today*. The buttons appear on advance, due-today and overdue reminders, not on automatic-extension results.
3. The bot shows the new date, updates the original message and removes the buttons. The dashboard records Telegram as the source. Renewing (even to the same date), undoing a renewal, changing the expiry date or archiving the card invalidates the old buttons.

In the configured chat, use `/due` for upcoming and overdue cards, `/stats` for totals, `/list` for active cards, or `/search keyword` to find a card.

The webhook checks a `secret_token` derived from the bot token and only accepts actions from `TG_CHAT_ID`. **If you use a group, every member can press the buttons.** While a webhook is active, Telegram’s `getUpdates` is unavailable. Select **关闭 TG 按钮续期** to disable it before looking up a chat ID again; previously sent buttons will stop working. After rotating the bot token, turn the feature off and on again. The local HTTP server started by `wrangler dev` cannot be used as this webhook.

### Fresh install

You need a [Cloudflare account](https://dash.cloudflare.com/sign-up), Node.js 22 or later, and a Telegram bot. Send `/newbot` to [@BotFather](https://core.telegram.org/bots/tutorial) to obtain `TG_BOT_TOKEN`. Send `/start` to your new bot, then use [getUpdates](https://core.telegram.org/bots/api#getupdates) and read `result[].message.chat.id` for `TG_CHAT_ID`. For group alerts, add the bot to the group, send a command there and use the group’s chat ID.

Run these commands from the **project root** to use the pinned Wrangler version. See the [Workers CLI guide](https://developers.cloudflare.com/workers/get-started/guide/) for account and `workers.dev` setup.

1. Install dependencies and confirm which account you are deploying to:

   ```sh
   npm ci
   npx wrangler login
   npx wrangler whoami
   ```

2. In [wrangler.toml](wrangler.toml), set `name` to an unused Worker name in your account (for example, `my-esim-panel`). **Remove the entire `[[kv_namespaces]]` block at the end**: it points to a legacy deployment. Keep `main`, `[build]`, the `ESIM_STORE` binding, the `v2-sqlite-store` migration and the Cron trigger. Add:

   ```toml
   [vars]
   FRESH_INSTALL = "true"
   ```

   On the first deployment, `new_sqlite_classes = ["EsimStore"]` creates the SQLite-backed Durable Object. You do **not** need to create D1 or KV. Keep the Worker name, class name and migration history on later deployments.

3. Test and deploy:

   ```sh
   npm run check
   npm run deploy
   ```

   The check runs tests and a Wrangler dry run without uploading. The deploy command builds and publishes the Worker. If prompted, enable your `workers.dev` subdomain, then copy the HTTPS address from the output.

4. Set the two [Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/) at the prompts. Do not put the token in `wrangler.toml` or commit it to the repository.

   ```sh
   npx wrangler secret put TG_BOT_TOKEN
   npx wrangler secret put TG_CHAT_ID
   ```

   Alternatively, use **Workers & Pages → your Worker → Settings → Variables and Secrets**. Setting a secret deploys a new version; you do not need to run the deploy command again.

5. Open the Worker URL and request a login code. Check that it reaches the intended chat, sign in, add a test card and reload the page to verify it was saved. The configured [Cron trigger](https://developers.cloudflare.com/workers/configuration/cron-triggers/), `0 2 * * *`, runs daily at **02:00 UTC / 10:00 Beijing time**.

For future releases, run `npm run check` and `npm run deploy` with the same Worker name. A different name points to a different deployment and data store. If you have an existing KV panel, follow the upgrade below instead; **do not set `FRESH_INSTALL=true`**.

### Upgrade from KV

1. Export an encrypted backup from the old panel, keep its password and stop editing in all open tabs.
2. Get the updated source. With Node.js 22 or later, run these commands in the project root:

   ```sh
   npm ci
   npm test
   ```

3. Keep the existing Worker name in `wrangler.toml`. Replace the repository’s legacy namespace ID with **your original namespace ID**:

   ```toml
   [[kv_namespaces]]
   binding = "ESIM_DB"
   id = "ORIGINAL_KV_NAMESPACE_ID"
   ```

   The ID is an identifier, not a credential. Do not substitute an empty namespace. A binding set only in the Cloudflare dashboard may be overwritten by a CLI deployment.

4. Keep the `ESIM_STORE` binding. If you already have other migrations, append `v2-sqlite-store` without deleting their history. **Leave `FRESH_INSTALL` unset.**
5. The Worker can still read `TG_BOT_TOKEN` and `TG_CHAT_ID` from the original KV. To move them to Worker secrets instead, run:

   ```sh
   npx wrangler secret put TG_BOT_TOKEN
   npx wrangler secret put TG_CHAT_ID
   ```

6. Check the bundle and deploy:

   ```sh
   npx wrangler deploy --dry-run
   npm run deploy
   ```

7. Sign in again with a new Telegram code. Compare the card count, dates, notes and automatic-extension settings. Invalid records are set aside: the dashboard shows their count and lets you download them for correction. Treat that download as **plaintext**. The original `esim_list` remains in KV for comparison or recovery.

Migration runs only on the first initialization of the Durable Object. A missing binding or KV read failure stops initialization rather than silently treating an old panel as empty. Old sessions do not carry over. **Before rolling back**, export a new backup: the old KV does not contain changes made after migration. Do not run both versions as writers.

For Cloudflare Git builds, use `npm ci` to install dependencies and `npm run deploy` to publish; Wrangler invokes the build. Do not paste a single JavaScript file into the online editor. Usage is subject to your Cloudflare account’s quotas and billing.

### Local development

```sh
npm ci
npm run dev
npm test
npm run check
```

Create an untracked `.dev.vars` at the project root with `FRESH_INSTALL=true` and a test bot’s `TG_BOT_TOKEN` and `TG_CHAT_ID`. The dev server uses local storage, but requesting a code or triggering a notification with real bot credentials **sends a real message**. Stop the dev server or open another terminal to run the checks.

The automated tests use local data and mock Telegram responses. They cover calendar boundaries, validation, concurrent writes and revision conflicts, login-code isolation, migration, notification retries, DOM interactions and the workerd runtime. `npm run check` also runs a Wrangler dry run without uploading. `package-lock.json` pins the dependencies; update Miniflare and Wrangler together and rerun the tests when changing the toolchain.

### Storage, sign-in and delivery

- **Storage.** Requests use one Durable Object named `esim-panel-v2`. Writes are serialized and card-list changes use SQLite transactions. Edits, deletes, imports and batch operations use `X-Data-Revision` (`If-Match` is also supported). A stale write returns HTTP 409; reload before retrying. A separate revision header avoids false conflicts from proxies that weaken ETags. New cards are inserted independently. Changing the object name or dropping the binding can point the panel away from its data.
- **Sign-in.** A code lasts 5 minutes, is tied to the requesting IP and is consumed after use or 5 wrong attempts. If your network changes, request a new code. Requests are limited to one per IP per 60 seconds and 60 per panel per hour; verification has a separate IP limit. Sessions last up to 30 days. The browser stores its token in `sessionStorage`; signing out revokes the server session and clears the page data.
- **Delivery.** Cron persists reminders and automatic extensions together. A Durable Object alarm sends one message part at a time and checks both the HTTP status and Telegram’s `ok` field. Each part gets up to 5 attempts with backoff. Confirmed sends are not repeated, but a lost response or an interruption after sending can still cause a duplicate.
- **Retries.** Notices are deduplicated by card and Beijing calendar date. Sent and failed records are kept for 35 days. Each attempt rechecks the card: old alerts are skipped after deletion, archiving, muting or renewal. After fixing the bot settings, select **重试失败提醒** to retry alerts that are still valid. Relative-date reminders are valid only on the day they were generated; automatic-extension results with an absolute date can be retried on later days.

### Backups and card data

The browser encrypts backup files with AES; the password is not sent to the server. Legacy `version: "1.0"` backups are supported. Keep a strong password somewhere safe. On restore, the browser decrypts the cards and saves them through the current site’s API. Backup encryption is **not** end-to-end encryption of the server’s card data.

Imports validate every record before saving anything and identify invalid records by position. **Merge** replaces matching IDs and appends new ones; **replace** asks you to confirm how many cards will be replaced. Duplicate IDs and invalid modes are rejected.

<details>
<summary>Card fields and types</summary>

| Field | Type | Meaning |
| --- | --- | --- |
| `id` | string | UUID for new cards; legacy timestamp IDs are supported |
| `name` | string | Required card name |
| `brandId` | string | Optional BankNav preset identifier |
| `noRenewal` | boolean | When true, the card is not renewed and does not generate reminders |
| `number`, `remark` | string | Optional phone number and notes |
| `startDate` | string / null | `YYYY-MM-DD`; required for new cards, may be missing on old ones |
| `expireDate` | string / null | A valid calendar date, or null when no renewal is required |
| `cycle` | integer / null | Positive interval, or null when no renewal is required |
| `cycleUnit` | string | `day` / `month` / `quarter` / `year` |
| `renewCost` | number / null | Optional cost per renewal |
| `renewCurrency` | string | Default renewal fee currency; empty if not set |
| `reminderDays` | integer | Defaults to 15; 0 is valid |
| `autoRenew` | boolean | Defaults to false |
| `createdAt` | string / null | Set by the server for new cards; recovered from legacy timestamp IDs when possible, otherwise null |
| `renewalHistory` | array | Last 20 renewals, with time, source, calculation method, interval and old/new expiry dates |

</details>

### Source layout

| Path | Responsibility |
| --- | --- |
| `web/index.html`, `web/styles.css` | Page markup and styles |
| `web/app.js`, `web/flags.js` | Interactions, backups and country flags |
| `shared/phone-cards.js` | Static BankNav preset catalogue |
| `shared/currencies.js` | Static list of ISO 4217 currency codes |
| `shared/dates.js`, `shared/costs.js` | Calendar rules, per-currency totals and CNY estimates |
| `worker/entry.js` | HTTP entry point, static assets, same-origin rules and Cron |
| `worker/store.js` | Durable Object, migration, authentication, transactions and notification state |
| `worker/validation.js`, `worker/telegram.js` | Input validation, Telegram delivery and renewal buttons |
| `scripts/build.mjs` | Builds local CSS and the static asset module |
| `tests/` | Regression and Workers runtime tests |

At build time, static HTML event handlers become external script listeners, so the deployed page has no inline scripts. Card events use delegation, and user fields render as text. The Worker serves the CSS and backup library; icon fonts and flag images still load from third-party CDNs.

### License

[MIT](LICENSE). Retain the original attribution and license notice.

[↑ Choose a language](#esim-panel)

---

## 日本語

**eSIM Panel** は、eSIM と物理 SIM の電話番号を維持するために、有効期限と更新履歴をまとめて管理するダッシュボードです。Telegram に届く確認コードでログインし、期限の通知を受け取れます。チャージや SMS 送信を済ませたら、通知からそのまま次の期限を登録できます。[Number-preservation](https://github.com/GeniusZeroTwo/Number-preservation) を基に開発されています。画面とボットの表示は簡体字中国語のため、以下の手順では実際のボタン名を併記しています。

[新規導入](#新規導入) · [旧版からの移行](#旧版からの移行) · [Telegram での更新](#telegram-での更新) · [バックアップ](#バックアップとカードデータ) · [ローカル開発](#ローカル開発)

> [!IMPORTANT]
> **KV を使う旧版から移行する場合は、初回デプロイの前に元の `ESIM_DB` 名前空間をバインドしてください。** 先にバックアップを取り、旧版での編集を止め、元の KV は残します。カードを Durable Object に移す処理は一度だけです。移行後の変更は KV に書き戻されず、ログインもやり直す必要があります。

### 主な機能と上限

| 目的 | できること |
| --- | --- |
| カードの登録 | BankNav のプリセット 98 種から選ぶと、番号維持に必要な操作、周期、初回の有効期限が分かる範囲で入力されます。内容はすべて変更できます。 |
| 番号の検索と整理 | 名前、番号、アカウント、タグ、メモで検索し、状態やタグで絞り込めます。一括更新・削除のほか、暗号化バックアップからの統合・全件置換に対応します。 |
| 通知の設定 | 事前通知は標準で期限の 15 日前から（設定範囲：0～3650 日）。「通知与测试」で、毎日通知するか、通知期間の初日と期間内の残り 7・3・1 日だけ通知するかを選べます。0 にすると事前通知はなくなり、期限当日と超過後 7 日ごとに通知します。 |
| 更新の記録 | 元の有効期限または今日を基準に、日・月・四半期・年単位で更新できます。[Telegram のボタン](#telegram-での更新)からも登録でき、各カードに直近 20 件の日時、操作元、計算方法、更新前後の期限が残ります。 |
| 費用の確認 | 支出は更新時に記録した通貨別に集計します。通貨未入力の支出は「通貨不明」として別に表示し、人民元には換算しません。自動延長は支出に含まれません。 |

**更新費用の通貨：** カードの追加・編集時に既定の通貨を設定できます。手動更新では、既定値を変えずにその回の通貨だけを変更できます。通貨名やコードで検索できる一覧には、[SIX の ISO 4217 リスト](https://www.six-group.com/en/products-services/financial-information/market-reference-data/data-standards.html)の 2026-09-17 時点の 176 コードを収録しています（テスト用の `XTS` と通貨なしを表す `XXX` は除外）。独自の通貨も入力できます。換算レートがなくても元の通貨で集計されます。人民元に換算するには「汇率设置」でレートを追加してください。

**自動延長が変更するのはダッシュボードの日付だけです。チャージや SMS 送信は行いません。** 期限当日または期限を過ぎたカードには、処理を実行した日から 1 周期を加算します。

画面も定期処理も、日付の境界は日本時間ではなく**北京時間**（UTC+8）です。月・四半期・年単位の計算で同じ日が存在しない場合は月末になります。たとえば `2026-01-31 + 1 か月 = 2026-02-28` で、次回は元の 31 日ではなく 28 日を基準にします。

カードは 1 台帳あたり最大 500 枚、周期は 1～36500 の整数です。名前は 100 文字、番号は 50 文字、メモは 500 文字まで。絞り込みをしても全体の集計値は変わりません。追加日順には `createdAt` を使い、追加日を特定できない旧 UUID のカードは元の順序のまま末尾に並びます。

### ブランドからカードを追加する

1. 「添加号码」（番号を追加）を選び、ブランド名または地域名で検索します。たとえば英国の **giffgaff** を選ぶと、周期が 180 日に設定され、残高が変わる操作が必要であることが表示されます。
2. 開始日は、最後に実際にチャージや SMS 送信などで残高が変わった日に合わせます。算出された有効期限を確認し、月額契約の場合は実際の請求日に合わせて修正します。
3. フォームの BankNav 出典リンクから事業者の条件を確認して保存します。固定周期が不明な場合は手入力してください。「无需保号」（番号維持のための操作は不要）と明示されたカードは期限なしで保存でき、通知・更新の対象になりません。

[プリセット一覧](shared/phone-cards.js)は 2026-09-26 時点のスナップショットです。地域をまたぐ重複を除き、「平台卡」カテゴリーと物理 eSIM 書き込みツールは含めていません。One NZ では初回の有効期間（4 年）と以後のチャージ周期（1 年）を分けています。事業者の条件をリアルタイムで取得するものではありません。

### Telegram での更新

1. デプロイ先に `TG_BOT_TOKEN` と `TG_CHAT_ID` を設定してから、HTTPS のダッシュボードにログインし、「启用 TG 按钮续期」（Telegram 更新ボタンを有効にする）を選びます。サイトの `/api/telegram/webhook` が登録され、ボタン操作とボットコマンドを受け付けます。
2. 実際にチャージや SMS 送信を済ませたら、通知の「从到期日续期」で**元の期限**から、「从今天续期」で**今日**から 1 周期延長します。ボタンが付くのは事前・当日・超過の通知で、自動延長の結果には付きません。
3. 新しい有効期限が表示され、元の通知に結果が追記されるとボタンが消えます。ダッシュボードの履歴には Telegram からの更新として記録されます。更新後（期限が同じ場合を含む）、更新取り消し後、期限変更後、アーカイブ後に、古いボタンで再度更新することはできません。

設定したチャットでは、`/due` で期限が近いカードと期限切れのカード、`/stats` で集計、`/list` で利用中のカードを確認できます。検索には `/search キーワード` を使います。

Webhook はボットトークンから導出した `secret_token` を検証し、`TG_CHAT_ID` のチャットでの操作だけを受け付けます。**グループを指定すると、メンバー全員が更新ボタンを押せます。** Webhook が有効な間は Telegram の `getUpdates` を使えません。チャット ID を調べ直すには「关闭 TG 按钮续期」で無効にします。送信済みのボタンも無効になります。トークンを変更した場合は一度オフにしてから再度オンにしてください。ローカルの `wrangler dev` の HTTP アドレスは Webhook に使えません。

### 新規導入

[Cloudflare アカウント](https://dash.cloudflare.com/sign-up)、Node.js 22 以上、Telegram ボットを用意します。[@BotFather](https://core.telegram.org/bots/tutorial) に `/newbot` を送って `TG_BOT_TOKEN` を取得します。作成したボットに `/start` を送り、[getUpdates](https://core.telegram.org/bots/api#getupdates) の `result[].message.chat.id` を `TG_CHAT_ID` に使います。グループで受け取る場合はボットをグループに追加し、そのグループでコマンドを送ってからグループの ID を確認します。

以下のコマンドはすべて**プロジェクトのルート**で実行してください。リポジトリで固定したバージョンの Wrangler を使います。アカウントや `workers.dev` の設定については [Workers CLI ガイド](https://developers.cloudflare.com/workers/get-started/guide/)を参照してください。

1. 依存パッケージをインストールし、デプロイ先のアカウントを確認します。

   ```sh
   npm ci
   npx wrangler login
   npx wrangler whoami
   ```

2. [wrangler.toml](wrangler.toml) の `name` を、自分のアカウントで未使用の Worker 名（例：`my-esim-panel`）に変更します。**末尾の `[[kv_namespaces]]` ブロックは丸ごと削除します。** これは旧環境の KV を指す設定です。`main`、`[build]`、`ESIM_STORE` バインディング、`v2-sqlite-store` マイグレーション、Cron 設定は残し、末尾に次を追加します。

   ```toml
   [vars]
   FRESH_INSTALL = "true"
   ```

   初回デプロイ時に `new_sqlite_classes = ["EsimStore"]` によって SQLite ベースの Durable Object が作成されます。D1 や KV を手動で作成する必要はありません。以後も Worker 名、クラス名、マイグレーション履歴を維持してください。

3. テストを実行し、デプロイします。

   ```sh
   npm run check
   npm run deploy
   ```

   `check` はテストと Wrangler のドライランを行い、アップロードはしません。`deploy` はビルドして公開します。必要に応じて案内に従い `workers.dev` サブドメインを有効にし、出力された HTTPS の URL を控えます。

4. 次のコマンドの入力画面で 2 つの [Worker Secrets](https://developers.cloudflare.com/workers/configuration/secrets/) を登録します。トークンは `wrangler.toml` に書いたり、コミットしたりしないでください。

   ```sh
   npx wrangler secret put TG_BOT_TOKEN
   npx wrangler secret put TG_CHAT_ID
   ```

   Cloudflare の **Workers & Pages → 対象の Worker → Settings → Variables and Secrets** でも登録できます。Secret の登録で新しいバージョンがデプロイされるので、再度 `npm run deploy` を実行する必要はありません。

5. Worker の URL を開いて確認コードを要求し、指定した Telegram チャットで受け取ってログインします。テスト用カードを 1 枚追加し、再読み込み後も残っていれば保存できています。[Cron トリガー](https://developers.cloudflare.com/workers/configuration/cron-triggers/) `0 2 * * *` の実行は毎日 **02:00 UTC**（北京時間 10:00、日本時間 11:00）です。

次回以降も同じ Worker 名のまま `npm run check`、`npm run deploy` を実行します。別名にすると別の Worker となり、元のデータにはアクセスできません。旧版の KV にデータがある場合は次の移行手順を使い、**`FRESH_INSTALL=true` を設定しないでください。**

### 旧版からの移行

1. 旧版で暗号化バックアップを書き出し、パスワードを保管します。他のタブを含め、旧版での編集を止めます。
2. 新版のソースと Node.js 22 以上を用意し、プロジェクトのルートで次を実行します。

   ```sh
   npm ci
   npm test
   ```

3. `wrangler.toml` の Worker 名は変更せず、リポジトリにある KV の ID を**自分の旧環境で使用していた名前空間の ID** に置き換えます。

   ```toml
   [[kv_namespaces]]
   binding = "ESIM_DB"
   id = "ORIGINAL_KV_NAMESPACE_ID"
   ```

   名前空間の ID は識別子であり、認証情報ではありません。空の名前空間を新設して代用しないでください。管理画面でのみ追加したバインディングは CLI からのデプロイで上書きされることがあります。

4. `ESIM_STORE` バインディングを維持し、既存のマイグレーションがあれば履歴を残したまま `v2-sqlite-store` を追記します。**`FRESH_INSTALL` は設定しません。**
5. `TG_BOT_TOKEN` と `TG_CHAT_ID` は従来どおり元の KV から読み込めます。Worker Secrets に切り替える場合は次を実行します。

   ```sh
   npx wrangler secret put TG_BOT_TOKEN
   npx wrangler secret put TG_CHAT_ID
   ```

6. ドライランで確認してからデプロイします。

   ```sh
   npx wrangler deploy --dry-run
   npm run deploy
   ```

7. Telegram の新しい確認コードでログインし、カードの枚数、日付、メモ、自動延長設定を照合します。検証を通らなかったレコードは隔離され、件数が画面に表示されます。修正用にダウンロードできますが、**そのファイルは平文**です。照合・復旧用の元データ `esim_list` は旧 KV に残ります。

移行は Durable Object の初期化時に一度だけ実行されます。必要なバインディングがない場合や KV の読み取りに失敗した場合は、空の台帳として処理せず初期化を中止します。旧版のセッションは引き継ぎません。**切り戻す前には新版から最新のバックアップを書き出してください。** 移行後の変更は旧 KV に反映されません。新旧両方から同時に書き込まないでください。

Cloudflare の Git 連携ビルドでも、依存関係のインストールに `npm ci`、デプロイに `npm run deploy` を使えます。Wrangler がビルドを実行するため、単一の JS ファイルをウェブエディターに貼り付ける方法は使いません。利用量には Cloudflare アカウントの上限と料金体系が適用されます。

### ローカル開発

```sh
npm ci
npm run dev
npm test
npm run check
```

ルートに `.dev.vars` を作成し、`FRESH_INSTALL=true` とテスト用ボットの `TG_BOT_TOKEN`、`TG_CHAT_ID` を設定します。このファイルはコミットしないでください。開発サーバーのストレージはローカルですが、実在するボットを設定してコードを要求したり通知を起動したりすると、**実際の Telegram メッセージが送られます**。テストはサーバーを停止するか、別のターミナルで実行してください。

自動テストではローカルデータと Telegram の模擬応答を使い、実際のメッセージは送りません。日付の境界、入力検証、同時書き込みとバージョン競合、確認コードの分離、移行、通知の再試行、DOM 操作、workerd での統合動作を検証します。`npm run check` は Wrangler のドライランも実行しますが、アップロードはしません。依存関係は `package-lock.json` で固定しています。ツールチェーンを更新する際は Miniflare と Wrangler のバージョンを合わせ、テストを再実行してください。

### ストレージ・認証・通知

- **ストレージ：** すべてのリクエストは `esim-panel-v2` という同じ Durable Object を使います。書き込みを直列化し、カード一覧の変更を SQLite トランザクションで保存します。編集・削除・インポート・一括操作には `X-Data-Revision` を使い、`If-Match` にも対応します。古い版に対する更新は HTTP 409 になるので、再読み込みしてからやり直します。専用ヘッダーは中継サーバーが ETag を弱い形式に変えても影響を受けません。新規カードは個別に追加します。オブジェクト名を変えたりバインディングを外したりすると、元のデータを参照できなくなります。
- **ログイン：** 確認コードの有効期間は 5 分で、要求元 IP にひも付きます。認証成功時、または 5 回間違えた時点で無効になります。ネットワークが変わった場合は再取得してください。送信上限は 1 IP につき 60 秒に 1 回、台帳全体で 1 時間に 60 回です。照合には別の IP 制限があります。セッションは最長 30 日間で、ブラウザーはトークンを `sessionStorage` に保持します。ログアウトするとサーバー側でもセッションが失効し、画面のデータも消去されます。
- **通知の配信：** Cron は通知と自動延長の結果をまとめて保存します。Durable Object のアラームがメッセージを分割して順番に送り、HTTP ステータスと Telegram 応答の `ok` を確認します。失敗すると間隔を延ばしながら、各部分を最大 5 回試行します。送信確認済みの部分は再送しませんが、送信直後の中断や応答の消失によって重複する可能性はあります。
- **再試行：** カードと北京時間の日付の組み合わせで通知の重複を防ぎ、送信済み・失敗の記録を 35 日間保持します。送信前に現在の状態を確認するため、削除・アーカイブ・ミュート・更新済みのカードには古い通知を送りません。ボット設定を直したら「重试失败提醒」で、まだ有効な通知を再送できます。「残り何日」などの通知は生成当日のみ有効です。新しい期限を日付で示す自動延長結果は翌日以降も再送できます。

### バックアップとカードデータ

バックアップはブラウザー内で AES により暗号化され、パスワードはサーバーに送信されません。旧版の `version: "1.0"` のバックアップにも対応します。十分に強いパスワードを安全に保管してください。復元時には、復号したカードデータを現在のサイトの API 経由でサーバーに保存します。バックアップの暗号化は、サーバー上のカードデータのエンドツーエンド暗号化を意味しません。

インポートは全件を検証した後に一括で保存し、エラーの場合は該当するレコードの番号を示します。**統合**は同じ ID を上書きし、新しい ID を追加します。**全件置換**では置き換える件数を確認してから実行します。重複 ID や無効なモードは受け付けません。

<details>
<summary>カードの項目と型を表示</summary>

| 項目 | 型 | 内容 |
| --- | --- | --- |
| `id` | string | 新規カードは UUID。旧版のタイムスタンプ ID にも対応 |
| `name` | string | カード名（必須） |
| `brandId` | string | BankNav プリセットの識別子（任意） |
| `noRenewal` | boolean | true は番号維持の操作が不要。通知・更新の対象外 |
| `number`、`remark` | string | 電話番号とメモ（任意） |
| `startDate` | string / null | `YYYY-MM-DD`。新規は必須、旧データでは欠落する場合あり |
| `expireDate` | string / null | 実在する日付。更新不要の場合は null |
| `cycle` | integer / null | 正の整数の周期。更新不要の場合は null |
| `cycleUnit` | string | `day` / `month` / `quarter` / `year` |
| `renewCost` | number / null | 1 回あたりの更新費用（任意） |
| `renewCurrency` | string | 更新費用の既定通貨。未設定の場合は空文字列 |
| `reminderDays` | integer | 既定値は 15。0 も指定可 |
| `autoRenew` | boolean | 既定値は false |
| `createdAt` | string / null | 新規はサーバーが記録。旧タイムスタンプ ID から復元できなければ null |
| `renewalHistory` | array | 直近 20 件の更新日時、操作元、計算方法、周期、更新前後の期限 |

</details>

### ソースコードの構成

| パス | 役割 |
| --- | --- |
| `web/index.html`、`web/styles.css` | 画面とスタイル |
| `web/app.js`、`web/flags.js` | 画面操作、バックアップ、国旗表示 |
| `shared/phone-cards.js` | BankNav のカードと番号維持条件の静的一覧 |
| `shared/currencies.js` | ISO 4217 通貨コードの静的一覧 |
| `shared/dates.js`、`shared/costs.js` | 共通の日付計算、通貨別集計、人民元換算の概算 |
| `worker/entry.js` | HTTP の入口、静的ファイル、同一オリジン制御、Cron |
| `worker/store.js` | Durable Object、移行、認証、トランザクション、通知状態 |
| `worker/validation.js`、`worker/telegram.js` | 入力検証、Telegram 配信、更新ボタン |
| `scripts/build.mjs` | CSS と静的アセットモジュールのビルド |
| `tests/` | 回帰テストと Workers ランタイムでのテスト |

HTML のイベント属性はビルド時に外部スクリプトのリスナーへ変換するため、公開ページにはインラインスクリプトがありません。カードのイベントにはイベント委譲を使い、利用者が入力した項目はテキストとして表示します。CSS とバックアップ用ライブラリは Worker から配信し、アイコンフォントと国旗画像は外部 CDN から読み込みます。

### ライセンス

[MIT](LICENSE)。原著作者の表示とライセンス表記を残してください。

[↑ 言語を選択](#esim-panel)
