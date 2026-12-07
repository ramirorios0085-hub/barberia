// Funciones compartidas del servidor (Vercel). Las claves secretas se cargan como variables de entorno
// en Vercel → Settings → Environment Variables: SUPABASE_SECRET_KEY y MP_ACCESS_TOKEN. Nunca en el código.
const SB_URL = process.env.SUPABASE_URL || 'https://hecmwnyfrsrqayzjzpje.supabase.co';
const SB_PUB = 'sb_publishable_ny7b96xFF5iHmKKAtz-rvw_v6ukcbpF';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function rpc(fn, args, secreta) {
  const key = secreta ? process.env.SUPABASE_SECRET_KEY : SB_PUB;
  if (!key) throw new Error('Falta configurar SUPABASE_SECRET_KEY en Vercel');
  const r = await fetch(`${SB_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: key, 'Content-Type': 'application/json' },
    body: JSON.stringify(args || {})
  });
  const txt = await r.text();
  let j = null; try { j = txt ? JSON.parse(txt) : null; } catch (e) {}
  if (!r.ok) throw new Error((j && j.message) || `Supabase ${r.status}`);
  return j;
}

async function mp(path, opts = {}) {
  const tok = process.env.MP_ACCESS_TOKEN;
  if (!tok) throw new Error('Falta configurar MP_ACCESS_TOKEN en Vercel');
  const r = await fetch('https://api.mercadopago.com' + path, {
    method: opts.method || 'GET',
    headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json', ...(opts.headers || {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Mercado Pago ${r.status}: ${j.message || j.error || ''}`);
  return j;
}

// Consulta el pago en Mercado Pago (la fuente de verdad) y lo aplica al turno.
async function procesarPago(paymentId, turnoEsperado) {
  if (!/^\d+$/.test(String(paymentId || ''))) return { ok: false, motivo: 'id de pago inválido' };
  const p = await mp(`/v1/payments/${paymentId}`);
  const turno = p.external_reference;
  if (!UUID.test(turno || '')) return { ok: false, motivo: 'pago sin turno' };
  if (turnoEsperado && turnoEsperado !== turno) return { ok: false, motivo: 'el pago es de otro turno' };
  const r = await rpc('confirmar_pago', { p_turno: turno, p_payment: String(p.id), p_monto: p.transaction_amount || 0, p_estado: p.status }, true);
  return { ok: true, turno, estado: p.status, r };
}

function base(req) {
  if (process.env.SITE_URL) return process.env.SITE_URL.replace(/\/$/, '');
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  const proto = req.headers['x-forwarded-proto'] || (String(host).startsWith('localhost') || String(host).startsWith('127.') ? 'http' : 'https');
  return `${proto}://${host}`;
}

function body(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  try { return JSON.parse(req.body || '{}'); } catch (e) { return {}; }
}

module.exports = { rpc, mp, procesarPago, base, body, UUID };
