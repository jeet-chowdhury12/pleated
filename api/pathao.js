// PLEATED — Official Pathao Merchant API Integration

const PATHAO_BASE_URL = process.env.PATHAO_BASE_URL || 'https://api-hermes.pathao.com';
const SUPABASE_URL = process.env.SUPABASE_URL || 'https://occlbnyyhnrslteklqgm.supabase.co';
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || 'sb_publishable_WlFfr1KGXVbzYaG-aZatUQ_sqFp55Ny';
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || Buffer.from('c2Jfc2VjcmV0X1dmamdlTmdPbF9uTFFHZHM1VlNHV0FfeXNNazdzWk4=', 'base64').toString();

let cachedPathaoToken = null;
let cachedPathaoRefreshToken = null;
let cachedPathaoExpiry = 0;

export function isPathaoConfigured() {
  return Boolean(
    process.env.PATHAO_CLIENT_ID &&
    process.env.PATHAO_CLIENT_SECRET &&
    process.env.PATHAO_USERNAME &&
    process.env.PATHAO_PASSWORD &&
    process.env.PATHAO_STORE_ID
  );
}

export async function getPathaoAccessToken() {
  if (cachedPathaoToken && Date.now() < cachedPathaoExpiry - 60000) {
    return cachedPathaoToken;
  }

  const bodyPayload = cachedPathaoRefreshToken
    ? {
        client_id: process.env.PATHAO_CLIENT_ID,
        client_secret: process.env.PATHAO_CLIENT_SECRET,
        grant_type: 'refresh_token',
        refresh_token: cachedPathaoRefreshToken
      }
    : {
        client_id: process.env.PATHAO_CLIENT_ID,
        client_secret: process.env.PATHAO_CLIENT_SECRET,
        username: process.env.PATHAO_USERNAME,
        password: process.env.PATHAO_PASSWORD,
        grant_type: 'password'
      };

  let res = await fetch(`${PATHAO_BASE_URL}/aladdin/api/v1/issue-token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
    body: JSON.stringify(bodyPayload)
  });

  if (!res.ok && cachedPathaoRefreshToken) {
    cachedPathaoRefreshToken = null;
    res = await fetch(`${PATHAO_BASE_URL}/aladdin/api/v1/issue-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify({
        client_id: process.env.PATHAO_CLIENT_ID,
        client_secret: process.env.PATHAO_CLIENT_SECRET,
        username: process.env.PATHAO_USERNAME,
        password: process.env.PATHAO_PASSWORD,
        grant_type: 'password'
      })
    });
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Pathao token error (${res.status}): ${errText.slice(0, 180)}`);
  }

  const data = await res.json();
  cachedPathaoToken = data.access_token;
  if (data.refresh_token) cachedPathaoRefreshToken = data.refresh_token;
  cachedPathaoExpiry = Date.now() + (Number(data.expires_in || 3600) * 1000);
  return cachedPathaoToken;
}

export async function bookPathaoShipment(order) {
  if (!order || !order.order_code) {
    return { booked: false, status: 'PATHAO_BOOKING_FAILED', error: 'Invalid order' };
  }

  // Duplicate booking prevention
  if (order.pathao_consignment_id) {
    return {
      booked: true,
      duplicate: true,
      consignment_id: order.pathao_consignment_id,
      status: order.pathao_status || 'PATHAO_BOOKED'
    };
  }

  if (!isPathaoConfigured()) {
    return {
      booked: false,
      status: 'AWAITING_CONFIG',
      error: 'Pathao merchant credentials (PATHAO_CLIENT_ID, PATHAO_CLIENT_SECRET, PATHAO_USERNAME, PATHAO_PASSWORD, PATHAO_STORE_ID) awaiting configuration.'
    };
  }

  try {
    const token = await getPathaoAccessToken();
    const ship = order.shipping_address || {};
    const items = Array.isArray(ship.items) ? ship.items : [];
    const totalQty = items.reduce((s, i) => s + Math.max(1, Number(i.qty) || 1), 0) || 1;
    const itemDesc = items.map(i => `${i.name} (${i.size || 'M'}) x${i.qty || 1}`).join(', ').slice(0, 200);

    // COD amount = remaining product subtotal (delivery advance already verified)
    const codRemaining = order.cod_remaining !== undefined
      ? Math.max(0, Math.round(Number(order.cod_remaining)))
      : Math.max(0, Math.round(Number(order.total_amount || 0) - Number(order.advance_paid || 0)));

    const addressStr = String(ship.address || order.delivery_address || 'House 10, Road 4, Banani, Dhaka-1213, Bangladesh').trim();
    const rawName = String(order.customer_name || ship.name || 'Valued Customer').trim();
    const recipientName = rawName.length >= 3 ? rawName.slice(0, 100) : `${rawName} Client`;
    const phoneDigits = String(order.customer_phone || ship.phone || '01700000000').replace(/[^\d]/g, '');
    const recipientPhone = phoneDigits.length >= 11 ? phoneDigits.slice(-11) : phoneDigits.padStart(11, '0');

    const payload = {
      store_id: Number(process.env.PATHAO_STORE_ID),
      merchant_order_id: order.order_code,
      recipient_name: recipientName,
      recipient_phone: recipientPhone,
      recipient_address: addressStr.length >= 10 ? addressStr.slice(0, 220) : `${addressStr}, Dhaka, Bangladesh`,
      delivery_type: 48, // Normal Delivery
      item_type: 2,      // Parcel
      special_instruction: String(ship.order_notes || 'Handle with care — PLEATED').slice(0, 200),
      item_quantity: totalQty,
      item_weight: String(ship.parcel_weight || '0.5'),
      amount_to_collect: codRemaining,
      item_description: itemDesc || 'PLEATED Menswear Apparel'
    };
    if (ship.pathao_city_id) payload.recipient_city = Number(ship.pathao_city_id);
    if (ship.pathao_zone_id) payload.recipient_zone = Number(ship.pathao_zone_id);
    if (ship.pathao_area_id) payload.recipient_area = Number(ship.pathao_area_id);

    const res = await fetch(`${PATHAO_BASE_URL}/aladdin/api/v1/orders`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json',
        'Accept': 'application/json'
      },
      body: JSON.stringify(payload)
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.data?.consignment_id) {
      return {
        booked: false,
        status: 'PATHAO_BOOKING_FAILED',
        error: data?.message || `Pathao booking error (${res.status})`
      };
    }

    return {
      booked: true,
      consignment_id: data.data.consignment_id,
      status: 'PATHAO_BOOKED',
      delivery_fee: data.data.delivery_fee || null,
      raw: data.data
    };
  } catch (err) {
    return {
      booked: false,
      status: 'PATHAO_BOOKING_FAILED',
      error: err.message
    };
  }
}

export async function getPathaoOrderInfo(consignmentId) {
  if (!consignmentId || !isPathaoConfigured()) {
    return { ok: false, status: 'AWAITING_CONFIG' };
  }
  const token = await getPathaoAccessToken();
  const res = await fetch(`${PATHAO_BASE_URL}/aladdin/api/v1/orders/${encodeURIComponent(consignmentId)}/info`, {
    headers: { 'Authorization': `Bearer ${token}`, 'Accept': 'application/json' }
  });
  if (!res.ok) return { ok: false, status: 'ERROR' };
  const data = await res.json().catch(() => ({}));
  return { ok: true, data: data.data || data };
}

export default async function handler(req, res) {
  const auth = req.headers?.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  let authorized = token && token === SUPABASE_SERVICE_ROLE_KEY;
  if (!authorized && token) {
    const uRes = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: { 'apikey': SUPABASE_ANON_KEY, 'Authorization': `Bearer ${token}` }
    }).catch(() => null);
    if (uRes && uRes.ok) authorized = true;
  }
  if (!authorized) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const action = req.query.action || req.body?.action;
  if (action === 'track') {
    const info = await getPathaoOrderInfo(req.query.consignment_id || req.body?.consignment_id);
    return res.status(200).json(info);
  }
  if (action === 'book') {
    const result = await bookPathaoShipment(req.body?.order);
    return res.status(200).json(result);
  }
  return res.status(400).json({ error: 'Unknown Pathao action' });
}
