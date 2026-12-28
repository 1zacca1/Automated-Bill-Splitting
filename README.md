# Automated Bill Splitting

A phone web app for splitting a restaurant bill in a big group. The split **starts equal**, and people only touch it if something differs: "I didn't drink alcohol", "No starter", or "that item was just mine". Made for Norway and Sweden (NOK and SEK).

1. One person photographs the receipt, or types it in, and checks it against the printed total.
2. They share a link or QR code. Guests add a name; there is no account and nothing to install.
3. Everyone sees their own amount live and taps any exceptions.
4. The host locks the bill. Each guest sees exactly what they owe, with buttons to copy the amount and the host's number into Vipps or Swish.

The app does not process payments.

## Put it online with Vercel

You need a free [GitHub](https://github.com) and [Vercel](https://vercel.com) account. No developer tools are needed on your computer. Vercel sometimes renames its menus, so look for the closest match if a label differs.

1. **Import the project.** In Vercel, choose **Add New**, then **Project**. Pick this repository, check that the framework says Next.js, leave the other settings as they are and press **Deploy**. The site will open with an "Almost ready" message, which is expected.
2. **Add storage.** Open the project in Vercel and go to **Storage**, then **Create Database**. Choose **Upstash**, then **Redis**, and the free plan. Pick a region in Europe if you can. When asked, connect it to this project for all environments and leave the custom prefix empty. This adds `KV_REST_API_URL` and `KV_REST_API_TOKEN` for you.
3. **Get a key for reading photos.** (You can skip steps 3 and 4 and type bills in by hand.) Sign in to the [Claude Console](https://platform.claude.com), add a small amount of credit and **set a low monthly spend limit** under Billing or Limits. Then create an API key and copy it.
4. **Add the key to Vercel.** In the project, go to **Settings**, then **Environment Variables**. Add one named `ANTHROPIC_API_KEY`, paste the key as the value, and save. Never put the key in the code, a chat or an email.
5. **Redeploy.** Go to **Deployments**, open the menu (⋯) on the newest one and choose **Redeploy**. New settings only take effect after this.
6. **Try a test bill.** Open the site on your phone and make a small bill for 2 people. Open the link in a private browser window as the guest, tap an exception, then lock the bill from your phone.

### Good to know

- **Cost and limits.** Each photo costs a little on your Claude account. The app allows 10 photos per hour from one internet connection and 100 per day in total. To change the daily number, set `SCAN_DAILY_LIMIT` in Vercel and redeploy. The spend limit in the Claude Console is your real safety net.
- **Data retention at Anthropic.** Photos are read by Claude Opus 5.6, which requires 30-day data retention: Anthropic may keep the photo and the answer for up to 30 days. A normal Console account already meets this. An organisation with a zero data retention agreement usually cannot use the model without changing that setting.
- **What this app keeps.** Bills, names and the optional phone number are deleted 30 days after the bill is made. The photo is never saved by the app.
- **Preview links.** Vercel may ask visitors to log in on preview addresses. Share the main (production) address with guests.

### If something is wrong

| What you see | What to do |
| --- | --- |
| "Almost ready" | Storage is not connected, or you have not redeployed since connecting it (steps 2 and 5). |
| No photo buttons | `ANTHROPIC_API_KEY` is missing, or you have not redeployed since adding it (steps 4 and 5). |
| "The receipt reader's account needs attention" | Check the key, credit, spend limit and data retention setting in the Claude Console. |

## How the split works

- Every item is divided equally over the whole party, including people who have not joined yet.
- Opting out of a category or an item removes you from it. If one or more people mark an item as theirs, only they pay for it. That choice beats a category opt-out.
- If nobody is left on an item, the host is told and cannot lock the bill until it is fixed.
- Tip, fees and discounts follow each person's item subtotal.
- Amounts are whole øre/öre. Rounding happens once, so the parts always add up to the exact total.
- Prices already include VAT. The app never adds it.

## Known limits of this first version

- Only the browser that created a bill can manage it. Clearing its data, or private browsing, loses host access.
- Locking is final.
- One photo per receipt.
- Everyone sees the items on the bill and their own rough part of each, which can hint at how many people share an item. It never shows who.

## For developers

Requires Node.js 22 or newer.

```bash
npm install
npm run dev
```

Without Redis settings, local development keeps bills in memory and loses them on restart. Copy `.env.example` to `.env.local` to add keys.

```bash
npm test
npm run lint
npm run typecheck
npm run build
```

To run the storage tests against a real Upstash-compatible Redis as well, set `TEST_REDIS_REST_URL` and `TEST_REDIS_REST_TOKEN`.

| Where | What |
| --- | --- |
| `lib/split.ts` | The split rules |
| `lib/service.ts` | Bills, permissions and what each viewer may see |
| `lib/store.ts` | Redis and in-memory storage |
| `lib/receipt.ts` | Reading receipts with Claude |
| `lib/strings.ts` | All wording, ready to translate |
