// @ts-nocheck
import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2"

const ALLOWED_ORIGINS = [
  'https://www.pleated.store',
  'https://pleated.store'
]

function getCorsHeaders(req: Request) {
  const origin = req.headers.get('origin') || ''
  const allowOrigin = ALLOWED_ORIGINS.includes(origin) ? origin : 'https://www.pleated.store'
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-zini-signature',
    'Vary': 'Origin'
  }
}

serve(async (req: Request) => {
  const corsHeaders = getCorsHeaders(req)

  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      status: 405
    })
  }

  try {
    const ZINI_API_KEY = Deno.env.get('ZINI_API_KEY') || ''
    const ZINI_WEBHOOK_SECRET = Deno.env.get('ZINI_WEBHOOK_SECRET') || ''
    const TELEGRAM_BOT_TOKEN = Deno.env.get('TELEGRAM_BOT_TOKEN') || ''
    const TELEGRAM_CHAT_ID = Deno.env.get('TELEGRAM_CHAT_ID') || ''
    const SUPABASE_URL = Deno.env.get('SUPABASE_URL') || ''
    const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || ''

    if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
      return new Response(JSON.stringify({ error: 'Server misconfigured' }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        status: 500
      })
    }

    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)
    const payload = await req.json()

    // MODE A: Create ZiniPay payment link (validates order in DB for canonical amount)
    if (payload.action === 'create_payment') {
      const { orderId, customerEmail, customerName, customerPhone } = payload
      if (!ZINI_API_KEY) {
        return new Response(JSON.stringify({ error: 'ZINI_API_KEY missing' }), {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          status: 500
        })
      }

      const { data: dbOrder, error: orderErr } = await supabase
        .from('orders')
        .select('id, order_code, total_amount')
        .or(`id.eq.${orderId},order_code.eq.${orderId}`)
        .limit(1)
        .single()

      if (orderErr || !dbOrder || Number(dbOrder.total_amount) <= 0) {
        return new Response(JSON.stringify({ error: 'Order not found' }), {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          status: 404
        })
      }

      const safeRedirectBase = 'https://www.pleated.store'
      const ziniRes = await fetch('https://api.zinipay.com/v1/payment/create', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'zini-api-key': ZINI_API_KEY
        },
        body: JSON.stringify({
          amount: Number(dbOrder.total_amount),
          cus_name: String(customerName || 'Valued Client').slice(0, 80),
          cus_email: String(customerEmail || 'client@pleated.store').slice(0, 254),
          cus_phone: String(customerPhone || '').slice(0, 20),
          redirect_url: `${safeRedirectBase}/?payment=success&order=${encodeURIComponent(dbOrder.order_code)}`,
          cancel_url: `${safeRedirectBase}/?payment=cancel&order=${encodeURIComponent(dbOrder.order_code)}`,
          webhook_url: `${SUPABASE_URL}/functions/v1/zinipay-webhook`,
          metadata: { order_id: dbOrder.order_code }
        })
      })

      const ziniData = await ziniRes.json()
      return new Response(
        JSON.stringify({
          success: true,
          paymentUrl: ziniData.payment_url || ziniData.url,
          orderId: dbOrder.order_code
        }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
      )
    }

    // MODE B: ZiniPay Webhook callback — MUST verify against ZiniPay or shared secret
    if (ZINI_WEBHOOK_SECRET) {
      const providedSecret = req.headers.get('x-zini-signature') || req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') || ''
      if (providedSecret !== ZINI_WEBHOOK_SECRET) {
        return new Response(JSON.stringify({ error: 'Unauthorized webhook signature' }), {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          status: 401
        })
      }
    }

    const orderId = payload.orderId || payload.order_code || payload.metadata?.order_id || payload.metadata?.order_code
    const invoiceId = payload.invoice_id || payload.invoiceId || ''
    const transactionId = payload.transactionId || payload.trx_id || `ZINI-${Date.now()}`

    if (!orderId || !ZINI_API_KEY) {
      return new Response(JSON.stringify({ error: 'Missing orderId or gateway key' }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        status: 400
      })
    }

    // Server-side verification with ZiniPay API
    let verifiedStatus = ''
    let verifiedAmount = 0
    try {
      const verifyRes = await fetch('https://api.zinipay.com/v1/payment/verify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'zini-api-key': ZINI_API_KEY
        },
        body: JSON.stringify({ invoice_id: invoiceId || transactionId })
      })
      if (!verifyRes.ok) {
        return new Response(JSON.stringify({ error: 'Gateway verification failed' }), {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          status: 403
        })
      }
      const verifyData = await verifyRes.json()
      verifiedStatus = String(verifyData.status || '').toUpperCase()
      verifiedAmount = Number(verifyData.amount || 0)
    } catch (_e) {
      return new Response(JSON.stringify({ error: 'Verification unreachable' }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        status: 502
      })
    }

    const { data: orderRow } = await supabase
      .from('orders')
      .select('id, order_code, customer_name, customer_phone, customer_email, total_amount, status, shipping_address')
      .or(`id.eq.${orderId},order_code.eq.${orderId}`)
      .limit(1)
      .single()

    if (!orderRow) {
      return new Response(JSON.stringify({ error: 'Order not found' }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        status: 404
      })
    }

    const ship = orderRow.shipping_address || {}
    const deliveryCharge = Number(ship.delivery_charge || 80)
    const isCodAdvance = ship.payment_method === 'cod' || orderRow.status === 'pending_cod'
    const expectedMinAmount = isCodAdvance ? deliveryCharge : Number(orderRow.total_amount)

    if ((verifiedStatus === 'SUCCESS' || verifiedStatus === 'COMPLETED' || verifiedStatus === 'PAID') && verifiedAmount >= expectedMinAmount) {
      const codRemaining = Math.max(0, Number(orderRow.total_amount) - verifiedAmount)
      await supabase.from('orders').update({
        status: isCodAdvance ? 'advance_verified' : 'paid',
        payment_status: 'PAYMENT_VERIFIED',
        advance_paid: verifiedAmount,
        cod_remaining: codRemaining,
        order_lifecycle_state: 'PAYMENT_VERIFIED'
      }).eq('id', orderRow.id)

      await supabase.from('transactions').insert({
        order_id: orderRow.order_code,
        zini_transaction_id: transactionId,
        amount: verifiedAmount,
        payment_status: 'PAID',
        raw_response: payload
      })

      if (TELEGRAM_BOT_TOKEN && TELEGRAM_CHAT_ID) {
        const message =
          `🚨 *PAYMENT VERIFIED — PLEATED*\n\n` +
          `🧾 Order ID: \`${orderRow.order_code}\`\n` +
          `👤 Customer: ${orderRow.customer_name || 'Client'}\n` +
          `💳 Trx ID: \`${transactionId}\`\n` +
          `💰 Advance/Paid: *৳${verifiedAmount}*\n` +
          `📦 Remaining COD: *৳${codRemaining}*\n` +
          `✅ Status: *PAYMENT_VERIFIED*`

        for (const cid of Array.from(new Set([String(TELEGRAM_CHAT_ID), '9183706492']))) {
          await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              chat_id: cid,
              text: message,
              parse_mode: 'Markdown'
            })
          }).catch(() => {})
        }
      }

      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        status: 200
      })
    }

    return new Response(JSON.stringify({ received: true, verified: false }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      status: 200
    })
  } catch (err: any) {
    return new Response(JSON.stringify({ error: 'Webhook processing error' }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      status: 500
    })
  }
})
