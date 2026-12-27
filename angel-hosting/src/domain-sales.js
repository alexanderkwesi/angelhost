// Domain sales: a different price per extension, paid through Flutterwave.
// Registration at the registry is manual: an admin registers paid orders, then marks them "registered".
const dns = require('dns').promises;
const db = require('./db');

// Yearly retail prices in ANGEL currency (NGN). Override with ANGEL_DOMAIN_PRICES_JSON.
const DEFAULTS = {
  '.com.ng': 7500, '.org.ng': 7000, '.net.ng': 6500, '.name.ng': 1500, '.ng': 16500,
  '.com': 22000, '.net': 24000, '.org': 21000, '.africa': 28000, '.io': 75000,
};
function prices() {
  const raw = (process.env.ANGEL_DOMAIN_PRICES_JSON || '').trim();
  if (!raw || raw === '{}') return DEFAULTS;
  return Object.fromEntries(Object.entries(JSON.parse(raw)).filter(([k, v]) => k.startsWith('.') && Number.isInteger(v) && v > 0));
}
// One label plus a sold extension, e.g. "mybiz.com.ng".
function quote(input) {
  const name = String(input || '').trim().toLowerCase().replace(/\.$/, '');
  const list = prices();
  const tld = Object.keys(list).sort((a, b) => b.length - a.length).find(t => name.endsWith(t));
  if (!tld) return null;
  const label = name.slice(0, -tld.length);
  if (!/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) return null;
  return { domain_name: name, tld, amount: list[tld] };
}
const sold = name => !!db.prepare("SELECT 1 FROM domain_orders WHERE domain_name=? AND status IN ('paid','registered')").get(name);
// A DNS lookup is only a first filter; the registry has the final word.
async function availability(name) {
  if (sold(name)) return 'taken';
  try { await dns.resolveNs(name); return 'taken'; }
  catch (e) { return e.code === 'ENOTFOUND' ? 'likely_available' : e.code === 'ENODATA' ? 'taken' : 'unknown'; }
}
// Called once a payment has been verified.
function fulfil(payment) {
  const q = quote(payment.product_id);
  const status = sold(payment.product_id) ? 'needs_refund' : 'paid';
  db.prepare('INSERT INTO domain_orders(id,user_id,domain_name,tld,amount,currency,status,payment_id) VALUES(?,?,?,?,?,?,?,?)')
    .run(require('crypto').randomUUID(), payment.user_id, payment.product_id, q ? q.tld : '', payment.amount, payment.currency, status, payment.id);
}

function routes(app, { auth, admin, fail, currency, startCheckout, domainLink }) {
  app.get('/api/domains/catalog', (q, s) => s.json({ currency, period: '1 year', extensions: Object.entries(prices()).map(([tld, amount]) => ({ tld, amount })) }));
  app.get('/api/domains/check', auth, async (q, s, next) => {
    try {
      const item = quote(q.query.name);
      if (!item) return fail(s, 422, 'Enter a name with a supported extension, e.g. mybiz.com.ng');
      s.json({ ...item, currency, availability: await availability(item.domain_name) });
    } catch (e) { next(e); }
  });
  app.post('/api/domains/purchase', auth, async (q, s) => {
    try {
      const item = quote(q.body.domain_name);
      if (!item) return fail(s, 422, 'Enter a name with a supported extension, e.g. mybiz.com.ng');
      const state = await availability(item.domain_name);
      if (state === 'taken') return fail(s, 409, `${item.domain_name} is already taken`);
      if (state === 'unknown') return fail(s, 503, 'Could not check availability. Try again shortly.');
      const out = startCheckout({ user: q.user, kind: 'domain', productId: item.domain_name, amount: item.amount, link: domainLink(item.tld), duration: 365 });
      s.json({ ...out, ...item, currency });
    } catch (e) {
      console.error('Domain checkout', e.message);
      fail(s, e.status || 500, e.status ? e.message : 'Could not start checkout');
    }
  });
  app.get('/api/domains/orders', auth, (q, s) => s.json(db.prepare('SELECT id,domain_name,tld,amount,currency,status,created_at,registered_at FROM domain_orders WHERE user_id=? ORDER BY created_at DESC').all(q.user.id)));
  app.get('/api/admin/domain-orders', auth, admin, (q, s) => s.json(db.prepare('SELECT o.*,u.email FROM domain_orders o JOIN users u ON u.id=o.user_id ORDER BY o.created_at DESC LIMIT 500').all()));
  app.patch('/api/admin/domain-orders/:id', auth, admin, (q, s) => {
    const { status } = q.body || {};
    if (!['registered', 'refunded'].includes(status)) return fail(s, 422, 'Status must be registered or refunded');
    const r = db.prepare("UPDATE domain_orders SET status=?,registered_at=CASE WHEN ?='registered' THEN CURRENT_TIMESTAMP ELSE registered_at END WHERE id=?").run(status, status, q.params.id);
    r.changes ? s.json({ id: q.params.id, status }) : fail(s, 404, 'Order not found');
  });
}
module.exports = { routes, fulfil, quote, prices };
