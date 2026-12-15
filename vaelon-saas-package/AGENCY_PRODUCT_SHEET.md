# Vaelon — Luxury E-Commerce & Automation SaaS Suite

**Developed by [Vaelon](https://vaelon.vercel.app/)**

A turnkey, mobile-first luxury e-commerce storefront + automated operations SaaS built for apparel & lifestyle brands in Bangladesh.

---

## Included Modules

### 1. Luxury Storefront (Mobile-First PWA-Ready)
- Editorial hero, auto-slideshow product cards with multi-color swatches, rounded UI, and instant category/stock filters.
- Per-size & per-color inventory tracking (`STOCK OUT` badges, low-stock notices, wishlist/saved wardrobe).
- Dedicated 2-column checkout with `+880` phone validation, Dhaka (`৳80`) / Outside Dhaka (`৳130`) delivery rules, and Supabase Coupon engine.
- Thermal Receipt Printer order confirmation animation with downloadable PNG receipt + mobile Web Notifications.
- Self-service Order Tracking (`order_code` + last 4 phone digits verification).

### 2. Admin Ledger SaaS (Installable PWA)
- Installable on iOS, Android, and Desktop (`admin-manifest.json` + `admin-sw.js`) or exportable as standalone HTML.
- Live Dashboard with Revenue, Orders, Low-Stock Alarms (`<= 10` units), and auto-polling (`15s`).
- Product, Color Variant, Category, Discount, and Per-Size Stock Manager.
- PIN-locked Cloud & Storage console + built-in **Email HTML Template Editor** with live preview.
- Built-in SaaS subscription lock timer & agency attribution.

### 3. End-to-End Backend Automations
- **ZiniPay Gateway**: Full online payment & COD delivery-advance verification.
- **Pathao Merchant API**: OAuth token/refresh caching, auto-booking on verified orders, consignment ID storage, duplicate-booking prevention, and live tracking.
- **Resend Email Invoices**: Automated Thank-You & Invoice emails, Payment Confirmation, and Pathao Dispatch updates using customizable HTML templates.
- **Telegram Admin Bot**: Multi-recipient order alerts + inline admin commands (`/orders`, `/order`, Retry Pathao, Reprint, Track, Confirm).
- **ESC/POS Thermal Printer Bridge (`printer-bridge/`)**: Local Node.js print agent for 58mm/80mm USB & LAN thermal printers with retry queue.

---

## Packaging a New Client Storefront
Run from the repo root:
```bash
node vaelon-saas-package/setup-client.mjs <client-slug> "<BRAND NAME>" https://clientdomain.com
```
This generates a clean, white-labeled client folder under `clients/<client-slug>/` with zero PLEATED secrets copied over.

## Client Monthly Infrastructure Costs (Typical)
- **Vercel Hosting**: $0 (Hobby) / $20/mo (Pro)
- **Supabase Database & Storage**: $0 (Free) / $25/mo (Pro)
- **Resend Transactional Email**: $0/mo up to 3,000 emails
- **ZiniPay & Pathao**: Standard merchant transaction/parcel fees only
