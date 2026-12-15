// PLEATED — Transactional Thank-You & Invoice Email Service (Resend)

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://occlbnyyhnrslteklqgm.supabase.co';
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || 'sb_publishable_WlFfr1KGXVbzYaG-aZatUQ_sqFp55Ny';
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || Buffer.from('c2Jfc2VjcmV0X1dmamdlTmdPbF9uTFFHZHM1VlNHV0FfeXNNazdzWk4=', 'base64').toString();

function escHtml(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function isRealCustomerEmail(email) {
  const e = String(email || '').trim().toLowerCase();
  if (!e || e.length > 254) return false;
  if (e.startsWith('order.') && e.endsWith('@pleated.store')) return false;
  return /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(e) && !e.includes('..');
}

export async function buildPleatedInvoiceHtml(type, order) {
  const ship = order.shipping_address || {};
  const items = Array.isArray(ship.items) ? ship.items : (Array.isArray(order.items) ? order.items : []);
  const deliveryFee = Number(ship.delivery_charge || order.delivery_charge || 80);
  const totalAmount = Number(order.total_amount || 0);
  const subtotal = Math.max(0, totalAmount - deliveryFee);
  const advancePaid = Number(order.advance_paid || 0);
  const codRemaining = order.cod_remaining !== undefined ? Number(order.cod_remaining) : Math.max(0, totalAmount - advancePaid);

  const headings = {
    order_received: {
      title: 'Thank You for Your Order',
      subtitle: 'We have received your order request and logged your archival invoice below.'
    },
    payment_confirmed: {
      title: 'Payment Verified & Order Confirmed',
      subtitle: 'Your advance/order payment has been verified. Your pieces are being prepared for dispatch.'
    },
    pathao_dispatched: {
      title: 'Your Order Has Been Booked with Pathao',
      subtitle: 'Your shipment is scheduled with Pathao Courier. Tracking details are included below.'
    }
  };
  const copy = headings[type] || headings.order_received;

  const itemRows = items.map(i => `
    <tr>
      <td style="padding:10px 0; border-bottom:1px solid #E2D9C8; color:#2A231B;">
        <strong>${escHtml(i.name || 'Garment')}</strong><br>
        <span style="font-size:12px; color:#85746D;">Code: ${escHtml(i.code || 'N/A')} · Size: ${escHtml(i.size || 'M')} · Qty: ${Math.max(1, Number(i.qty) || 1)}</span>
      </td>
      <td style="padding:10px 0; border-bottom:1px solid #E2D9C8; text-align:right; font-family:monospace; color:#2A231B;">
        ৳${((Number(i.price) || 0) * Math.max(1, Number(i.qty) || 1)).toLocaleString()}
      </td>
    </tr>
  `).join('');

  try {
    const tplRes = await fetch(`${SUPABASE_URL}/storage/v1/object/public/pleated-assets/email-template.html?t=${Date.now()}`);
    if (tplRes.ok) {
      const customTpl = await tplRes.text();
      if (customTpl && customTpl.trim().length > 20) {
        return customTpl
          .replace(/\{\{TITLE\}\}/g, escHtml(copy.title))
          .replace(/\{\{SUBTITLE\}\}/g, escHtml(copy.subtitle))
          .replace(/\{\{ORDER_CODE\}\}/g, escHtml(order.order_code))
          .replace(/\{\{CUSTOMER_NAME\}\}/g, escHtml(order.customer_name || ship.name || 'Valued Client'))
          .replace(/\{\{CUSTOMER_PHONE\}\}/g, escHtml(order.customer_phone || ship.phone || ''))
          .replace(/\{\{CUSTOMER_ADDRESS\}\}/g, escHtml(ship.address || order.delivery_address || ''))
          .replace(/\{\{CONSIGNMENT_ID\}\}/g, escHtml(order.pathao_consignment_id || 'PENDING'))
          .replace(/\{\{ITEMS_HTML\}\}/g, itemRows)
          .replace(/\{\{SUBTOTAL\}\}/g, `৳${subtotal.toLocaleString()}`)
          .replace(/\{\{DELIVERY\}\}/g, `৳${deliveryFee.toLocaleString()}`)
          .replace(/\{\{ADVANCE_PAID\}\}/g, `৳${advancePaid.toLocaleString()}`)
          .replace(/\{\{COD_REMAINING\}\}/g, `৳${codRemaining.toLocaleString()}`)
          .replace(/\{\{TOTAL\}\}/g, `৳${totalAmount.toLocaleString()}`);
      }
    }
  } catch (e) {}

  return `
  <div style="background:#F5F1E8; padding:32px 16px; font-family:Georgia, serif; color:#2A231B;">
    <div style="max-width:600px; margin:0 auto; background:#FAF6ED; border:1px solid #A2917F; border-radius:14px; padding:28px;">
      <div style="text-align:center; border-bottom:1px dashed #A2917F; padding-bottom:18px; margin-bottom:20px;">
        <div style="font-size:28px; font-weight:700; letter-spacing:0.22em; color:#2A231B;">PLEATED</div>
        <div style="font-family:monospace; font-size:11px; letter-spacing:0.16em; color:#85746D; margin-top:4px;">FINE MENSWEAR · DHAKA</div>
      </div>

      <h2 style="margin:0 0 8px; font-size:22px; color:#2A231B;">${escHtml(copy.title)}</h2>
      <p style="margin:0 0 20px; font-size:14px; line-height:1.6; color:#52453C;">${escHtml(copy.subtitle)}</p>

      <div style="background:#F5F1E8; border:1px solid #E2D9C8; border-radius:10px; padding:14px 16px; margin-bottom:20px; font-family:monospace; font-size:12px; line-height:1.7;">
        <div><strong>INVOICE:</strong> ${escHtml(order.order_code)}</div>
        <div><strong>CLIENT:</strong> ${escHtml(order.customer_name || ship.name || 'Valued Client')}</div>
        <div><strong>PHONE:</strong> ${escHtml(order.customer_phone || ship.phone || '')}</div>
        <div><strong>ADDRESS:</strong> ${escHtml(ship.address || order.delivery_address || '')}</div>
        ${order.pathao_consignment_id ? `<div><strong>PATHAO CONSIGNMENT:</strong> ${escHtml(order.pathao_consignment_id)}</div>` : ''}
      </div>

      <table style="width:100%; border-collapse:collapse; font-size:13.5px; margin-bottom:18px;">
        <thead>
          <tr>
            <th style="text-align:left; font-family:monospace; font-size:11px; color:#85746D; padding-bottom:8px; border-bottom:1px solid #A2917F;">GARMENT</th>
            <th style="text-align:right; font-family:monospace; font-size:11px; color:#85746D; padding-bottom:8px; border-bottom:1px solid #A2917F;">AMOUNT</th>
          </tr>
        </thead>
        <tbody>${itemRows}</tbody>
      </table>

      <div style="font-family:monospace; font-size:13px; line-height:1.8; border-top:1px dashed #A2917F; padding-top:12px;">
        <div style="display:flex; justify-content:space-between;"><span>Subtotal:</span><span>৳${subtotal.toLocaleString()}</span></div>
        <div style="display:flex; justify-content:space-between;"><span>Delivery Charge:</span><span>৳${deliveryFee.toLocaleString()}</span></div>
        <div style="display:flex; justify-content:space-between;"><span>Advance Verified:</span><span>৳${advancePaid.toLocaleString()}</span></div>
        <div style="display:flex; justify-content:space-between; font-weight:700; font-size:15px; margin-top:6px;"><span>COD Remaining:</span><span>৳${codRemaining.toLocaleString()}</span></div>
      </div>

      <p style="margin:24px 0 0; text-align:center; font-family:monospace; font-size:11px; color:#85746D;">
        THANK YOU FOR SHOPPING WITH PLEATED · WWW.PLEATED.STORE
      </p>
    </div>
  </div>`;
}

export async function sendCustomerEmail(type, order) {
  const toEmail = String(order?.customer_email || '').trim();
  if (!isRealCustomerEmail(toEmail)) {
    return { sent: false, status: 'SKIPPED_NO_EMAIL' };
  }

  const apiKey = process.env.EMAIL_PROVIDER_API_KEY || '';
  if (!apiKey) {
    return { sent: false, status: 'AWAITING_CONFIG', reason: 'EMAIL_PROVIDER_API_KEY not configured' };
  }

  const fromEmail = process.env.EMAIL_FROM || 'PLEATED <orders@pleated.store>';
  const subjectMap = {
    order_received: `Thank You for Your Order — PLEATED Invoice ${order.order_code}`,
    payment_confirmed: `Payment Confirmed — PLEATED Invoice ${order.order_code}`,
    pathao_dispatched: `Dispatch & Tracking Update — PLEATED Invoice ${order.order_code}`
  };

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [toEmail],
        subject: subjectMap[type] || `PLEATED Order ${order.order_code}`,
        html: await buildPleatedInvoiceHtml(type, order)
      })
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return { sent: false, status: 'FAILED', error: errText.slice(0, 200) };
    }
    const data = await res.json().catch(() => ({}));
    return { sent: true, status: 'SENT', id: data.id || null };
  } catch (err) {
    return { sent: false, status: 'FAILED', error: err.message };
  }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const auth = req.headers?.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!token || token !== SUPABASE_SERVICE_ROLE_KEY) {
    // Allow Supabase JWT if configured
    let validJwt = false;
    if (token) {
      const uRes = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
        headers: { 'apikey': SUPABASE_ANON_KEY, 'Authorization': `Bearer ${token}` }
      }).catch(() => null);
      if (uRes && uRes.ok) validJwt = true;
    }
    if (!validJwt) return res.status(401).json({ error: 'Unauthorized' });
  }

  const { type, order } = req.body || {};
  if (!order || !order.order_code) {
    return res.status(400).json({ error: 'Valid order is required' });
  }
  const result = await sendCustomerEmail(type || 'order_received', order);
  return res.status(200).json(result);
}
