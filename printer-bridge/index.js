// PLEATED — Local ESC/POS Thermal Printer Bridge (58mm / 80mm, LAN TCP or USB)
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';

const API_BASE = process.env.PLEATED_API_BASE || 'https://www.pleated.store/api/b2-storage';
const ADMIN_TOKEN = process.env.ADMIN_API_SECRET || '';
const PRINTER_TYPE = (process.env.PRINTER_CONNECTION_TYPE || 'lan').toLowerCase(); // 'lan' or 'usb'
const PRINTER_ADDRESS = process.env.PRINTER_ADDRESS || '192.168.1.100:9100'; // IP:port for LAN, or device path for USB
const PAPER_WIDTH = Number(process.env.PRINTER_WIDTH || 80); // 58 or 80

const PRINTED_LOG = path.join(process.cwd(), 'printed-orders.json');
const printedSet = new Set(
  fs.existsSync(PRINTED_LOG) ? JSON.parse(fs.readFileSync(PRINTED_LOG, 'utf8')) : []
);

function savePrinted(orderCode) {
  printedSet.add(orderCode);
  fs.writeFileSync(PRINTED_LOG, JSON.stringify([...printedSet], null, 2));
}

function formatEscPosReceipt(order) {
  const ship = order.shipping_address || {};
  const items = Array.isArray(ship.items) ? ship.items : [];
  const delivery = Number(ship.delivery_charge || 80);
  const total = Number(order.total_amount || 0);
  const advance = Number(order.advance_paid || 0);
  const codRemaining = order.cod_remaining !== undefined ? Number(order.cod_remaining) : Math.max(0, total - advance);
  const subtotal = Math.max(0, total - delivery);
  const sep = PAPER_WIDTH <= 58 ? '--------------------------------' : '------------------------------------------';

  const lines = [
    '\x1B\x40',       // ESC @ Initialize
    '\x1B\x61\x01',   // Center align
    '\x1B\x45\x01',   // Bold ON
    'PLEATED\n',
    '\x1B\x45\x00',
    `${sep}\n`,
    '\x1B\x61\x00',   // Left align
    `ORDER ID: ${order.order_code}\n`,
    `DATE: ${new Date(order.created_at || Date.now()).toLocaleString()}\n\n`,
    `CUSTOMER: ${order.customer_name || ship.name || ''}\n`,
    `PHONE: ${order.customer_phone || ship.phone || ''}\n`,
    `ADDRESS: ${ship.address || order.delivery_address || ''}\n\n`,
    'ITEMS:\n',
    ...items.map(i =>
      `${i.name}\n  SIZE: ${i.size || 'M'}  QTY: ${i.qty || 1}  PRICE: BDT ${(Number(i.price) || 0) * (Number(i.qty) || 1)}\n`
    ),
    `${sep}\n`,
    `SUBTOTAL: BDT ${subtotal}\n`,
    `DELIVERY: BDT ${delivery}\n`,
    `ADVANCE PAID: BDT ${advance}\n`,
    `COD REMAINING: BDT ${codRemaining}\n\n`,
    'PAYMENT: ADVANCE VERIFIED\n',
    'COURIER: PATHAO\n',
    `CONSIGNMENT: ${order.pathao_consignment_id || 'PENDING'}\n`,
    `${sep}\n`,
    '\x1B\x61\x01',
    'THANK YOU FOR SHOPPING\nWITH PLEATED\n\n\n',
    '\x1D\x56\x41\x03' // GS V A - Partial Cut
  ];

  return Buffer.from(lines.join(''), 'utf8');
}

function sendToPrinter(buffer) {
  return new Promise((resolve, reject) => {
    if (PRINTER_TYPE === 'usb') {
      fs.writeFile(PRINTER_ADDRESS, buffer, (err) => (err ? reject(err) : resolve()));
      return;
    }
    const [host, portStr] = PRINTER_ADDRESS.split(':');
    const port = Number(portStr || 9100);
    const client = new net.Socket();
    client.setTimeout(5000);
    client.connect(port, host, () => {
      client.write(buffer, () => {
        client.end();
        resolve();
      });
    });
    client.on('error', reject);
    client.on('timeout', () => {
      client.destroy();
      reject(new Error('Printer connection timed out'));
    });
  });
}

async function pollPrintQueue() {
  if (!ADMIN_TOKEN) {
    console.warn('[Printer Bridge] Waiting for ADMIN_API_SECRET configuration...');
    return;
  }
  try {
    const res = await fetch(`${API_BASE}?action=print-queue`, {
      headers: { 'Authorization': `Bearer ${ADMIN_TOKEN}` }
    });
    if (!res.ok) return;
    const { jobs } = await res.json();
    for (const order of (jobs || [])) {
      if (printedSet.has(order.order_code)) continue;
      try {
        await sendToPrinter(formatEscPosReceipt(order));
        savePrinted(order.order_code);
        await fetch(`${API_BASE}?action=update-print-status`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${ADMIN_TOKEN}` },
          body: JSON.stringify({ order_code: order.order_code, print_status: 'PRINTED' })
        });
        console.log(`[Printer Bridge] Printed ${order.order_code}`);
      } catch (err) {
        console.error(`[Printer Bridge] Failed ${order.order_code}:`, err.message);
        await fetch(`${API_BASE}?action=update-print-status`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${ADMIN_TOKEN}` },
          body: JSON.stringify({ order_code: order.order_code, print_status: 'FAILED' })
        }).catch(() => {});
      }
    }
  } catch (err) {
    console.error('[Printer Bridge] Poll error:', err.message);
  }
}

console.log(`[Printer Bridge] Started (${PRINTER_TYPE.toUpperCase()} @ ${PRINTER_ADDRESS}, ${PAPER_WIDTH}mm)`);
setInterval(pollPrintQueue, 10000);
pollPrintQueue();
