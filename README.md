# eSIM Panel

**简体中文** · [English](README.en.md) · [日本語](README.ja.md)

Cloudflare Workers · SQLite Durable Objects · Telegram

**eSIM 保号看板**把 eSIM 和实体 SIM 的到期日放在一起管理。通过 Telegram 验证码登录，在聊天中收到提醒；完成充值或发短信后，可以直接在提醒消息里登记续期。项目基于 [Number-preservation](https://github.com/GeniusZeroTwo/Number-preservation) 改进。

[全新安装](#全新安装) · [旧版升级](#从旧版升级) · [Telegram 续期](#telegram-按钮续期) · [备份与恢复](#备份与数据模型) · [本地开发](#本地开发与检查)

> [!IMPORTANT]
> **从旧版升级：首次部署前必须绑定原来的 `ESIM_DB` KV namespace。** 新版会一次性迁移卡片到 Durable Object，之后不再向 KV 写入卡片。请先导出备份，保留原 KV，升级后重新登录。不要在旧站点仍持续写入时切换版本。

## 功能与约定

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

## 按品牌新增电话卡

1. 点击「添加号码」，在搜索框输入品牌或地区，也可在「海外电话卡」中按地区选择。例如选「英国 · giffgaff」，表单会填入 180 天周期和余额变动的保号要求。
2. 将「开始日期」设为上次实际充值、发短信或余额变动的日期，并核对计算出的到期日。月租卡请按实际账单日修正到期日。
3. 点开表单中的 BankNav 来源链接核对规则，必要时修改周期、保号要求或到期日，然后保存。BankNav 未注明固定周期的品牌需要自行填写周期；选择明确「无需保号」的品牌时，可直接保存且不会产生保号提醒。

[预设目录](shared/phone-cards.js)是 2026-09-26 的静态快照，不含「平台卡」和实体 eSIM 写卡工具；跨地区重复的卡只保留一项。One NZ 的预设区分初次有效期（4 年）和后续充值周期（每年）。运营商规则可能调整，预设不等于实时条款。

## Telegram 按钮续期

完成充值或发短信等保号操作后，可以直接在 Telegram 提醒消息里续期，不必再打开面板。

1. 部署完成并设置好 `TG_BOT_TOKEN`、`TG_CHAT_ID` 后，登录面板，点击状态栏中的「启用 TG 按钮续期」。面板会在本站的 `/api/telegram/webhook` 注册 HTTPS Webhook，接收按钮回调和机器人命令。
2. 之后发出的「保号提醒」「今天到期」「已过期」消息下会带两个按钮，含义与面板中的续期方式相同：「从到期日续期」为原到期日 + 周期，「从今天续期」为今天 + 周期。
3. 点击后机器人会弹出新到期日，并在原消息末尾注明续期结果、移除按钮；面板的续期记录来源显示为「TG 按钮续期」。

在指定会话中发送 `/due` 查看即将到期及已过期的卡片，`/stats` 查看统计，`/list` 列出活跃卡片，或用 `/search 关键词` 查找卡片。

说明：

- 续期、撤销续期、归档或修改号码、到期日、周期、费用、币种后，旧按钮会失效，即使续期前后到期日相同。关闭再开启按钮功能也不会恢复旧按钮。需要新按钮时，可用 `/search 号码` 查询单张卡。
- Webhook 请求以由机器人 Token 派生的 `secret_token` 校验，并且只接受来自 `TG_CHAT_ID` 会话的按钮；`TG_CHAT_ID` 为群组时，群内任何成员都能点击。
- 自动延期的结果消息不带按钮，卡片已被看板自动延期。
- 启用 Webhook 后，Telegram 不再允许用 `getUpdates` 读取更新。如需重新查询 Chat ID，先点击「关闭 TG 按钮续期」；关闭后已发出的按钮会失效。
- 更换 `TG_BOT_TOKEN` 后，需要先关闭再重新启用一次。面板必须通过 HTTPS 访问，本地 `wrangler dev` 无法启用。

<a name="部署到-cloudflare全新安装"></a>

## 全新安装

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

## 从旧版升级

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

## 本地开发与检查

```sh
npm ci
npm run dev
npm test
npm run check
```

在项目根目录创建 `.dev.vars`，填入 `FRESH_INSTALL=true` 和测试机器人的 `TG_BOT_TOKEN`、`TG_CHAT_ID`；不要提交该文件。`npm run dev` 使用本地存储，但填写真实机器人配置后，获取验证码和触发通知会实际发送 TG 消息。可停止开发服务器或另开终端运行测试。

自动化测试完全使用本地数据和模拟 Telegram 响应，不会发送真实消息。`npm test` 包括日期边界、字段校验、并发与版本冲突、验证码隔离、迁移、通知重试、DOM 交互以及 workerd 集成测试。`npm run check` 还会执行 Wrangler dry-run，不上传代码。

依赖由 `package-lock.json` 固定。Miniflare 版本与锁定的 Wrangler 所用运行时一致；升级工具链时应同步更新并重新运行测试。

## 存储、认证与提醒

所有请求使用固定名称 `esim-panel-v2` 的 Durable Object。修改经过同一个串行队列，卡片列表更新使用 SQLite 事务。编辑、删除、导入和批量操作携带稳定的 `X-Data-Revision`，并保留 `If-Match` 兼容；基于旧快照的修改返回 409。独立版本头不会因中间层将 ETag 弱化为 `W/` 前缀而误报冲突。新增是独立插入，不会覆盖其他卡片。不要随意更换对象名称或移除绑定，否则会访问不同的数据空间。

验证码有效期 5 分钟，每个独立挑战最多输错 5 次，绑定请求 IP；网络变化后需重新获取。每 IP 60 秒可发送一次，面板每小时最多发送 60 次；验证另有 IP 频控。成功后验证码立即消费。会话最多有效 30 天，保存在浏览器 `sessionStorage`，退出会注销服务端会话并清理页面数据。

每天 UTC 02:00（北京时间 10:00），Cron 计算提醒并将通知与自动延期结果一起持久化。Alarm 逐条发送通知，文本按安全长度分段，并检查 HTTP 状态和 Telegram `ok` 字段。失败后退避重试，单个片段最多尝试 5 次；达到上限后保留失败记录并在面板中显示。正常响应已确认的通知不会再次发送；网络结果不明或进程在发送成功后中断时，仍可能出现重复消息，因为 Telegram 没有为此请求提供端到端幂等保证。

通知按“卡片 + 北京日期”去重，已发送和发送失败的记录都保留 35 天。投递或重试前会核对卡片的当前状态；卡片已删除、归档、静音或续期后，先前排队的旧提醒不会再发出。修复机器人配置后，点击面板中的“重试失败提醒”可重新发送仍有效的提醒。带有剩余天数、今天到期或过期天数的提醒只在生成的北京日期内有效；包含绝对日期的自动延期结果仍可跨天重试。

## 备份与数据模型

保存卡片后，面板会等待最新列表加载成功才允许导出。如果刷新失败，请点击「刷新」，核对修改后再导出。已成功加载的空列表也可以备份。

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

## 源码结构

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

HTML 中的静态事件声明在构建时转换为外部脚本监听器，部署页面不包含行内脚本。卡片事件使用委托监听器，用户字段按文本渲染。CSS、矢量图标、背景和备份库随 Worker 提供，国旗图片从第三方 CDN 加载。页面会响应系统的减少动态效果和降低透明度设置。

## 许可

[MIT](LICENSE)。请保留原作者与许可证信息。

[↑ 返回顶部](#esim-panel)
