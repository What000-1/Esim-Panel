# eSIM Panel

**简体中文** · [English](README.en.md) · [日本語](README.ja.md)

管理 eSIM 和实体 SIM 的到期日与费用，通过 Telegram 接收提醒、登记续期。

[网页部署](#cloudflare-网页部署) · [本地部署](#本地部署) · [旧版升级](#从旧版升级) · [使用指南](docs/usage.md)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/dashboard-dark.png">
  <img src="docs/screenshots/dashboard.png" alt="eSIM 保号看板，按到期状态筛选号码，查看剩余天数和预估年费" width="100%">
</picture>

<details>
<summary>手机端截图 · 登录、看板、续期</summary>

<p align="center">
  <img src="docs/screenshots/mobile-login.png" alt="通过 Telegram 六位验证码登录" width="31%">
  <img src="docs/screenshots/mobile-dashboard.png" alt="手机端号码列表和到期提醒" width="31%">
  <img src="docs/screenshots/mobile-renew.png" alt="选择续期起算日并记录费用" width="31%">
</p>

</details>

## 部署前准备

> [!WARNING]
> **旧版用户请先看[升级步骤](#从旧版升级)。** 面板只在首次初始化时从 KV 导入卡片。

### Telegram 机器人

1. 向 [@BotFather](https://t.me/BotFather) 发送 `/newbot`，创建机器人并保存返回的 `TG_BOT_TOKEN`。
2. 私聊新机器人，发送 `/start`。
3. 将 `https://api.telegram.org/bot<TOKEN>/getUpdates` 中的 `<TOKEN>` 替换为机器人 Token，在浏览器隐私窗口打开。找到 [getUpdates](https://core.telegram.org/bots/api#getupdates) 返回的 `/start` 消息，复制 `message.chat.id` 作为 `TG_CHAT_ID`。

登录验证码会发到这个会话。建议使用个人私聊，切勿将 Token 提交到 GitHub。

### 新装配置

在 Fork 或克隆的仓库中编辑 [wrangler.toml](wrangler.toml)。

1. 将顶部的 `name` 改为账号下未使用的 Worker 名称，例如 `my-esim-panel`。
2. 用下面的配置替换文件末尾整个 `[[kv_namespaces]]` 块，包括 `binding` 和 `id` 两行。

```toml
[vars]
FRESH_INSTALL = "true"
```

保留 `ESIM_STORE`、`[[migrations]]` 和 `[triggers]`。首次部署会创建 SQLite Durable Object，无需手动创建 KV 或 D1。

## Cloudflare 网页部署

1. [Fork 本仓库](https://github.com/What000-1/Esim-Panel/fork)，在 GitHub 网页上按[新装配置](#新装配置)修改 `wrangler.toml`，提交到 `main`。
2. 打开 [Cloudflare 控制台](https://dash.cloudflare.com/)，进入 **Workers & Pages → Create application → GitHub**，授权并选择刚才的 Fork。
3. 按下表填写[构建设置](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/)，点击 **Save and Deploy**。

   | 设置项 | 填写内容 |
   | --- | --- |
   | Worker 名称 | 与 `wrangler.toml` 中的 `name` 完全一致 |
   | 生产分支 | `main` |
   | 根目录 | 保持默认，使用仓库根目录 |
   | Build command | 留空，Wrangler 会自动执行 `npm run build` |
   | Deploy command | `npm run deploy` |

4. 部署成功后，打开该 Worker 的 **Settings → Variables and Secrets → Add**。将 [Telegram 配置](#telegram-机器人)中的 `TG_BOT_TOKEN` 和 `TG_CHAT_ID` 分别保存为 [Secret](https://developers.cloudflare.com/workers/configuration/secrets/)，点击 **Deploy**。请勿填在 Build 设置中。
5. 打开 Worker 的 `workers.dev` 地址，[验证登录和推送](#登录验证)。后续推送到 `main` 会自动部署。

## 本地部署

安装 Git 和 [Node.js](https://nodejs.org/) 22 或更高版本，推荐 Node.js 24。

```sh
git clone https://github.com/What000-1/Esim-Panel.git
cd Esim-Panel
npm ci
```

在项目根目录按[新装配置](#新装配置)修改 `wrangler.toml`，再选择运行方式。

### 仅在本机运行

在项目根目录新建 `.dev.vars`，填入 [Telegram 机器人配置](#telegram-机器人)。

```dotenv
TG_BOT_TOKEN="你的机器人 Token"
TG_CHAT_ID="你的私聊 ID"
```

启动本地服务后，打开终端显示的地址，默认是 [http://localhost:8787](http://localhost:8787)。

```sh
npm run dev
```

[本地运行](https://developers.cloudflare.com/workers/local-development/)使用独立存储，仍会发送真实 Telegram 消息。本机不会自动执行定时提醒，Telegram 续期按钮需要公网 HTTPS 地址。

### 从本机发布到 Cloudflare

在项目根目录逐条执行。浏览器授权后核对账号，检查通过再发布。最后两条命令会分别提示输入线上密钥，`.dev.vars` 仅供本地使用。

```sh
npx wrangler login
npx wrangler whoami
npm run check
npm run deploy
npx wrangler secret put TG_BOT_TOKEN
npx wrangler secret put TG_CHAT_ID
```

打开部署命令输出的 `workers.dev` 地址。后续更新保留原 Worker 名称，执行 `npm run deploy` 即可。

## 登录验证

1. 点击「获取验证码」，输入 Telegram 收到的 6 位数字，登录面板。
2. 添加一个号码，刷新后确认记录仍在。点击「提醒设置 → 发送测试消息」，确认机器人能正常推送。

线上每天北京时间 **10:00** 检查到期情况。**自动延期只更新看板日期，不会代为充值或发送短信。**

## 从旧版升级

1. 在旧版导出加密备份，保存密码并暂停编辑。
2. 保留原 Worker 名称和迁移历史，将 `wrangler.toml` 中 `ESIM_DB` 的 `id` 改为**原 KV 命名空间 ID**。保留 `ESIM_STORE` 和 `v2-sqlite-store` 迁移，**不要设置 `FRESH_INSTALL=true`**。
3. 在原 Worker 的 **Settings → Builds → Connect** [连接仓库](https://developers.cloudflare.com/workers/ci-cd/builds/)，推送到生产分支触发部署。也可[从本机发布](#从本机发布到-cloudflare)。如果原 KV 已保存 Telegram 配置，可跳过两条 `secret put` 命令。
4. 重新登录，核对卡片数量、到期日和待修正记录。保留原 KV，后续改动只写入 Durable Object。

---

基于 [Number-preservation](https://github.com/GeniusZeroTwo/Number-preservation) 改进 · [MIT 许可证](LICENSE)
