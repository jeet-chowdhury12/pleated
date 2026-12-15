# PLEATED — E-Commerce Automation Setup & Operations Guide

## 1. Current Integration Status
- **ZiniPay Delivery Advance & Full Payment** (`api/create-payment.js`, `supabase/functions/zinipay-webhook/index.ts`): Implemented. COD orders initiate ZiniPay for the delivery charge (`৳80` Dhaka / `৳130` outside) and verify amounts server-side.
- **Customer Thank-You & Invoice Emails** (`api/email.js`): Implemented using Resend (`EMAIL_PROVIDER_API_KEY`). Sends Order Received Thank-You + Invoice immediately when a customer enters their email, plus Payment Confirmed and Pathao Tracking emails. **Status: Awaiting `EMAIL_PROVIDER_API_KEY` in Vercel.**
- **Pathao Merchant API** (`api/pathao.js`): Implemented (OAuth token caching, duplicate consignment guard, COD remaining calculation, tracking lookup). **Status: Awaiting `PATHAO_CLIENT_ID`, `PATHAO_CLIENT_SECRET`, `PATHAO_USERNAME`, `PATHAO_PASSWORD`, `PATHAO_STORE_ID` in Vercel.**
- **ESC/POS Thermal Printer Bridge** (`printer-bridge/index.js`): Implemented (58mm/80mm LAN TCP or USB, duplicate-print guard, automatic retry queue). **Status: Awaiting local printer hardware & `ADMIN_API_SECRET`.**
- **Telegram Admin Bot** (`api/telegram-webhook.js`): Implemented (`/orders`, `/order`, inline buttons for Retry Pathao, Reprint, Track, Confirm).

## 2. Environment Variables (Vercel & Supabase)
Copy `.env.example` values into **Vercel → Project Settings → Environment Variables** and **Supabase → Edge Functions → Secrets**:
- `ZINI_API_KEY`, `ZINI_WEBHOOK_SECRET`
- `PATHAO_BASE_URL`, `PATHAO_CLIENT_ID`, `PATHAO_CLIENT_SECRET`, `PATHAO_USERNAME`, `PATHAO_PASSWORD`, `PATHAO_STORE_ID`
- `EMAIL_PROVIDER_API_KEY`, `EMAIL_FROM`
- `TELEGRAM_BOT_TOKEN`, `TELEGRAM_ADMIN_CHAT_ID`
- `ADMIN_API_SECRET`

## 3. Local Thermal Printer Bridge Installation
1. On the shop computer connected to the 58mm or 80mm thermal printer (USB or LAN):
   ```bash
   cd printer-bridge
   set PLEATED_API_BASE=https://www.pleated.store/api/b2-storage
   set ADMIN_API_SECRET=your_admin_secret
   set PRINTER_CONNECTION_TYPE=lan
   set PRINTER_ADDRESS=192.168.1.100:9100
   set PRINTER_WIDTH=80
   npm start
   ```
2. Keep it running in the background (e.g., Windows Task Scheduler or PM2).

## 4. Telegram Admin Webhook Setup
Register the webhook once with Telegram:
```bash
https://api.telegram.org/bot<TELEGRAM_BOT_TOKEN>/setWebhook?url=https://www.pleated.store/api/telegram-webhook
```

## 5. Recurring Service Costs (Approximate)
- **Vercel Hobby/Pro**: $0 (Hobby) or $20/mo (Pro)
- **Supabase Free/Pro**: $0 (Free) or $25/mo (Pro)
- **Resend Email**: $0/mo up to 3,000 emails/mo (Free tier)
- **ZiniPay & Pathao**: Standard per-transaction / per-parcel merchant fees only
