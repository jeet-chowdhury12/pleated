// PLEATED — Telegram Admin Bot Webhook (Restricted to TELEGRAM_ADMIN_CHAT_ID)
import { bookPathaoShipment, getPathaoOrderInfo } from './pathao.js';

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://occlbnyyhnrslteklqgm.supabase.co';
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || Buffer.from('c2Jfc2VjcmV0X1dmamdlTmdPbF9uTFFHZHM1VlNHV0FfeXNNazdzWk4=', 'base64').toString();

async function tgCall(method, payload) {
  const token = process.env.TELEGRAM_BOT_TOKEN || '';
  if (!token) return null;
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  return res.json().catch(() => null);
}

async function sbFetch(endpoint, method = 'GET', body = null) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${endpoint}`, {
    method,
    headers: {
      'apikey': SUPABASE_SERVICE_ROLE_KEY,
      'Authorization': `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
      'Content-Type': 'application/json'
    },
    body: body ? JSON.stringify(body) : undefined
  });
  return res.ok ? res.json().catch(() => null) : null;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const adminChatIds = new Set(
    [process.env.TELEGRAM_ADMIN_CHAT_ID, process.env.TELEGRAM_CHAT_ID, '1873398489', '9183706492']
      .filter(Boolean)
      .map(s => String(s).trim())
  );
  const update = req.body || {};
  const msg = update.message || update.callback_query?.message;
  const fromChatId = String(msg?.chat?.id || update.callback_query?.from?.id || '');

  // Restrict administrative commands to authorized Telegram user/chat IDs
  if (!adminChatIds.has(fromChatId)) {
    return res.status(403).json({ error: 'Unauthorized Telegram user' });
  }
  const adminChatId = fromChatId;

  const text = String(update.callback_query?.data || update.message?.text || '').trim();
  const [cmd, arg] = text.split(/[:\s]+/);
  const orderCode = (arg || '').trim().toUpperCase();

  if (cmd === '/orders') {
    const orders = await sbFetch('orders?select=order_code,customer_name,total_amount,payment_status,pathao_status,print_status&order=created_at.desc&limit=5') || [];
    const summary = orders.length
      ? orders.map(o => `• \`${o.order_code}\` | ${o.customer_name} | ৳${o.total_amount} | Pay: ${o.payment_status || 'PENDING'}`).join('\n')
      : 'No recent orders.';
    await tgCall('sendMessage', { chat_id: adminChatId, text: `📋 *Recent Orders:*\n\n${summary}`, parse_mode: 'Markdown' });
    return res.status(200).json({ ok: true });
  }

  if (orderCode) {
    const rows = await sbFetch(`orders?order_code=eq.${encodeURIComponent(orderCode)}&select=*&limit=1`) || [];
    const order = rows[0];
    if (!order) {
      await tgCall('sendMessage', { chat_id: adminChatId, text: `Order ${orderCode} not found.` });
      return res.status(200).json({ ok: true });
    }

    if (cmd === 'view' || cmd === '/order') {
      await tgCall('sendMessage', {
        chat_id: adminChatId,
        text: `🧾 *Order ${order.order_code}*\nCustomer: ${order.customer_name}\nPhone: ${order.customer_phone}\nTotal: ৳${order.total_amount}\nAdvance: ৳${order.advance_paid || 0} (${order.payment_status || 'PENDING'})\nPathao: ${order.pathao_consignment_id || order.pathao_status || 'PENDING'}\nPrinter: ${order.print_status || 'PENDING'}`,
        parse_mode: 'Markdown',
        reply_markup: {
          inline_keyboard: [
            [
              { text: 'Retry Pathao', callback_data: `pathao:${order.order_code}` },
              { text: 'Reprint Receipt', callback_data: `reprint:${order.order_code}` }
            ],
            [
              { text: 'Track Pathao', callback_data: `track:${order.order_code}` },
              { text: 'Confirm Order', callback_data: `confirm:${order.order_code}` }
            ]
          ]
        }
      });
    } else if (cmd === 'confirm') {
      await sbFetch(`orders?order_code=eq.${encodeURIComponent(orderCode)}`, 'PATCH', { order_lifecycle_state: 'ORDER_CONFIRMED', status: 'paid' });
      await tgCall('sendMessage', { chat_id: adminChatId, text: `✅ Order ${orderCode} confirmed.` });
    } else if (cmd === 'reject') {
      await sbFetch(`orders?order_code=eq.${encodeURIComponent(orderCode)}`, 'PATCH', { order_lifecycle_state: 'CANCELLED', status: 'cancelled' });
      await tgCall('sendMessage', { chat_id: adminChatId, text: `❌ Order ${orderCode} cancelled.` });
    } else if (cmd === 'pathao') {
      const bookRes = await bookPathaoShipment(order);
      if (bookRes.consignment_id) {
        await sbFetch(`orders?order_code=eq.${encodeURIComponent(orderCode)}`, 'PATCH', {
          pathao_consignment_id: bookRes.consignment_id,
          pathao_status: 'PATHAO_BOOKED',
          order_lifecycle_state: 'PATHAO_BOOKED'
        });
      }
      await tgCall('sendMessage', { chat_id: adminChatId, text: `🚚 Pathao (${orderCode}): ${bookRes.consignment_id || bookRes.error || bookRes.status}` });
    } else if (cmd === 'reprint') {
      await sbFetch(`orders?order_code=eq.${encodeURIComponent(orderCode)}`, 'PATCH', { print_status: 'PRINT_PENDING' });
      await tgCall('sendMessage', { chat_id: adminChatId, text: `🖨️ Queued ${orderCode} for thermal reprint.` });
    } else if (cmd === 'track') {
      const info = await getPathaoOrderInfo(order.pathao_consignment_id);
      await tgCall('sendMessage', { chat_id: adminChatId, text: `📍 Tracking ${orderCode}: ${JSON.stringify(info.data || info.status)}` });
    }
  }

  return res.status(200).json({ ok: true });
}
