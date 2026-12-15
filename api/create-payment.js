const ALLOWED_ORIGINS = new Set([
  'https://pleated.store',
  'https://www.pleated.store',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:5000',
  'http://127.0.0.1:5000'
]);

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://occlbnyyhnrslteklqgm.supabase.co';
const ALLOWED_IMAGE_BASE = `${SUPABASE_URL}/storage/v1/object/public/pleated-assets`;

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
    const { order_code, customer_name, customer_email, customer_phone, items, delivery_charge, payment_mode } = req.body || {};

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
    const isDeliveryAdvance = payment_mode === 'delivery_advance';
    const cleanAmount = isDeliveryAdvance
      ? cleanDelivery
      : Math.max(1, Math.round(itemsTotal + cleanDelivery));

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
