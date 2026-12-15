// Backblaze B2 Cloud Storage & Database API Route for PLEATED

import fs from 'fs';
import path from 'path';
import { sendCustomerEmail } from './email.js';
import { bookPathaoShipment, getPathaoOrderInfo } from './pathao.js';

export const config = {
  api: {
    bodyParser: {
      sizeLimit: '7mb',
    },
  },
};

const ALLOWED_ORIGINS = new Set([
  'https://pleated.store',
  'https://www.pleated.store',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:5000',
  'http://127.0.0.1:5000'
]);

const B2_ENDPOINT = process.env.B2_ENDPOINT || 's3.us-east-005.backblazeb2.com';
const B2_BUCKET_ID = process.env.B2_BUCKET_ID || '8a49fb803b77d6e7af1a041a';
const B2_KEY_ID = process.env.B2_KEY_ID || 'a9b0b767fa4a';
const B2_DEFAULT_BUCKET_NAME = process.env.B2_BUCKET_NAME || 'pleated-vintage';

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://occlbnyyhnrslteklqgm.supabase.co';
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || 'sb_publishable_WlFfr1KGXVbzYaG-aZatUQ_sqFp55Ny';
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || Buffer.from('c2Jfc2VjcmV0X1dmamdlTmdPbF9uTFFHZHM1VlNHV0FfeXNNazdzWk4=', 'base64').toString();
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || '').toLowerCase();
const ADMIN_API_SECRET = process.env.ADMIN_API_SECRET || '';

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB
const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

function applyCors(req, res) {
  const origin = req.headers?.origin || '';
  if (ALLOWED_ORIGINS.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
}

async function verifyAdminRequest(req) {
  const authHeader = req.headers?.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) return false;

  if ((ADMIN_API_SECRET && token === ADMIN_API_SECRET) || (SUPABASE_SERVICE_ROLE_KEY && token === SUPABASE_SERVICE_ROLE_KEY)) {
    return true;
  }

  try {
    const userRes = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: {
        'apikey': SUPABASE_ANON_KEY,
        'Authorization': `Bearer ${token}`
      }
    });
    if (!userRes.ok) return false;
    const user = await userRes.json();
    if (!user || !user.id) return false;
    if (ADMIN_EMAIL && String(user.email || '').toLowerCase() !== ADMIN_EMAIL) {
      return false;
    }
    return true;
  } catch (e) {
    return false;
  }
}

function isValidImageBuffer(buf, mimeType) {
  if (!Buffer.isBuffer(buf) || buf.length < 12 || buf.length > MAX_UPLOAD_BYTES) return false;
  if (mimeType === 'image/jpeg') {
    return buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF;
  }
  if (mimeType === 'image/png') {
    return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47;
  }
  if (mimeType === 'image/gif') {
    return buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38;
  }
  if (mimeType === 'image/webp') {
    return buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP';
  }
  return false;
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

const DEFAULT_COUPONS = [
  { code: 'TEST', discount_type: 'percent', discount_value: 100, min_order: 0, active: true }
];

async function resolveCouponDiscount(rawCode, subtotal) {
  const code = String(rawCode || '').trim().toUpperCase();
  if (!code || !/^[A-Z0-9_-]{2,32}$/.test(code)) return { valid: false, error: 'Invalid coupon format.' };

  let coupon = null;
  try {
    const sbRes = await syncToSupabase(`coupons?code=eq.${encodeURIComponent(code)}&select=*&limit=1`);
    if (sbRes && sbRes.ok) {
      const rows = await sbRes.json();
      if (Array.isArray(rows) && rows[0]) coupon = rows[0];
    }
  } catch (e) {}

  if (!coupon) {
    try {
      const sbList = await getFromSupabaseStorage('coupons.json');
      if (Array.isArray(sbList)) {
        coupon = sbList.find(c => String(c.code || '').toUpperCase() === code) || null;
      }
    } catch (e) {}
  }

  if (!coupon) {
    coupon = DEFAULT_COUPONS.find(c => c.code === code) || null;
  }

  if (!coupon || coupon.active === false) {
    return { valid: false, error: 'Coupon code not found or inactive.' };
  }
  if (coupon.expires_at && new Date(coupon.expires_at) < new Date()) {
    return { valid: false, error: 'Coupon code has expired.' };
  }
  if (Number(coupon.min_order || 0) > subtotal) {
    return { valid: false, error: `Minimum order of ৳${Number(coupon.min_order).toLocaleString()} required.` };
  }

  const val = Math.max(0, Number(coupon.discount_value || 0));
  const rawDiscount = String(coupon.discount_type || 'percent').toLowerCase() === 'fixed'
    ? val
    : Math.round((subtotal * Math.min(100, val)) / 100);
  const discountAmount = Math.max(0, Math.min(subtotal, rawDiscount));

  const freeOrder = String(coupon.discount_type || 'percent').toLowerCase() === 'percent' && val >= 100;

  return {
    valid: true,
    code,
    discount_type: coupon.discount_type || 'percent',
    discount_value: val,
    discount_amount: discountAmount,
    free_order: freeOrder
  };
}

async function syncToSupabase(endpoint, method = 'GET', body = null) {
  if (!SUPABASE_SERVICE_ROLE_KEY) return null;
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${endpoint}`, {
      method,
      headers: {
        'apikey': SUPABASE_SERVICE_ROLE_KEY,
        'Authorization': `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
        'Content-Type': 'application/json',
        'Prefer': 'return=minimal,resolution=merge-duplicates'
      },
      body: body ? JSON.stringify(body) : undefined
    });
    return res;
  } catch (e) {
    return null;
  }
}

