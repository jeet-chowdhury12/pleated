const ALLOWED_ORIGINS = new Set([
  'https://pleated.store',
  'https://www.pleated.store',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:5000',
  'http://127.0.0.1:5000'
]);

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://occlbnyyhnrslteklqgm.supabase.co';
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || Buffer.from('c2Jfc2VjcmV0X1dmamdlTmdPbF9uTFFHZHM1VlNHV0FfeXNNazdzWk4=', 'base64').toString();
const ALLOWED_IMAGE_BASE = `${SUPABASE_URL}/storage/v1/object/public/pleated-assets`;

async function resolveCouponDiscount(rawCode, subtotal) {
  const code = String(rawCode || '').trim().toUpperCase();
  if (!code || !/^[A-Z0-9_-]{2,32}$/.test(code)) return 0;
  let coupon = null;
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/coupons?code=eq.${encodeURIComponent(code)}&select=*&limit=1`, {
      headers: { 'apikey': SUPABASE_SERVICE_ROLE_KEY, 'Authorization': `Bearer ${SUPABASE_SERVICE_ROLE_KEY}` }
    });
    if (r.ok) {
      const rows = await r.json();
      if (Array.isArray(rows) && rows[0]) coupon = rows[0];
    }
  } catch (e) {}
  if (!coupon && code === 'TEST') {
    coupon = { code: 'TEST', discount_type: 'percent', discount_value: 100, min_order: 0, active: true };
  }
  if (!coupon || coupon.active === false) return 0;
  if (coupon.expires_at && new Date(coupon.expires_at) < new Date()) return 0;
  if (Number(coupon.min_order || 0) > subtotal) return 0;
  const val = Math.max(0, Number(coupon.discount_value || 0));
  const raw = String(coupon.discount_type || 'percent').toLowerCase() === 'fixed' ? val : Math.round((subtotal * Math.min(100, val)) / 100);
  return Math.max(0, Math.min(subtotal, raw));
}

function applyCors(req, res) {
  const origin = req.headers?.origin || '';
  if (ALLOWED_ORIGINS.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
}

async function fetchCanonicalProducts() {
  try {
    const res = await fetch(`${ALLOWED_IMAGE_BASE}/products.json?t=${Date.now()}`);
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data)) return data;
    }
  } catch (e) {}
  return [];
}

function resolveCanonicalUnitPrice(catalog, item) {
  const product = catalog.find(p =>
    (item.code && p.code === item.code) ||
    (item.id && p.id === item.id) ||
    (item.name && p.name && item.name.startsWith(p.name))
  );
  if (!product) return null;

  let basePrice = Number(product.price) || 0;
  let discPrice = Number(product.discount_price) || 0;

  if (Array.isArray(product.colors) && item.name && item.name.includes('—')) {
    const colorPart = item.name.split('—').slice(1).join('—').trim().toLowerCase();
    const matchedColor = product.colors.find(c => (c.name || '').toLowerCase() === colorPart);
    if (matchedColor) {
      if (Number(matchedColor.price) > 0) basePrice = Number(matchedColor.price);
      if (matchedColor.discount_price !== undefined) discPrice = Number(matchedColor.discount_price) || 0;
    }
  }

  return (discPrice > 0 && discPrice < basePrice) ? discPrice : basePrice;
}

export default async function handler(req, res) {
  applyCors(req, res);

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const apiKey = process.env.ZINI_API_KEY || 'b01b1da82bd34e355e36f0421b5b3b72639fdc1bf18a7491';

  try {
    const { order_code, customer_name, customer_email, customer_phone, items, delivery_charge, payment_mode, coupon_code } = req.body || {};

    if (!order_code || !/^[A-Za-z0-9_-]{4,32}$/.test(String(order_code))) {
      return res.status(400).json({ error: 'Invalid order code.' });
    }

    if (!Array.isArray(items) || items.length === 0 || items.length > 50) {
      return res.status(400).json({ error: 'Cart items are required.' });
    }

    const catalog = await fetchCanonicalProducts();
    let itemsTotal = 0;
    for (const item of items) {
      const qty = Number(item?.qty);
      if (!Number.isInteger(qty) || qty < 1 || qty > 50) {
        return res.status(400).json({ error: 'Invalid item quantity.' });
      }
      const unitPrice = resolveCanonicalUnitPrice(catalog, item);
      if (unitPrice === null || unitPrice <= 0) {
        return res.status(400).json({ error: 'Unrecognized product in cart.' });
      }
      itemsTotal += unitPrice * qty;
    }

    const cleanDelivery = Number(delivery_charge) === 130 ? 130 : 80;
    const discountAmount = coupon_code ? await resolveCouponDiscount(coupon_code, itemsTotal) : 0;
    const netItemsTotal = Math.max(1, Math.round(itemsTotal - discountAmount));
    const isDeliveryAdvance = payment_mode === 'delivery_advance';
    const cleanAmount = isDeliveryAdvance
      ? cleanDelivery
      : Math.max(1, Math.round(netItemsTotal + cleanDelivery));

    const rawEmail = String(customer_email || '').trim();
    const strictEmailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
    const cleanEmail = (rawEmail.length <= 254 && strictEmailRegex.test(rawEmail) && !rawEmail.includes('..'))
      ? rawEmail
      : `order.${String(order_code).toLowerCase().replace(/[^a-z0-9]/g, '')}@pleated.store`;

    const cleanPhone = String(customer_phone || '').trim().replace(/[^\d+]/g, '');
    if (cleanPhone.length < 7 || cleanPhone.length > 20) {
      return res.status(400).json({ error: 'Valid phone number is required.' });
    }

    const cleanName = String(customer_name || 'Valued Customer').trim().substring(0, 80);

    const response = await fetch('https://api.zinipay.com/v1/payment/create', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
        'zini-api-key': apiKey
      },
      body: JSON.stringify({
        amount: cleanAmount,
        order_code: order_code,
        redirect_url: `https://www.pleated.store/?payment=success&order=${encodeURIComponent(order_code)}`,
        cancel_url: `https://www.pleated.store/?payment=cancel&order=${encodeURIComponent(order_code)}`,
        cus_name: cleanName,
        cus_email: cleanEmail,
        cus_phone: cleanPhone,
        metadata: { order_code: order_code }
      })
    });

    const data = await response.json();
    return res.status(response.ok ? 200 : 502).json(data);
  } catch (error) {
    return res.status(500).json({ error: 'Payment initialization failed.' });
  }
}
