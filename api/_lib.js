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

// Lectura/escritura directa con la clave secreta (solo servidor)
async function tabla(path, opts = {}) {
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!key) throw new Error('Falta configurar SUPABASE_SECRET_KEY en Vercel');
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, {
    method: opts.method || 'GET',
    headers: { apikey: key, 'Content-Type': 'application/json', Prefer: 'return=representation' + (opts.upsert ? ',resolution=merge-duplicates' : '') },
    body: opts.body ? JSON.stringify(opts.body) : undefined
  });
  const txt = await r.text();
  let j = null; try { j = txt ? JSON.parse(txt) : null; } catch (e) {}
  if (!r.ok) throw new Error((j && j.message) || `Supabase ${r.status}`);
  return j;
}

// ¿El que llama es un administrador logueado en el panel? (manda su sesión en Authorization)
async function esAdmin(req) {
  const tok = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!tok || tok.split('.').length !== 3) return false;
  const r = await fetch(`${SB_URL}/rest/v1/rpc/es_admin`, { method: 'POST', headers: { apikey: SB_PUB, Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' }, body: '{}' });
  return r.ok && (await r.json()) === true;
}

// ---------- Telegram ----------
async function tg(metodo, datos) {
  const tok = process.env.TELEGRAM_BOT_TOKEN;
  if (!tok) throw new Error('Falta configurar TELEGRAM_BOT_TOKEN en Vercel');
  const r = await fetch(`https://api.telegram.org/bot${tok}/${metodo}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(datos || {}) });
  const j = await r.json().catch(() => ({}));
  if (!j.ok) throw new Error('Telegram: ' + (j.description || r.status));
  return j.result;
}
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const hm = (m) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
const html = (s) => String(s == null ? '' : s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const plata = (n) => '$' + Math.round(+n || 0).toLocaleString('es-AR');
function diaTxt(f) { const [y, m, d] = String(f).split('-').map(Number); const dt = new Date(Date.UTC(y, m - 1, d)); return `${DIAS[dt.getUTCDay()]} ${d}/${m}`; }
function telWa(t) { let d = String(t || '').replace(/\D/g, ''); if (!d) return ''; if (d.startsWith('54')) return d; d = d.replace(/^0/, ''); return '549' + d; }
function waLink(tel, texto) { const n = telWa(tel); return n ? `https://wa.me/${n}?text=${encodeURIComponent(texto)}` : null; }
function hoyAR() { return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date()); }

async function chats(barberoId) {
  const l = await tabla('telegram_chats?select=chat_id,barbero_id');
  return (l || []).filter((c) => !c.barbero_id || !barberoId || c.barbero_id === barberoId);
}
async function enviar(lista, texto, botones) {
  let ok = 0;
  for (const c of lista) {
    try { await tg('sendMessage', { chat_id: c.chat_id, text: texto, parse_mode: 'HTML', disable_web_page_preview: true, ...(botones ? { reply_markup: { inline_keyboard: botones } } : {}) }); ok++; }
    catch (e) { console.error('telegram', c.chat_id, e.message); }
  }
  return ok;
}

// Aviso de turno nuevo (una sola vez por turno). Devuelve cuántos avisos salieron.
async function avisarTurno(id, sitio) {
  if (!process.env.TELEGRAM_BOT_TOKEN || !UUID.test(id || '')) return 0;
  const t = await rpc('marcar_avisado', { p_id: id }, true);
  if (!t) return 0;
  const nombre = String(t.nombre || '').split(' ')[0];
  let conf = `Hola ${nombre}! Te confirmamos tu turno en Kairo Studio Barbería: ${diaTxt(t.fecha)} a las ${hm(t.hora)} h, ${t.servicio} con ${t.barbero}. Av. San Martín 1846, Baradero. Si no podés venir, avisanos por acá así liberamos el horario. ¡Te esperamos!`;
  try {
    const [cm] = await tabla('config?clave=in.(mensajes,negocio)&select=clave,valor').then((l) => [Object.fromEntries((l || []).map((x) => [x.clave, x.valor]))]);
    const tpl = cm.mensajes && String(cm.mensajes.confirmacion || '').trim(), ng = cm.negocio || {};
    if (tpl) conf = tpl.replace(/\{(\w+)\}/g, (a, k) => ({ nombre, negocio: ng.nombre || 'Kairo Studio Barbería', dia: diaTxt(t.fecha), cuando: diaTxt(t.fecha), hora: hm(t.hora), servicio: t.servicio, barbero: t.barbero,
      direccion: [ng.direccion || 'Av. San Martín 1846', ng.ciudad || 'Baradero'].join(', '), reservar: `${sitio}/reservar/` })[k] ?? a);
  } catch (e) { /* si falla, va el mensaje de siempre */ }
  const texto = `💈 <b>Turno nuevo${t.origen === 'web' ? ' desde la web' : ''}</b>\n` +
    `📅 ${html(diaTxt(t.fecha))} · <b>${hm(t.hora)} h</b>\n✂️ ${html(t.servicio)} con ${html(t.barbero)}\n` +
    `👤 ${html(t.nombre)}${t.telefono ? ' · ' + html(t.telefono) : ''}${t.visitas ? ` · vino ${t.visitas} ${t.visitas == 1 ? 'vez' : 'veces'}` : ' · primera vez'}\n` +
    (t.pago_estado === 'aprobado' ? `💰 Seña pagada: ${plata(t.sena)} (resta ${plata(t.precio - t.sena)})\n` : `💵 ${plata(t.precio)} en el local\n`) +
    (t.nota ? `💬 “${html(t.nota)}”` : '');
  const wa = waLink(t.telefono, conf);
  const botones = [[...(wa ? [{ text: '✅ Confirmar por WhatsApp', url: wa }] : []), { text: '📋 Ver agenda', url: `${sitio}/panel/` }]];
  return enviar(await chats(t.barbero_id), texto.trim(), botones);
}

// El cliente avisó que transfirió la seña: Ramiro tiene que mirar su cuenta y marcarla en el panel.
async function avisarSena(t, sitio) {
  if (!process.env.TELEGRAM_BOT_TOKEN) return 0;
  const nombre = String(t.nombre || '').split(' ')[0];
  const texto = `💸 <b>Seña para verificar: ${plata(t.sena)}</b>\n` +
    `👤 ${html(t.nombre)}${t.telefono ? ' · ' + html(t.telefono) : ''}\n📅 ${html(diaTxt(t.fecha))} · <b>${hm(t.hora)} h</b>\n✂️ ${html(t.servicio)} con ${html(t.barbero)}\n\n` +
    'Dice que ya transfirió. Fijate en tu cuenta y, si llegó, tocá <b>Seña recibida</b> en el panel.';
  const wa = waLink(t.telefono, `Hola ${nombre}! Te escribimos de Kairo Studio Barbería por la seña de tu turno del ${diaTxt(t.fecha)} a las ${hm(t.hora)} h.`);
  return enviar(await chats(t.barbero_id), texto, [[{ text: '📋 Abrir el panel', url: `${sitio}/panel/` }, ...(wa ? [{ text: '💬 Escribirle', url: wa }] : [])]]);
}

// Las señas nuevas son por transferencia (api/transferencia). Esto queda para los pagos de Mercado Pago
// que ya estaban hechos o en curso: consulta el pago y lo aplica al turno.
async function procesarPago(paymentId, turnoEsperado, sitio) {
  if (!/^\d+$/.test(String(paymentId || ''))) return { ok: false, motivo: 'id de pago inválido' };
  const p = await mp(`/v1/payments/${paymentId}`);
  const turno = p.external_reference;
  if (!UUID.test(turno || '')) return { ok: false, motivo: 'pago sin turno' };
  if (turnoEsperado && turnoEsperado !== turno) return { ok: false, motivo: 'el pago es de otro turno' };
  const r = await rpc('confirmar_pago', { p_turno: turno, p_payment: String(p.id), p_monto: p.transaction_amount || 0, p_estado: p.status }, true);
  if (p.status === 'approved') { try { await avisarTurno(turno, sitio || process.env.SITE_URL || 'https://www.barberiakairo.com.ar'); } catch (e) { console.error('aviso', e.message); } }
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

module.exports = { rpc, mp, tabla, esAdmin, tg, enviar, chats, avisarTurno, avisarSena, procesarPago, base, body, UUID, hm, html, plata, diaTxt, waLink, hoyAR };
