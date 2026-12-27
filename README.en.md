# eSIM Panel

[简体中文](README.md) · **English** · [日本語](README.ja.md)

Cloudflare Workers · SQLite Durable Objects · Telegram

**eSIM Panel** tracks expiry dates for eSIMs and physical SIM cards. Sign in with a code from Telegram and get a reminder when a number needs attention. Once you have topped up or sent the required SMS, record the renewal from the same message. The project builds on [Number-preservation](https://github.com/GeniusZeroTwo/Number-preservation). The dashboard and bot use Simplified Chinese; the steps below include the labels you will see.

[Fresh install](#fresh-install) · [Upgrade from KV](#upgrade-from-kv) · [Telegram renewals](#renew-from-telegram) · [Backups](#backups-and-card-data) · [Local development](#local-development)

> [!IMPORTANT]
> **Upgrading an existing KV-backed panel? Bind its original `ESIM_DB` namespace before the first deployment.** Export a backup, keep the original KV and stop editing the old panel. Cards are migrated to a Durable Object once; later changes are not written back to KV. You will need to sign in again.

## Features and limits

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

## Add a card by brand

1. Select **添加号码** (add a number), then search by brand or region. For example, the UK **giffgaff** preset fills in a 180-day interval and an activity that changes the balance.
2. Set the start date to the last time you actually topped up, sent an SMS or changed the balance. Check the calculated expiry date; for a monthly plan, use the actual billing date.
3. Open the BankNav source link in the form and check the carrier’s terms before saving. Enter the interval yourself if none is specified. A preset explicitly marked **无需保号** (no activity required) can be saved without an expiry date and will not trigger reminders or renewals.

The [preset catalogue](shared/phone-cards.js) is a snapshot dated 2026-09-26, not a live feed. It combines regional listings without duplicates and excludes the “platform cards” category and physical eSIM writing tools. The One NZ preset distinguishes the initial four years from subsequent yearly top-ups.

## Renew from Telegram

1. With `TG_BOT_TOKEN` and `TG_CHAT_ID` configured on the Worker, sign in to the deployed HTTPS dashboard and select **启用 TG 按钮续期** (enable Telegram renewal buttons). This registers `/api/telegram/webhook` on your site for button callbacks and bot commands.
2. After completing the carrier’s required activity, choose **从到期日续期** to add a cycle to the *previous expiry date*, or **从今天续期** to add it to *today*. The buttons appear on advance, due-today and overdue reminders, not on automatic-extension results.
3. The bot shows the new date, updates the original message and removes the buttons. The dashboard records Telegram as the source.

Renewing (even to the same date), undoing a renewal, archiving a card or changing its number, expiry date, cycle, fee or currency invalidates old buttons. Turning the feature off and back on leaves old buttons disabled. Use `/search` with the phone number to get fresh buttons for a single card.

In the configured chat, use `/due` for upcoming and overdue cards, `/stats` for totals, `/list` for active cards, or `/search keyword` to find a card.

The webhook checks a `secret_token` derived from the bot token and only accepts actions from `TG_CHAT_ID`. **If you use a group, every member can press the buttons.** While a webhook is active, Telegram’s `getUpdates` is unavailable. Select **关闭 TG 按钮续期** to disable it before looking up a chat ID again; previously sent buttons will stop working. After rotating the bot token, turn the feature off and on again. The local HTTP server started by `wrangler dev` cannot be used as this webhook.

## Fresh install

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

## Upgrade from KV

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

## Local development

```sh
npm ci
npm run dev
npm test
npm run check
```

Create an untracked `.dev.vars` at the project root with `FRESH_INSTALL=true` and a test bot’s `TG_BOT_TOKEN` and `TG_CHAT_ID`. The dev server uses local storage, but requesting a code or triggering a notification with real bot credentials **sends a real message**. Stop the dev server or open another terminal to run the checks.

The automated tests use local data and mock Telegram responses. They cover calendar boundaries, validation, concurrent writes and revision conflicts, login-code isolation, migration, notification retries, DOM interactions and the workerd runtime. `npm run check` also runs a Wrangler dry run without uploading. `package-lock.json` pins the dependencies; update Miniflare and Wrangler together and rerun the tests when changing the toolchain.

## Storage, sign-in and delivery

- **Storage.** Requests use one Durable Object named `esim-panel-v2`. Writes are serialized and card-list changes use SQLite transactions. Edits, deletes, imports and batch operations use `X-Data-Revision` (`If-Match` is also supported). A stale write returns HTTP 409; reload before retrying. A separate revision header avoids false conflicts from proxies that weaken ETags. New cards are inserted independently. Changing the object name or dropping the binding can point the panel away from its data.
- **Sign-in.** A code lasts 5 minutes, is tied to the requesting IP and is consumed after use or 5 wrong attempts. If your network changes, request a new code. Requests are limited to one per IP per 60 seconds and 60 per panel per hour; verification has a separate IP limit. Sessions last up to 30 days. The browser stores its token in `sessionStorage`; signing out revokes the server session and clears the page data.
- **Delivery.** Cron persists reminders and automatic extensions together. A Durable Object alarm sends one message part at a time and checks both the HTTP status and Telegram’s `ok` field. Each part gets up to 5 attempts with backoff. Confirmed sends are not repeated, but a lost response or an interruption after sending can still cause a duplicate.
- **Retries.** Notices are deduplicated by card and Beijing calendar date. Sent and failed records are kept for 35 days. Each attempt rechecks the card: old alerts are skipped after deletion, archiving, muting or renewal. After fixing the bot settings, select **重试失败提醒** to retry alerts that are still valid. Relative-date reminders are valid only on the day they were generated; automatic-extension results with an absolute date can be retried on later days.

## Backups and card data

After you save a change, the dashboard waits for the updated card list before allowing export. If the reload fails, select **刷新** (refresh) and check your changes before exporting. You can also back up a successfully loaded empty list.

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

## Source layout

| Path | Responsibility |
| --- | --- |
| `web/index.html`, `web/styles.css`, `web/scenery.svg` | Page markup, styles and glass backdrop |
| `web/app.js`, `web/flags.js` | Interactions, backups and country flags |
| `shared/phone-cards.js` | Static BankNav preset catalogue |
| `shared/currencies.js` | Static list of ISO 4217 currency codes |
| `shared/dates.js`, `shared/costs.js` | Calendar rules, per-currency totals and CNY estimates |
| `worker/entry.js` | HTTP entry point, static assets, same-origin rules and Cron |
| `worker/store.js` | Durable Object, migration, authentication, transactions and notification state |
| `worker/validation.js`, `worker/telegram.js` | Input validation, Telegram delivery and renewal buttons |
| `scripts/build.mjs`, `scripts/icons.mjs` | Builds local icons, CSS and the static asset module |
| `tests/` | Regression and Workers runtime tests |

At build time, static HTML event handlers become external script listeners, so the deployed page has no inline scripts. Card events use delegation, and user fields render as text. The Worker serves the CSS, vector icons, backdrop and backup library. Flag images load from a third-party CDN. The interface respects system preferences for reduced motion and transparency.

## License

[MIT](LICENSE). Retain the original attribution and license notice.

[↑ Back to top](#esim-panel)
