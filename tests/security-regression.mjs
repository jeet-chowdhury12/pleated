import assert from 'node:assert/strict';
import b2Handler from '../api/b2-storage.js';
import payHandler from '../api/create-payment.js';

function createMockRes() {
  const res = {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(k, v) { this.headers[k] = v; },
    status(code) { this.statusCode = code; return this; },
    json(data) { this.body = data; return this; },
    end() { return this; }
  };
  return res;
}

async function runTests() {
  // 1. Broken Access Control: Admin actions must reject unauthenticated requests with 401
  for (const action of ['save-products', 'get-orders', 'update-order-status', 'delete-order', 'upload', 'list', 'test']) {
    const res = createMockRes();
    await b2Handler({ method: 'POST', query: { action }, headers: {}, body: {} }, res);
    assert.equal(res.statusCode, 401, `Expected 401 for unauthenticated ${action}`);
  }
  console.log('PASS: Broken Access Control (all admin actions return 401 without auth)');

  // 2. CORS Allowlist: untrusted origin must not get Access-Control-Allow-Origin
  {
    const res = createMockRes();
    await b2Handler({ method: 'OPTIONS', query: {}, headers: { origin: 'https://evil.example' } }, res);
    assert.equal(res.headers['Access-Control-Allow-Origin'], undefined);
  }
  console.log('PASS: CORS rejects untrusted origins');

  // 3. IDOR / Tracking validation: must require valid order_code and 4-digit phone_last4
  {
    const res = createMockRes();
    await b2Handler({ method: 'GET', query: { action: 'track-order', order_code: 'ORD-1234', phone_last4: '' }, headers: {} }, res);
    assert.equal(res.statusCode, 400);
  }
  console.log('PASS: Track order enforces phone_last4 verification');

  // 4. Negative Quantity Exploit: save-order rejects qty <= 0 and qty > 50
  {
    const resNeg = createMockRes();
    await b2Handler({
      method: 'POST',
      query: { action: 'save-order' },
      headers: {},
      body: { order: { order_code: 'ORD-TEST1234', shipping_address: { items: [{ code: 'BFSP', qty: -2 }] } } }
    }, resNeg);
    assert.equal(resNeg.statusCode, 400);
  }
  console.log('PASS: Negative quantity rejected with 400');

  // 5. Payment Endpoint: fails closed if ZINI_API_KEY missing and validates inputs
  {
    const prevKey = process.env.ZINI_API_KEY;
    delete process.env.ZINI_API_KEY;
    const resNoKey = createMockRes();
    await payHandler({ method: 'POST', headers: {}, body: { order_code: 'ORD-TEST1234' } }, resNoKey);
    assert.equal(resNoKey.statusCode, 500);

    process.env.ZINI_API_KEY = 'test-only-dummy-key';
    const resBadQty = createMockRes();
    await payHandler({
      method: 'POST',
      headers: {},
      body: { order_code: 'ORD-TEST1234', customer_phone: '01712345678', items: [{ code: 'BFSP', qty: -1 }] }
    }, resBadQty);
    assert.equal(resBadQty.statusCode, 400);
    if (prevKey !== undefined) process.env.ZINI_API_KEY = prevKey;
    else delete process.env.ZINI_API_KEY;
  }
  console.log('PASS: Payment endpoint fails closed without key & rejects negative quantity');
}

runTests().catch(err => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});