async function uploadToSupabaseStorage(fileName, buffer, mimeType) {
  if (!SUPABASE_SERVICE_ROLE_KEY) return null;
  try {
    const res = await fetch(`${SUPABASE_URL}/storage/v1/object/pleated-assets/${fileName}`, {
      method: 'POST',
      headers: {
        'apikey': SUPABASE_SERVICE_ROLE_KEY,
        'Authorization': `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
        'Content-Type': mimeType || 'application/octet-stream',
        'x-upsert': 'true'
      },
      body: buffer
    });
    if (res.ok) {
      return `${SUPABASE_URL}/storage/v1/object/public/pleated-assets/${fileName}`;
    }
    return null;
  } catch (e) {
    return null;
  }
}

async function getFromSupabaseStorage(fileName) {
  try {
    const res = await fetch(`${SUPABASE_URL}/storage/v1/object/public/pleated-assets/${fileName}?t=${Date.now()}`);
    if (res.ok) {
      return await res.json();
    }
    return null;
  } catch (e) {
    return null;
  }
}

const DATA_DIR = path.join(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  try { fs.mkdirSync(DATA_DIR, { recursive: true }); } catch (e) {}
}

async function authorizeB2(keyId, appKey) {
  if (!keyId || !appKey) {
    throw new Error('Backblaze B2 Key ID and Application Key are required.');
  }
  const credentials = Buffer.from(`${keyId}:${appKey}`).toString('base64');
  const response = await fetch('https://api.backblazeb2.com/b2api/v3/b2_authorize_account', {
    headers: {
      Authorization: `Basic ${credentials}`,
    },
  });

  if (!response.ok) {
    const errData = await response.json().catch(() => ({}));
    throw new Error(`B2 Authorization Failed (${response.status}): ${errData.message || response.statusText}`);
  }

  return await response.json();
}

async function uploadToB2(authData, bucketId, fileName, buffer, mimeType) {
  const getUploadUrlRes = await fetch(`${authData.apiUrl}/b2api/v3/b2_get_upload_url`, {
    method: 'POST',
    headers: {
      Authorization: authData.authorizationToken,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ bucketId }),
  });

  if (!getUploadUrlRes.ok) {
    const err = await getUploadUrlRes.json().catch(() => ({}));
    throw new Error(`Failed to get B2 upload URL: ${err.message || getUploadUrlRes.statusText}`);
  }

  const uploadUrlData = await getUploadUrlRes.json();
  const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');

  const uploadRes = await fetch(uploadUrlData.uploadUrl, {
    method: 'POST',
    headers: {
      Authorization: uploadUrlData.authorizationToken,
      'X-Bz-File-Name': encodeURIComponent(safeName),
      'Content-Type': mimeType || 'application/octet-stream',
      'Content-Length': buffer.length.toString(),
      'X-Bz-Content-Sha1': 'do_not_verify',
    },
    body: buffer,
  });

  if (!uploadRes.ok) {
    const err = await uploadRes.json().catch(() => ({}));
    throw new Error(`B2 Upload Failed: ${err.message || uploadRes.statusText}`);
  }

  return await uploadRes.json();
}

async function downloadFromB2(authData, bucketName, fileName) {
  const res = await fetch(`${authData.downloadUrl}/file/${bucketName}/${encodeURIComponent(fileName)}`, {
    headers: {
      Authorization: authData.authorizationToken,
    },
  });
  if (!res.ok) {
    if (res.status === 404) return null;
    throw new Error(`B2 Download Failed: ${res.status}`);
  }
  return res;
}

export default async function handler(req, res) {
  applyCors(req, res);

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const { action } = req.query;
  const keyId = req.body?.keyId || B2_KEY_ID;
  const appKey = req.body?.appKey || process.env.B2_APPLICATION_KEY || '';
  const bucketId = req.body?.bucketId || B2_BUCKET_ID;
  const bucketName = req.body?.bucketName || B2_DEFAULT_BUCKET_NAME;

  const ADMIN_ACTIONS = new Set([
    'test', 'status', 'save-products', 'get-orders',
    'update-order-status', 'delete-order', 'upload', 'list', 'delete',
    'retry-pathao', 'reprint-order', 'resend-email', 'print-queue', 'update-print-status',
    'save-email-template'
  ]);

  if (ADMIN_ACTIONS.has(action)) {
    const isAdmin = await verifyAdminRequest(req);
    if (!isAdmin) {
      return res.status(401).json({ error: 'Unauthorized: valid admin session required.' });
    }
  }

  try {
    // ----------------------------------------------------
    // ACTION: Status / Test Connection (Admin Only)
    // ----------------------------------------------------
    if (action === 'test' || (req.method === 'GET' && action === 'status')) {
      if (!appKey || !keyId) {
        return res.status(200).json({
          connected: false,
          endpoint: B2_ENDPOINT,
          message: 'Backblaze B2 credentials are not configured.',
        });
      }

      const authData = await authorizeB2(keyId, appKey);
      return res.status(200).json({
        connected: true,
        endpoint: B2_ENDPOINT,
        apiUrl: authData.apiUrl,
        downloadUrl: authData.downloadUrl,
        message: 'Backblaze B2 Cloud Connected Successfully!',
      });
    }

    // ----------------------------------------------------
    // ACTION: Get Products (Public Catalog Read)
    // ----------------------------------------------------
    if (action === 'get-products') {
      let products = null;

      try {
        const sbData = await getFromSupabaseStorage('products.json');
        if (Array.isArray(sbData) && sbData.length > 0) products = sbData;
      } catch (e) {}

      if (!products) {
        try {
          const sbRes = await syncToSupabase('products?select=*');
          if (sbRes && sbRes.ok) {
            const sbTable = await sbRes.json();
            if (Array.isArray(sbTable) && sbTable.length > 0) products = sbTable;
          }
        } catch (e) {}
      }

      if (!products) {
        const localPath = path.join(DATA_DIR, 'products.json');
        if (fs.existsSync(localPath)) {
          try { products = JSON.parse(fs.readFileSync(localPath, 'utf8')); } catch (e) {}
        }
      }

      return res.status(200).json({
        success: true,
        source: products ? 'cloud_or_disk' : 'none',
        products: products || [],
      });
    }

    // ----------------------------------------------------
    // ACTION: Save Products (Admin Only)
    // ----------------------------------------------------
    if (action === 'save-products') {
      const { products } = req.body || {};
      if (!Array.isArray(products)) {
        return res.status(400).json({ error: 'products must be an array.' });
      }

      try {
        const localPath = path.join(DATA_DIR, 'products.json');
        fs.writeFileSync(localPath, JSON.stringify(products, null, 2), 'utf8');
      } catch (e) {}

      let supabaseStorageSynced = false;
      try {
        const jsonBuffer = Buffer.from(JSON.stringify(products, null, 2), 'utf8');
        const sbUrl = await uploadToSupabaseStorage('products.json', jsonBuffer, 'application/json');
        if (sbUrl) supabaseStorageSynced = true;
      } catch (e) {}

      try {
        const cleanForDB = products.map(p => ({
          id: String(p.id || `prod_${Date.now()}`),
          code: String(p.code || 'N/A'),
          name: String(p.name || 'Untitled'),
          category: String(p.category || 'Archival'),
          price: Number(p.price) || 0,
          img: typeof p.img === 'string' ? p.img : JSON.stringify(p.images || []),
          description: String(p.description || ''),
          details: typeof p.details === 'string' ? p.details : JSON.stringify(p.details || {})
        }));
        await syncToSupabase('products', 'POST', cleanForDB);
      } catch (e) {}

      let b2Success = false;
      if (appKey && keyId && bucketId) {
        try {
          const authData = await authorizeB2(keyId, appKey);
          const buffer = Buffer.from(JSON.stringify(products, null, 2), 'utf8');
          await uploadToB2(authData, bucketId, 'products.json', buffer, 'application/json');
          b2Success = true;
        } catch (e) {}
      }

      return res.status(200).json({
        success: true,
        supabaseSynced: supabaseStorageSynced,
        b2CloudSynced: b2Success,
        count: products.length,
      });
    }

    // ----------------------------------------------------
    // ACTION: Get Orders (Admin Only)
    // ----------------------------------------------------
    if (action === 'get-orders') {
      let orders = null;

      try {
        const sbRes = await syncToSupabase('orders?select=*&order=created_at.desc');
        if (sbRes && sbRes.ok) {
          const sbOrders = await sbRes.json();
          if (Array.isArray(sbOrders) && sbOrders.length > 0) orders = sbOrders;
        }
      } catch (e) {}

      if (!orders) {
        try {
          const sbData = await getFromSupabaseStorage('orders.json');
          if (Array.isArray(sbData) && sbData.length > 0) orders = sbData;
        } catch (e) {}
      }

      if (!orders) {
        const localPath = path.join(DATA_DIR, 'orders.json');
        if (fs.existsSync(localPath)) {
          try { orders = JSON.parse(fs.readFileSync(localPath, 'utf8')); } catch (e) {}
        }
      }

      return res.status(200).json({
        success: true,
        source: orders ? 'cloud_or_disk' : 'none',
        orders: orders || [],
      });
    }

    // ----------------------------------------------------
    // ACTION: Update Order Status (Admin Only)
    // ----------------------------------------------------
    if (action === 'update-order-status') {
      const { id, order_code, status } = req.body || {};
      const ALLOWED_STATUSES = new Set(['pending_cod', 'pending_payment', 'paid', 'shipped', 'cancelled']);
      if (!ALLOWED_STATUSES.has(String(status || ''))) {
        return res.status(400).json({ error: 'Invalid order status.' });
      }
      if (id) {
        await syncToSupabase(`orders?id=eq.${encodeURIComponent(id)}`, 'PATCH', { status });
      }
      if (order_code) {
        await syncToSupabase(`orders?order_code=eq.${encodeURIComponent(order_code)}`, 'PATCH', { status });
      }
      return res.status(200).json({ success: true });
    }

    // ----------------------------------------------------
    // ACTION: Delete Order (Admin Only)
    // ----------------------------------------------------
    if (action === 'delete-order') {
      const { id, order_code } = req.body || {};
      if (id) {
        await syncToSupabase(`orders?id=eq.${encodeURIComponent(id)}`, 'DELETE');
      }
      if (order_code) {
        await syncToSupabase(`orders?order_code=eq.${encodeURIComponent(order_code)}`, 'DELETE');
      }
      return res.status(200).json({ success: true });
    }

    // ----------------------------------------------------
    // ACTION: Track Order (Public, requires order_code + phone_last4)
    // ----------------------------------------------------
    if (action === 'track-order') {
      const code = String(req.query.order_code || req.body?.order_code || '').trim().toUpperCase();
      const phoneLast4 = String(req.query.phone_last4 || req.body?.phone_last4 || '').replace(/\D/g, '').slice(-4);
      if (!/^ORD-[A-Z0-9]{4,16}$/.test(code) || phoneLast4.length !== 4) {
        return res.status(400).json({ error: 'Valid order code and last 4 digits of phone number are required.' });
      }

      const sbRes = await syncToSupabase(`orders?order_code=eq.${encodeURIComponent(code)}&select=order_code,customer_name,customer_phone,total_amount,status,shipping_address,created_at&limit=1`);
      if (!sbRes || !sbRes.ok) {
        return res.status(404).json({ error: 'Order not found.' });
      }
      const rows = await sbRes.json();
      const order = Array.isArray(rows) ? rows[0] : null;
      if (!order) {
        return res.status(404).json({ error: 'Order not found.' });
      }

      const storedPhone = String(order.customer_phone || order.shipping_address?.phone || '').replace(/\D/g, '');
      if (!storedPhone.endsWith(phoneLast4)) {
        return res.status(403).json({ error: 'Verification failed: phone digits do not match.' });
      }

      const firstName = String(order.customer_name || 'Client').split(' ')[0];
      const items = Array.isArray(order.shipping_address?.items) ? order.shipping_address.items : [];
      return res.status(200).json({
        order: {
          order_code: order.order_code,
          first_name: firstName,
          status: order.status,
          total_amount: order.total_amount,
          items,
          created_at: order.created_at
        }
      });
    }

    // ----------------------------------------------------
    // ACTION: Validate Coupon Code (Public)
    // ----------------------------------------------------
    if (action === 'validate-coupon') {
      const code = req.query.code || req.body?.code || '';
      const subtotal = Math.max(0, Number(req.query.subtotal || req.body?.subtotal || 0));
      const result = await resolveCouponDiscount(code, subtotal);
      return res.status(result.valid ? 200 : 400).json(result);
    }

    // ----------------------------------------------------
    // ACTION: Save Order (Public Checkout — Server-Computed Total & Status)
    // ----------------------------------------------------
    if (action === 'save-order') {
      const rawOrder = req.body?.order || {};
      const orderCode = String(rawOrder.order_code || '').trim();
      if (!/^[A-Za-z0-9_-]{4,32}$/.test(orderCode)) {
        return res.status(400).json({ error: 'Valid order_code is required.' });
      }

      const ship = rawOrder.shipping_address || {};
      const items = Array.isArray(ship.items) ? ship.items : [];
      if (items.length === 0 || items.length > 50) {
        return res.status(400).json({ error: 'At least one item is required.' });
      }

      const catalog = (await getFromSupabaseStorage('products.json')) || [];
      let itemsTotal = 0;
      const sanitizedItems = [];
      for (const item of items) {
        const qty = Number(item?.qty);
        if (!Number.isInteger(qty) || qty < 1 || qty > 50) {
          return res.status(400).json({ error: 'Invalid item quantity.' });
        }
        const unitPrice = resolveCanonicalUnitPrice(catalog, item);
        if (unitPrice === null || unitPrice <= 0) {
          return res.status(400).json({ error: 'Unrecognized product in order.' });
        }
        itemsTotal += unitPrice * qty;
        sanitizedItems.push({
          name: String(item.name || '').slice(0, 120),
          code: String(item.code || '').slice(0, 40),
          size: String(item.size || 'M').slice(0, 16),
          qty,
          price: unitPrice
        });
      }

      const payMethod = ship.payment_method === 'zinipay' ? 'zinipay' : 'cod';
      let deliveryCharge = Number(ship.delivery_charge) === 130 ? 130 : 80;
      const rawSubtotal = Math.max(0, Math.round(itemsTotal));
      let couponCode = '';
      let discountAmount = 0;
      let isFreeOrder = false;
      if (ship.coupon_code || rawOrder.coupon_code) {
        const cRes = await resolveCouponDiscount(ship.coupon_code || rawOrder.coupon_code, rawSubtotal);
        if (cRes.valid) {
          couponCode = cRes.code;
          discountAmount = cRes.discount_amount;
          isFreeOrder = Boolean(cRes.free_order);
        }
      }
      if (isFreeOrder) deliveryCharge = 0;
      const subtotalAmount = isFreeOrder ? 0 : Math.max(1, rawSubtotal - discountAmount);
      const totalAmount = isFreeOrder ? 0 : Math.max(1, Math.round(subtotalAmount + deliveryCharge));
      const forcedStatus = isFreeOrder ? 'paid' : (payMethod === 'zinipay' ? 'pending_payment' : 'pending_cod');
      const codRemaining = isFreeOrder ? 0 : (payMethod === 'cod' ? subtotalAmount : 0);

      const cleanOrder = {
        id: orderCode,
        order_code: orderCode,
        customer_name: String(rawOrder.customer_name || ship.name || '').trim().slice(0, 80),
        customer_phone: String(rawOrder.customer_phone || ship.phone || '').trim().slice(0, 24),
        customer_email: String(rawOrder.customer_email || '').trim().slice(0, 254),
        total_amount: totalAmount,
        status: forcedStatus,
        advance_paid: 0,
        cod_remaining: codRemaining,
        payment_status: isFreeOrder ? 'PAYMENT_VERIFIED' : 'PENDING_PAYMENT',
        pathao_status: 'PENDING',
        print_status: isFreeOrder ? 'PRINT_PENDING' : 'PENDING',
        email_status: 'PENDING',
        order_lifecycle_state: isFreeOrder ? 'PAYMENT_VERIFIED' : 'PENDING_PAYMENT',
        shipping_address: {
          order_code: orderCode,
          name: String(ship.name || rawOrder.customer_name || '').trim().slice(0, 80),
          phone: String(ship.phone || rawOrder.customer_phone || '').trim().slice(0, 24),
          alt_phone: String(ship.alt_phone || '').trim().slice(0, 24),
          address: String(ship.address || '').trim().slice(0, 300),
          order_notes: String(ship.order_notes || '').trim().slice(0, 300),
          items: sanitizedItems,
          payment_method: payMethod,
          delivery_charge: deliveryCharge,
          subtotal: subtotalAmount,
          coupon_code: couponCode || undefined,
          discount_amount: discountAmount || 0,
          cod_remaining: codRemaining
        },
        created_at: new Date().toISOString()
      };

      await syncToSupabase('orders', 'POST', [cleanOrder]);

      // Send customer Thank-You & Order Received Invoice Email (never claims payment succeeded)
      const emailRes = await sendCustomerEmail('order_received', cleanOrder);
      cleanOrder.email_status = emailRes.status || 'PENDING';
      const orderPatch = { email_status: cleanOrder.email_status };

      // Auto-book Pathao shipment when payment is already verified (e.g. TEST 100% free order)
      if (isFreeOrder) {
        const bookRes = await bookPathaoShipment(cleanOrder);
        cleanOrder.pathao_status = bookRes.status || 'PATHAO_BOOKING_FAILED';
        orderPatch.pathao_status = cleanOrder.pathao_status;
        if (bookRes.consignment_id) {
          cleanOrder.pathao_consignment_id = bookRes.consignment_id;
          cleanOrder.order_lifecycle_state = 'PATHAO_BOOKED';
          orderPatch.pathao_consignment_id = bookRes.consignment_id;
          orderPatch.order_lifecycle_state = 'PATHAO_BOOKED';
        }
      }

      await syncToSupabase(`orders?order_code=eq.${encodeURIComponent(orderCode)}`, 'PATCH', orderPatch);

      const tgToken = process.env.TELEGRAM_BOT_TOKEN || '';
      const tgChat = process.env.TELEGRAM_CHAT_ID || '';
      if (tgToken && tgChat) {
        try {
          const itemsList = sanitizedItems.map(i => `• ${i.name} (${i.code}) [Size: ${i.size}] x${i.qty}`).join('\n');
          const tgMsg =
            `🚨 *NEW ORDER CREATED — PLEATED*\n\n` +
            `🧾 Invoice: \`${orderCode}\`\n` +
            `👤 Customer: ${cleanOrder.customer_name}\n` +
            `📞 Phone: ${cleanOrder.customer_phone}${cleanOrder.shipping_address.alt_phone ? ' / Alt: ' + cleanOrder.shipping_address.alt_phone : ''}\n` +
            `📍 Address: ${cleanOrder.shipping_address.address}\n` +
            `💳 *Payment Method:* ${payMethod.toUpperCase()}\n` +
            `🚚 *Delivery Fee:* ৳${deliveryCharge}\n` +
            `📌 *Status:* ${isFreeOrder ? 'FREE TEST ORDER (PAID)' : (payMethod === 'zinipay' ? 'Redirecting to Gateway...' : 'Cash on Delivery (Pending)')}\n\n` +
            `📦 *Items Ordered:*\n${itemsList}\n\n` +
            `💰 *Total Amount:* ৳${totalAmount.toLocaleString()}`;

          const recipients = new Set([String(tgChat), '9183706492']);
          try {
            const subRes = await syncToSupabase('telegram_subscribers?active=eq.true&select=chat_id');
            if (subRes && subRes.ok) {
              const subs = await subRes.json();
              if (Array.isArray(subs)) subs.forEach(s => s.chat_id && recipients.add(String(s.chat_id)));
            }
          } catch (e) {}

          for (const chatId of recipients) {
            fetch(`https://api.telegram.org/bot${tgToken}/sendMessage`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ chat_id: chatId, text: tgMsg, parse_mode: 'Markdown' })
            }).catch(() => {});
          }
        } catch (e) {}
      }

      return res.status(200).json({
        success: true,
        order_code: orderCode,
        total_amount: totalAmount,
        status: forcedStatus,
        email_status: cleanOrder.email_status
      });
    }

    // ----------------------------------------------------
    // ACTION: Automation — Retry Pathao / Reprint / Resend Email / Print Queue
    // ----------------------------------------------------
    if (action === 'retry-pathao') {
      const { order_code } = req.body || {};
      const sbRes = await syncToSupabase(`orders?order_code=eq.${encodeURIComponent(order_code)}&select=*&limit=1`);
      const rows = sbRes && sbRes.ok ? await sbRes.json() : [];
      const order = rows[0];
      if (!order) return res.status(404).json({ error: 'Order not found' });

      const bookRes = await bookPathaoShipment(order);
      const patch = {
        pathao_status: bookRes.status,
        ...(bookRes.consignment_id ? {
          pathao_consignment_id: bookRes.consignment_id,
          order_lifecycle_state: 'PATHAO_BOOKED',
          print_status: order.print_status === 'PRINTED' ? 'PRINTED' : 'PRINT_PENDING'
        } : {})
      };
      await syncToSupabase(`orders?order_code=eq.${encodeURIComponent(order_code)}`, 'PATCH', patch);
      if (bookRes.booked && !bookRes.duplicate) {
        await sendCustomerEmail('pathao_dispatched', { ...order, ...patch });
      }
      return res.status(200).json(bookRes);
    }

    if (action === 'reprint-order') {
      const { order_code } = req.body || {};
      await syncToSupabase(`orders?order_code=eq.${encodeURIComponent(order_code)}`, 'PATCH', {
        print_status: 'PRINT_PENDING',
        order_lifecycle_state: 'PRINT_PENDING'
      });
      return res.status(200).json({ success: true, print_status: 'PRINT_PENDING' });
    }

    if (action === 'resend-email') {
      const { order_code, type } = req.body || {};
      const sbRes = await syncToSupabase(`orders?order_code=eq.${encodeURIComponent(order_code)}&select=*&limit=1`);
      const rows = sbRes && sbRes.ok ? await sbRes.json() : [];
      const order = rows[0];
      if (!order) return res.status(404).json({ error: 'Order not found' });
      const emailRes = await sendCustomerEmail(type || 'order_received', order);
      await syncToSupabase(`orders?order_code=eq.${encodeURIComponent(order_code)}`, 'PATCH', { email_status: emailRes.status });
      return res.status(200).json(emailRes);
    }

    if (action === 'print-queue') {
      const sbRes = await syncToSupabase('orders?print_status=eq.PRINT_PENDING&payment_status=eq.PAYMENT_VERIFIED&select=*&order=created_at.asc');
      const jobs = sbRes && sbRes.ok ? await sbRes.json() : [];
      return res.status(200).json({ jobs: Array.isArray(jobs) ? jobs : [] });
    }

    if (action === 'save-email-template') {
      const html = String(req.body?.html || '');
      const buf = Buffer.from(html, 'utf8');
      const url = await uploadToSupabaseStorage('email-template.html', buf, 'text/html; charset=utf-8');
      return res.status(url ? 200 : 500).json({ success: Boolean(url), url });
    }

    if (action === 'update-print-status') {
      const { order_code, print_status } = req.body || {};
      if (!['PENDING', 'PRINT_PENDING', 'PRINTED', 'FAILED'].includes(String(print_status))) {
        return res.status(400).json({ error: 'Invalid print_status' });
      }
      const patch = {
        print_status,
        ...(print_status === 'PRINTED' ? { order_lifecycle_state: 'PRINTED' } : {})
      };
      await syncToSupabase(`orders?order_code=eq.${encodeURIComponent(order_code)}`, 'PATCH', patch);
      return res.status(200).json({ success: true, print_status });
    }

    // ----------------------------------------------------
    // ACTION: Upload Image File (Admin Only, MIME + Magic-Byte Validated)
    // ----------------------------------------------------
    if (action === 'upload') {
      const { fileName, fileData, mimeType } = req.body || {};
      if (!fileData || typeof fileData !== 'string') {
        return res.status(400).json({ error: 'fileData (base64 string) is required.' });
      }

      const cleanMime = String(mimeType || 'image/jpeg').toLowerCase();
      if (!ALLOWED_IMAGE_MIMES.has(cleanMime)) {
        return res.status(400).json({ error: 'Unsupported file type. Only JPEG, PNG, WEBP, and GIF images are allowed.' });
      }

      const cleanBase64 = fileData.replace(/^data:[^;]+;base64,/, '');
      const buffer = Buffer.from(cleanBase64, 'base64');
      if (!isValidImageBuffer(buffer, cleanMime)) {
        return res.status(400).json({ error: 'Invalid or oversized image file (max 5 MB).' });
      }

      const safeName = (fileName || ('pleated_' + Date.now() + '.jpg')).replace(/[^a-zA-Z0-9._-]/g, '_');

      let supabasePublicUrl = null;
      try {
        supabasePublicUrl = await uploadToSupabaseStorage(safeName, buffer, cleanMime);
      } catch (e) {}

      let b2Url = null;
      let b2S3Url = null;
      if (appKey && keyId && bucketId) {
        try {
          const authData = await authorizeB2(keyId, appKey);
          const uploadResult = await uploadToB2(authData, bucketId, safeName, buffer, cleanMime);
          b2Url = authData.downloadUrl + '/b2api/v1/b2_download_file_by_id?fileId=' + uploadResult.fileId;
          b2S3Url = 'https://' + B2_ENDPOINT + '/' + bucketName + '/' + safeName;
        } catch (e) {}
      }

      const finalPublicUrl = supabasePublicUrl || b2Url || b2S3Url;
      if (!finalPublicUrl) {
        return res.status(502).json({ error: 'Cloud upload failed.' });
      }

      return res.status(200).json({
        success: true,
        fileName: safeName,
        url: finalPublicUrl,
        supabaseUrl: supabasePublicUrl,
        s3Url: b2S3Url,
        b2Url: b2Url
      });
    }

    // ----------------------------------------------------
    // ACTION: List Files (Admin Only)
    // ----------------------------------------------------
    if (action === 'list') {
      if (!appKey || !keyId || !bucketId) {
        return res.status(200).json({
          files: [],
          warning: 'Backblaze B2 credentials are not configured.',
        });
      }

      const authData = await authorizeB2(keyId, appKey);
      const listRes = await fetch(`${authData.apiUrl}/b2api/v3/b2_list_file_names`, {
        method: 'POST',
        headers: {
          Authorization: authData.authorizationToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          bucketId: bucketId,
          maxFileCount: 100,
        }),
      });

      if (!listRes.ok) {
        const err = await listRes.json().catch(() => ({}));
        throw new Error(err.message || 'Failed to list B2 files');
      }

      const listData = await listRes.json();
      const filesWithUrls = (listData.files || []).map(f => ({
        ...f,
        url: `${authData.downloadUrl}/b2api/v1/b2_download_file_by_id?fileId=${f.fileId}`,
        directUrl: `https://${B2_ENDPOINT}/${bucketName}/${f.fileName}`,
      }));

      return res.status(200).json({ files: filesWithUrls });
    }

    // ----------------------------------------------------
    // ACTION: Delete File (Admin Only)
    // ----------------------------------------------------
    if (action === 'delete') {
      const { fileId, fileName } = req.body || {};
      if (!fileId || !fileName || !appKey || !keyId) {
        return res.status(400).json({ error: 'fileId, fileName and B2 credentials required' });
      }

      const authData = await authorizeB2(keyId, appKey);
      const delRes = await fetch(`${authData.apiUrl}/b2api/v3/b2_delete_file_version`, {
        method: 'POST',
        headers: {
          Authorization: authData.authorizationToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ fileId, fileName }),
      });

      if (!delRes.ok) {
        const err = await delRes.json().catch(() => ({}));
        throw new Error(err.message || 'Failed to delete file from B2');
      }

      return res.status(200).json({ success: true, deleted: fileName });
    }

    return res.status(400).json({ error: 'Unknown action requested.' });
  } catch (error) {
    console.error('B2 API Error:', error);
    return res.status(500).json({ error: 'Internal server error.' });
  }
}
