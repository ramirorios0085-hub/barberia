/* Panel de Kairo Studio Barbería: agenda, caja, clientes y Club Kairo, gastos, stock, barberos y ajustes.
   Usa Supabase con el usuario logueado: la base solo deja leer y escribir a los mails cargados como administradores. */
(function(){
  'use strict';
  var K = window.KAIRO, $ = function(id){ return document.getElementById(id); };
  var ICON = '/img/icons.svg#';
  var urlTipo = (/type=(invite|recovery|signup|magiclink)/.exec(location.hash) || [])[1] || '';
  var sb = window.supabase.createClient(K.SB_URL, K.SB_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'implicit' } });
  var main = $('main');
  var D = { barberos: [], servicios: [], config: {}, horarios: [], especiales: {}, libres: [] };
  // Quién usa el panel: admin = Ramiro (todo) · barbero = un barbero con su usuario · como = Ramiro viendo el panel de un barbero
  var ROL = { admin: false, barbero: null, como: null };
  function vistaBarbero(){ return ROL.como || ROL.barbero; }
  function nombreCorto(b){ return b ? (b.apodo || b.nombre.split(' ')[0]) : ''; }
  var MEDIOS = [['efectivo', 'Efectivo'], ['transferencia', 'Transferencia']];
  var MEDIOS_VIEJOS = { mercadopago: 'Mercado Pago', debito: 'Débito', credito: 'Crédito' };   // ya no se ofrecen: solo para leer cobros viejos
  var ESTADOS = { reservado: ['Reservado', ''], confirmado: ['Confirmado', 'ok'], pendiente_pago: ['Esperando seña', 'blue'], atendido: ['Atendido', 'ok'], ausente: ['No vino', 'bad'], cancelado: ['Cancelado', 'bad'] };

  // ---------- utilidades ----------
  function ic(n, cls){ return '<svg aria-hidden="true"' + (cls ? ' class="' + cls + '"' : '') + '><use href="' + ICON + n + '"/></svg>'; }
  function esc(s){ return K.esc(s); }
  function money(n){ return K.money(n); }
  function hoy(){ return K.now().ds; }
  function tstr(m){ return K.pad(Math.floor(m / 60)) + ':' + K.pad(m % 60); }
  function tmin(s){ var p = String(s || '').split(':'); return p.length < 2 ? NaN : (+p[0]) * 60 + (+p[1]); }
  function medioTxt(m){ var x = MEDIOS.filter(function(a){ return a[0] === m; })[0]; return x ? x[1] : (MEDIOS_VIEJOS[m] || m || ''); }
  function barbero(id){ return D.barberos.filter(function(b){ return b.id === id; })[0]; }
  function servicio(id){ return D.servicios.filter(function(s){ return s.id === id; })[0]; }
  function meta(){ return (D.config.fidelidad && +D.config.fidelidad.cortes) || 6; }
  // Club Kairo: premio, premios intermedios y vencimiento (Ajustes → Club Kairo)
  function cfgClub(){ return D.config.fidelidad || {}; }
  function premio(){ return String(cfgClub().premio || '').trim() || 'Corte gratis'; }
  function hitos(){ return (cfgClub().hitos || []).filter(function(h){ return h && +h.sellos > 0 && +h.sellos < meta() && String(h.premio || '').trim(); }).sort(function(a, b){ return a.sellos - b.sellos; }); }
  function venceDias(){ return +cfgClub().vence_dias || 0; }
  function clubTxt(){ return 'Club Kairo: cada ' + meta() + ' cortes, ' + premio().toLowerCase() + (venceDias() ? ' · los sellos duran ' + venceTxt(venceDias()) : '') + '.'; }
  function venceTxt(d){ var m = Math.round(d / 30); return m >= 1 ? (m === 1 ? '1 mes' : m + ' meses') : d + ' días'; }
  function club(r){ // { s: sellos de la tarjeta actual, d: premios para usar, v: fecha en que vence el sello más viejo }
    if (!r) return { s: 0, d: 0, v: null };
    if (r.club_sellos != null) return { s: +r.club_sellos, d: +r.club_disp || 0, v: r.club_vence || null };
    var m = meta(), val = +r.validos || 0; return { s: val % m, d: Math.max(0, Math.floor(val / m) - (+r.gratis_usados || 0)), v: null };
  }
  function premiosTxt(d){ return d > 1 ? d + ' premios (' + premio().toLowerCase() + ')' : 'su premio: ' + premio().toLowerCase(); }
  function hitoEn(n){ return hitos().filter(function(h){ return +h.sellos === n; })[0] || null; }
  function proxHito(n){ return hitos().filter(function(h){ return +h.sellos > n; })[0] || null; }
  function minPago(){ return (D.config.turnos && +D.config.turnos.minutos_pago) || 20; }
  function mesDe(ds){ return ds.slice(0, 7); }
  function finMes(ym){ var p = ym.split('-'); return K.iso(new Date(+p[0], +p[1], 0)); }
  function mesNombre(ym){ var p = ym.split('-'); return K.cap(K.MONTHS[+p[1] - 1]) + ' ' + p[0]; }
  function sumarMes(ym, n){ var p = ym.split('-'), d = new Date(+p[0], +p[1] - 1 + n, 1); return d.getFullYear() + '-' + K.pad(d.getMonth() + 1); }
  // Seña por transferencia: el cliente avisa que transfirió (queda "reservado") y Ramiro la marca como recibida
  function alias(){ return String((D.config.transferencia || {}).alias || '').trim(); }
  function senaImpaga(t){ return !!t.requiere_pago && t.pago_estado !== 'aprobado' && ['pendiente_pago', 'reservado', 'confirmado'].indexOf(t.estado) > -1; }
  function senaAvisada(t){ return senaImpaga(t) && t.estado === 'reservado'; }
  function minutosTxt(m){ return m < 60 ? m + ' min' : m % 60 ? (m / 60).toFixed(1).replace('.', ',') + ' h' : m / 60 + ' h'; }
  function vencido(t){ return t.estado === 'pendiente_pago' && t.pago_estado !== 'aprobado' && (Date.now() - new Date(t.creado).getTime()) > minPago() * 60000; }
  function activo(t){ return t.estado !== 'cancelado' && !vencido(t); }
  function descEfectivo(t){ var s = servicio(t.servicio_id), e = K.efectivo(s); return e != null ? +s.precio - e : 0; }
  function precioPor(t, medio){ return medio === 'efectivo' ? Math.max(0, (+t.precio) - descEfectivo(t)) : +t.precio; }
  function precioSvcTxt(s){ var e = K.efectivo(s); return e != null ? money(s.precio) + ' transf. · ' + money(e) + ' efectivo' : money(s.precio); }
  function senaPagada(t){ return t.pago_estado === 'aprobado' ? +t.sena || 0 : 0; }
  function facturado(t){ return t.gratis ? 0 : (+t.cobrado || 0) + senaPagada(t); }
  async function q(p){ var r = await p; if (r.error) throw new Error(r.error.message); return r.data; }
  async function todo(build){ // pagina de a 1000 (límite de Supabase)
    var out = [], i = 0, r;
    do { r = await q(build().range(i, i + 999)); out = out.concat(r || []); i += 1000; } while (r && r.length === 1000);
    return out;
  }
  function toast(msg, err){
    var t = $('toast'); t.textContent = msg; t.classList.toggle('err', !!err); t.classList.add('show');
    clearTimeout(toast.h); toast.h = setTimeout(function(){ t.classList.remove('show'); }, err ? 5000 : 2600);
  }
  function fallo(e){ console.error(e); toast(e.message || 'Algo salió mal', true); }
  function opts(list, sel){ return list.map(function(o){ return '<option value="' + esc(o[0]) + '"' + (String(o[0]) === String(sel) ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join(''); }
  function regalo(){ var c = D.config.cumpleanos; return c && c.activo !== false && c.regalo ? c.regalo : ''; }
  function cumpleMes(f){ return f && +f.slice(5, 7) === +hoy().slice(5, 7); }
  function cumpleTxt(f){ if (!f) return ''; var d = K.parse(f); return d.getDate() + ' de ' + K.MONTHS[d.getMonth()]; }
  function diasAlCumple(f){ // 0 = hoy
    if (!f) return 999; var h = K.parse(hoy()), d = new Date(h.getFullYear(), +f.slice(5, 7) - 1, +f.slice(8, 10));
    if (d < h) d.setFullYear(h.getFullYear() + 1); return Math.round((d - h) / 864e5);
  }
  // ---------- plantillas de mensajes (Mensajes → Plantillas) ----------
  var PLANT = {
    confirmacion: ['Confirmación de turno', 'Hola {nombre}! Te confirmamos tu turno en {negocio}:\n📅 {dia} a las {hora} h\n✂️ {servicio} con {barbero}\n📍 {direccion}\n\nSi no podés venir, avisanos por acá así liberamos el horario. ¡Te esperamos!'],
    recordatorio: ['Recordatorio del turno', 'Hola {nombre}! Te recordamos tu turno de {cuando} a las {hora} h en {negocio} ({direccion}). ¿Venís? 💈'],
    cumple: ['Feliz cumpleaños', '¡Feliz cumple, {nombre}! 🎂 Te saluda todo el equipo de {negocio}.{regalo}'],
    vuelve: ['Te extrañamos', 'Hola {nombre}! Hace un tiempo que no te vemos por {negocio} 💈 ¿Arreglamos un corte? Reservá en un minuto acá: {reservar}'],
    vence: ['Sellos por vencer', 'Hola {nombre}! Te escribimos de {negocio} 💈 Tenés {sellos} sellos en tu tarjeta del Club Kairo que vencen el {vence}. Reservá antes y no los perdés: te faltan {faltan} para {premio}.\nReservá acá: {reservar}'],
    premio: ['Premio sin usar', 'Hola {nombre}! Tenés tu premio del Club Kairo esperándote en {negocio}: {premio} 🎁 Reservá y avisanos que lo querés usar: {reservar}'],
    promo: ['Promo o novedad', 'Hola {nombre}! Te escribimos de {negocio} 💈 (Escribí acá la promo o la novedad). Reservá en {reservar}']
  };
  var VARS_AYUDA = '{nombre} {negocio} {dia} {hora} {cuando} {servicio} {barbero} {direccion} {reservar} {sellos} {faltan} {premio} {vence} {tarjeta} {regalo}';
  function plantilla(k){ var m = D.config.mensajes || {}; return (m[k] && String(m[k]).trim()) || PLANT[k][1]; }
  function llenar(tpl, v){ return String(tpl).replace(/\{(\w+)\}/g, function(a, k){ return v[k] != null ? v[k] : a; }); }
  function primerNombre(n){ return String(n || '').trim().split(' ')[0]; }
  function varsBase(){ return { negocio: K.CFG.nombre, direccion: K.CFG.direccion + ', ' + K.CFG.ciudad, reservar: location.origin + '/reservar/' }; }
  function varsTurno(t){
    var b = barbero(t.barbero_id), dl = K.dayLabel(t.fecha);
    return Object.assign(varsBase(), { nombre: primerNombre(t.nombre), dia: K.cap(K.nice(t.fecha)), cuando: dl === 'hoy' || dl === 'mañana' ? dl : K.nice(t.fecha), hora: K.hm(t.hora), servicio: t.servicio_nombre || '', barbero: b ? b.nombre : '' });
  }
  function varsCliente(c){
    var e = club(c);
    return Object.assign(varsBase(), { nombre: primerNombre(c.nombre), sellos: e.s, faltan: Math.max(0, meta() - e.s), premio: premio().toLowerCase(), vence: e.v ? K.short(e.v) : '', tarjeta: c.token ? linkTarjeta(c) : '',
      regalo: regalo() ? ' Este mes te regalamos ' + regalo() + ': reservá cuando quieras en ' + location.origin + '/reservar/ y avisanos que es tu cumple.' : '' });
  }
  function msgCumple(c){ return llenar(plantilla('cumple'), varsCliente(c)); }
  function linkTarjeta(c){ return location.origin + '/cliente/?t=' + c.token; }
  function waCliente(tel, msg){ return K.waLink(msg, K.telWa(tel)); }

  // ---------- modal ----------
  function modal(o){
    var w = document.createElement('div');
    w.className = 'md-wrap';
    w.innerHTML = '<div class="md" role="dialog" aria-modal="true" aria-label="' + esc(o.title) + '"' + (o.wide ? ' style="width:min(760px,100%)"' : '') + '><div class="md-h"><h2>' + o.title + '</h2><button type="button" class="md-x" aria-label="Cerrar">' + ic('close') + '</button></div>' +
      '<form novalidate><div class="md-b">' + o.body + '</div><p class="form-err" hidden></p>' +
      (o.ok !== false ? '<div class="md-f"><button type="button" class="btn btn-ghost" data-close>' + (o.cancel || 'Cancelar') + '</button><button type="submit" class="btn ' + (o.okClass || 'btn-primary') + '">' + (o.ok || 'Guardar') + '</button></div>' : '') +
      '</form></div>';
    document.body.appendChild(w);
    document.body.style.overflow = 'hidden';
    var f = w.querySelector('form'), err = w.querySelector('.form-err');
    function cerrar(){ w.remove(); if (!document.querySelector('.md-wrap')) document.body.style.overflow = ''; document.removeEventListener('keydown', esc1); }
    function esc1(e){ if (e.key === 'Escape') cerrar(); }
    document.addEventListener('keydown', esc1);
    w.addEventListener('click', function(e){ if (e.target === w || e.target.closest('.md-x') || e.target.closest('[data-close]')) cerrar(); });
    f.addEventListener('submit', async function(e){
      e.preventDefault();
      if (!o.onOk) return cerrar();
      var b = f.querySelector('[type=submit]'); b.disabled = true; err.hidden = true;
      try { var r = await o.onOk(w); if (r !== false) cerrar(); }
      catch(x){ err.textContent = x.message; err.hidden = false; console.error(x); }
      b.disabled = false;
    });
    var m = { el: w, close: cerrar, val: function(n){ var el = w.querySelector('[name="' + n + '"]'); return el ? (el.type === 'checkbox' ? el.checked : el.value.trim()) : ''; }, $: function(s){ return w.querySelector(s); } };
    if (o.onOpen) o.onOpen(m);
    var first = w.querySelector('input:not([type=hidden]):not([type=checkbox]),select,textarea'); if (first && !o.noFocus) setTimeout(function(){ first.focus(); }, 60);
    return m;
  }
  function fld(label, name, value, extra){ extra = extra || {};
    var input = extra.select != null ? '<select name="' + name + '" id="m-' + name + '">' + extra.select + '</select>' :
      extra.area ? '<textarea name="' + name + '" id="m-' + name + '">' + esc(value || '') + '</textarea>' :
      '<input name="' + name + '" id="m-' + name + '" type="' + (extra.type || 'text') + '" value="' + esc(value == null ? '' : value) + '"' + (extra.attrs || '') + '>';
    return '<div class="field' + (extra.full ? ' full' : '') + '"' + (extra.hidden ? ' hidden' : '') + '><label for="m-' + name + '">' + label + '</label>' + input + (extra.hint ? '<span class="hint">' + extra.hint + '</span>' : '') + '</div>';
  }
  function chk(label, name, on){ return '<label class="tog"><input type="checkbox" name="' + name + '"' + (on ? ' checked' : '') + '>' + label + '</label>'; }
  function num(v){ var n = parseFloat(String(v).replace(/\./g, '').replace(',', '.')); return isNaN(n) ? 0 : n; }

  // ---------- fotos ----------
  async function subirFoto(file, carpeta){
    var img = await new Promise(function(ok, ko){ var i = new Image(); i.onload = function(){ ok(i); }; i.onerror = ko; i.src = URL.createObjectURL(file); });
    var max = 800, sc = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas');
    c.width = Math.round(img.width * sc); c.height = Math.round(img.height * sc);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    var blob = await new Promise(function(ok){ c.toBlob(ok, 'image/webp', .86); });
    var path = carpeta + '/' + Date.now() + '.webp';
    await q(sb.storage.from('fotos').upload(path, blob, { contentType: 'image/webp', upsert: true }));
    return sb.storage.from('fotos').getPublicUrl(path).data.publicUrl;
  }

  // ---------- datos base ----------
  async function cargarBase(){
    var r = await Promise.all([
      q(sb.from('barberos').select('*').order('orden')),
      q(sb.from('servicios').select('*').order('orden')),
      q(sb.from('config').select('*')),
      q(sb.from('horarios').select('*').order('dia').order('desde')),
      q(sb.from('fechas_especiales').select('*').gte('fecha', K.addDays(hoy(), -90)).order('fecha')),
      q(sb.from('dias_libres').select('*').gte('fecha', K.addDays(hoy(), -60)).order('fecha')).catch(function(){ return []; })
    ]);
    D.libres = r[5]; K.setLibres(D.libres);
    D.barberos = r[0]; D.servicios = r[1]; D.config = {}; r[2].forEach(function(c){ D.config[c.clave] = c.valor; });
    D.horarios = r[3]; D.especiales = {}; r[4].forEach(function(f){ D.especiales[f.fecha] = f; });
    // el motor de horarios de la web (K.slots / K.blocks) usa estos mismos datos
    K.config = D.config; K.STEP = (D.config.turnos && +D.config.turnos.paso) || 20;
    K.HOURS = {}; D.horarios.forEach(function(h){ (K.HOURS[h.dia] = K.HOURS[h.dia] || []).push([h.desde, h.hasta]); });
    K.especiales = D.especiales;
    K.barberos = D.barberos.filter(function(b){ return b.activo; });
    if (D.config.negocio) Object.keys(D.config.negocio).forEach(function(k){ if (D.config.negocio[k]) K.CFG[k] = D.config.negocio[k]; });
  }

  // ---------- mensajes de WhatsApp ----------
  function msgConfirm(t){ return llenar(plantilla('confirmacion'), varsTurno(t)); }
  function msgVence(c){ return llenar(plantilla('vence'), varsCliente(c)); }
  function msgRecordatorio(t){ return llenar(plantilla('recordatorio'), varsTurno(t)); }
  function msgTarjeta(c, r){
    var m = meta(), e = club(r), ph = proxHito(e.s);
    return 'Hola ' + String(c.nombre || '').split(' ')[0] + '! Esta es tu tarjeta del Club Kairo de ' + K.CFG.nombre + ' 💈\n' +
      (e.d ? '🎁 ¡Tenés ' + (e.d > 1 ? e.d + ' premios' : 'tu premio') + ' para usar: ' + premio().toLowerCase() + '!' : 'Llevás ' + e.s + ' de ' + m + ' sellos: te ' + (m - e.s === 1 ? 'falta 1' : 'faltan ' + (m - e.s)) + ' para ' + premio().toLowerCase() + '.') +
      (!e.d && ph ? '\nA los ' + ph.sellos + ' sellos te llevás ' + ph.premio.toLowerCase() + '.' : '') +
      (e.v && e.s ? '\nTus sellos vencen el ' + K.short(e.v) + ': vení antes y no los perdés.' : '') +
      '\nConsultala cuando quieras acá: ' + linkTarjeta(c);
  }
  async function resumenCliente(id){
    var r = ROL.admin ? await q(sb.from('clientes_resumen').select('*').eq('id', id).maybeSingle()) : await q(sb.rpc('resumen_cliente', { p_id: id }));
    return r || { validos: 0, gratis_usados: 0, visitas: 0 };
  }

  // Buscador de cliente por DNI o nombre (para referidos). Devuelve una función que da el elegido.
  function buscador(cont, excluirId){
    var elegido = null, inp = cont.querySelector('input'), res = cont.querySelector('.bus-res'), h;
    inp.addEventListener('input', function(){
      clearTimeout(h); elegido = null; var v = inp.value.trim(); res.innerHTML = '';
      if (v.length < 3) return;
      h = setTimeout(async function(){
        try {
          var d = K.digits(v), qy = sb.from('clientes').select('id,nombre,dni,telefono').limit(6);
          qy = /^\d+$/.test(v.replace(/[\s.]/g, '')) ? qy.like('dni', d + '%') : qy.ilike('nombre', '%' + v.replace(/[%_,()]/g, ' ') + '%');
          var l = (await q(qy)).filter(function(c){ return c.id !== excluirId; });
          res.innerHTML = l.length ? l.map(function(c){ return '<button type="button" class="btn btn-ghost btn-xs" data-cid="' + c.id + '" data-nom="' + esc(c.nombre) + '">' + esc(c.nombre) + ' · ' + esc(c.dni) + '</button>'; }).join('') : '<span class="muted" style="font-size:13px">No hay clientes con ese dato.</span>';
        } catch(e){ fallo(e); }
      }, 300);
    });
    res.addEventListener('click', function(e){
      var b = e.target.closest('[data-cid]'); if (!b) return;
      elegido = { id: b.dataset.cid, nombre: b.dataset.nom }; inp.value = b.dataset.nom;
      res.innerHTML = '<span class="chip ok">' + ic('check') + 'Se le suma un sello a ' + esc(b.dataset.nom) + '</span>';
    });
    return function(){ return elegido; };
  }
  function buscadorHtml(label, hint){ return '<div class="field bus"><label>' + label + '</label><input type="search" autocomplete="off" placeholder="DNI o nombre de quien lo trajo"><div class="bus-res" style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px"></div>' + (hint ? '<span class="hint">' + hint + '</span>' : '') + '</div>'; }
  function sumarReferido(c, despues){
    var traido;
    modal({ title: 'Sello por referido', ok: 'Sumar sello', body: '<p class="muted" style="margin-bottom:14px">' + esc(c.nombre) + ' trajo a alguien a cortarse: le sumás un sello en su tarjeta del Club Kairo.</p>' +
      buscadorHtml('¿A quién trajo? <small>(opcional)</small>', 'Si la persona ya está cargada, buscala. Si no, escribí su nombre en la nota.') + fld('Nota', 'nota', '', { attrs: ' placeholder="Ej: trajo a su primo Juan"' }),
      onOpen: function(m){ traido = buscador(m.$('.bus'), c.id); },
      onOk: async function(w){
        var t = traido(), nota = w.querySelector('[name=nota]').value.trim();
        await q(sb.from('sellos').insert({ cliente_id: c.id, motivo: 'referido', referido_id: t ? t.id : null, nota: nota || (t ? 'Trajo a ' + t.nombre : null) }));
        toast('Sello sumado a ' + String(c.nombre).split(' ')[0]);
        if (despues) despues();
      } });
  }

  // ---------- router ----------
  var V = {}, vista = '';
  function ir(){
    var v = (location.hash.replace('#', '').split('?')[0]) || 'agenda';
    if (!V[v] || (vistaBarbero() && BARB_V.indexOf(v) < 0)) v = 'agenda';
    vista = v;
    pintarTabs();
    document.querySelectorAll('#tabs a').forEach(function(a){ a.classList.toggle('on', a.dataset.v === v); });
    var on = document.querySelector('#tabs a.on'); if (on && on.scrollIntoView && window.innerWidth < 980) on.scrollIntoView({ inline: 'center', block: 'nearest' });
    main.onclick = null; main.onchange = null; main.oninput = null;
    main.innerHTML = '<div class="empty-s"><div class="spin"></div></div>';
    Promise.resolve(V[v]()).catch(fallo);
  }
  window.addEventListener('hashchange', ir);
  var BARB_V = ['agenda', 'novedades', 'mensajes', 'clientes', 'dias'];
  function pintarTabs(){
    var b = vistaBarbero();
    document.querySelectorAll('#tabs a').forEach(function(a){ a.hidden = !!b && BARB_V.indexOf(a.dataset.v) < 0; });
    var cb = $('como-bar'); cb.hidden = !ROL.como; if (ROL.como) cb.querySelector('b').textContent = nombreCorto(barbero(ROL.como));
    document.body.classList.toggle('modo-barbero', !!b);
  }
  function entrarComo(id){ ROL.como = id; AG.barbero = id; AG.fecha = hoy(); AG.modo = 'dia'; if (location.hash === '#agenda') ir(); else location.hash = '#agenda'; }
  $('como-salir').onclick = function(){ var id = ROL.como; ROL.como = null; AG.barbero = 'todos'; BB.abierto = null; if (location.hash === '#barberos') ir(); else location.hash = '#barberos'; void id; };
  function refrescar(){ return Promise.resolve(V[vista]()).catch(fallo); }

  // =====================================================================
  //  AGENDA
  // =====================================================================
  var AG = { fecha: null, barbero: 'todos', ocultos: true, modo: 'dia' };
  function delBarbero(t){ return AG.barbero === 'todos' || t.barbero_id === AG.barbero; }
  function porAtender(t){ return ['reservado', 'confirmado', 'pendiente_pago'].indexOf(t.estado) > -1; }
  function barAgenda(){
    return '<div class="bar"><div class="seg"><button class="' + (AG.modo === 'dia' ? 'on' : '') + '" data-a="modo" data-m="dia">Por día</button><button class="' + (AG.modo === 'prox' ? 'on' : '') + '" data-a="modo" data-m="prox">Próximos</button></div>' +
      (vistaBarbero() ? '' : '<div class="bchips"><button class="' + (AG.barbero === 'todos' ? 'on' : '') + '" data-a="barb" data-id="todos">Todos</button>' +
      D.barberos.filter(function(b){ return b.activo; }).map(function(b){ return '<button class="' + (AG.barbero === b.id ? 'on' : '') + '" data-a="barb" data-id="' + b.id + '">' + esc(b.nombre.split(' ')[0]) + '</button>'; }).join('') + '</div>') + '</div>';
  }
  function tiraDias(w0, sem, d){
    var h = '<div class="wk" role="group" aria-label="Turnos de la semana">';
    for (var i = 0; i < 7; i++) {
      var ds = K.addDays(w0, i), dt = K.parse(ds), cerr = !K.blocks(ds).length || (AG.barbero !== 'todos' && K.libre(ds, AG.barbero));
      var n = sem.filter(function(t){ return t.fecha === ds && activo(t) && delBarbero(t); }).length;
      h += '<button class="' + (ds === d ? 'on' : '') + (cerr ? ' off' : '') + (n ? ' has' : '') + '" data-a="ir" data-f="' + ds + '" title="' + K.cap(K.nice(ds)) + '">' +
        '<small>' + (ds === hoy() ? 'Hoy' : K.cap(K.DAYS[dt.getDay()].slice(0, 3))) + '</small><b>' + dt.getDate() + '</b>' +
        '<span>' + (cerr ? (K.blocks(ds).length ? 'Libre' : 'Cerrado') : n + '<em> turno' + (n === 1 ? '' : 's') + '</em>') + '</span></button>';
    }
    return h + '</div>';
  }
  function clickAgenda(porId, d){
    main.onclick = function(e){
      var b = e.target.closest('[data-a]'); if (!b) return;
      var a = b.dataset.a, t = porId[b.dataset.id];
      if (a === 'dia') { AG.fecha = K.addDays(AG.fecha, +b.dataset.n); refrescar(); }
      else if (a === 'hoy') { AG.fecha = hoy(); refrescar(); }
      else if (a === 'ir') { AG.fecha = b.dataset.f; AG.modo = 'dia'; refrescar(); }
      else if (a === 'modo') { AG.modo = b.dataset.m; refrescar(); }
      else if (a === 'barb') { AG.barbero = b.dataset.id; refrescar(); }
      else if (a === 'ocultos') { AG.ocultos = !AG.ocultos; refrescar(); }
      else if (a === 'nuevo') turnoRapido({ fecha: d, hora: +b.dataset.h, barbero: AG.barbero !== 'todos' ? AG.barbero : null });
      else if (a === 'cobrar') cobrar(t);
      else if (a === 'sena') senaRecibida(t);
      else if (a === 'wa') menuWa(t);
      else if (a === 'mas') masTurno(t);
    };
  }
  V.agenda = async function(){
    if (!AG.fecha) AG.fecha = hoy();
    if (vistaBarbero()) AG.barbero = vistaBarbero();
    if (AG.modo === 'prox') return proximos();
    var d = AG.fecha, h0 = hoy();
    var w0 = (d >= h0 && d <= K.addDays(h0, 6)) ? h0 : K.addDays(d, -3);
    var res = await Promise.all([
      q(sb.from('turnos').select('*').eq('fecha', d).order('hora')),
      q(sb.from('turnos').select('fecha,barbero_id,estado,pago_estado,creado').gte('fecha', w0).lte('fecha', K.addDays(w0, 6)))
    ]);
    var turnos = res[0], sem = res[1];
    var bl = K.blocks(d), fe = D.especiales[d];
    var noTrab = ((K.libres && K.libres[d]) || []).filter(function(id){ return AG.barbero === 'todos' || id === AG.barbero; }).map(function(id){ return nombreCorto(barbero(id)); }).filter(Boolean);
    var lista = turnos.filter(delBarbero);
    var vivos = lista.filter(activo), muertos = lista.length - vivos.length;
    var at = vivos.filter(function(t){ return t.estado === 'atendido'; });
    var pend = vivos.filter(porAtender);
    var cobrado = at.reduce(function(s, t){ return s + facturado(t); }, 0);
    var s0 = D.servicios.filter(function(s){ return s.activo; })[0];
    var libres = s0 ? K.slots(d, s0.duracion, AG.barbero === 'todos' ? null : AG.barbero, turnos.filter(activo)).length : 0;
    var label = K.dayLabel(d);
    var html = '<div class="vh"><div><h1>' + (label === 'hoy' || label === 'mañana' ? 'Agenda de ' + label : K.cap(K.DAYS[K.parse(d).getDay()]) + ' ' + K.parse(d).getDate()) + '</h1>' +
      '<p class="sub">' + K.cap(K.nice(d)) + ' · ' + (bl.length ? 'Abierto ' + bl.map(function(b){ return K.hm(b[0]) + ' a ' + K.hm(b[1]); }).join(' y ') : 'Cerrado') + (fe && fe.nota ? ' · ' + esc(fe.nota) : '') + (fe && fe.requiere_pago ? ' · con seña' : '') + (noTrab.length ? ' · <b>' + (vistaBarbero() ? 'Tu día libre' : 'No trabaja: ' + esc(noTrab.join(', '))) + '</b>' : '') + '</p></div>' +
      '<div class="acts"><button class="ib prev" data-a="dia" data-n="-1" aria-label="Día anterior">' + ic('chev') + '</button>' +
      '<input class="dinput" type="date" id="ag-fecha" value="' + d + '" aria-label="Elegir día">' +
      '<button class="ib" data-a="dia" data-n="1" aria-label="Día siguiente">' + ic('chev') + '</button>' +
      (d !== h0 ? '<button class="btn btn-ghost btn-sm" data-a="hoy">Hoy</button>' : '') + '</div></div>' +
      barAgenda() + tiraDias(w0, sem, d) +
      '<div class="kpis"><div class="kpi"><small>Turnos</small><b>' + vivos.length + '</b><span>' + pend.length + ' por atender</span></div>' +
      '<div class="kpi good"><small>Atendidos</small><b>' + at.length + '</b><span>' + money(cobrado) + ' cobrado</span></div>' +
      '<div class="kpi"><small>Horarios libres</small><b>' + (bl.length ? libres : '—') + '</b><span>' + (s0 ? 'para ' + esc(s0.nombre.toLowerCase()) : '') + '</span></div>' +
      '<div class="kpi"><small>Por cobrar</small><b>' + money(pend.reduce(function(s, t){ return s + (+t.precio) - senaPagada(t); }, 0)) + '</b><span>si vienen todos</span></div></div>';

    var items = vivos.map(function(t){ return { t: t.hora, tn: t }; });
    if (AG.barbero !== 'todos' && bl.length) {
      bl.forEach(function(b){
        var x = b[0];
        vivos.filter(function(t){ return t.hora < b[1] && t.hora + t.duracion > b[0]; }).sort(function(a, c){ return a.hora - c.hora; }).forEach(function(t){
          if (t.hora - x >= 20) items.push({ t: x, gap: [x, t.hora] });
          x = Math.max(x, t.hora + t.duracion);
        });
        if (b[1] - x >= 20) items.push({ t: x, gap: [x, b[1]] });
      });
    }
    items.sort(function(a, b){ return a.t - b.t || (a.gap ? 1 : -1); });
    var n = K.now();
    html += '<div class="ag">' + (items.length ? items.map(function(it){
      if (it.gap) return (d === n.ds && it.gap[1] <= n.min) ? '' : '<div class="free"><span>Libre de ' + K.hm(it.gap[0]) + ' a ' + K.hm(it.gap[1]) + ' · ' + (it.gap[1] - it.gap[0]) + ' min</span><button data-a="nuevo" data-h="' + it.gap[0] + '">+ Turno</button></div>';
      return tarjetaTurno(it.tn);
    }).join('') : '<div class="empty-s">' + (bl.length ? 'Todavía no hay turnos para este día.' : 'Este día la barbería está cerrada.') + '<br><button class="linkbtn" data-a="modo" data-m="prox">Ver todos los próximos turnos</button></div>') + '</div>';
    if (muertos) {
      html += '<p style="margin-top:14px"><button class="linkbtn" data-a="ocultos">' + (AG.ocultos ? 'Ver' : 'Ocultar') + ' ' + muertos + ' cancelado' + (muertos > 1 ? 's' : '') + ' o vencido' + (muertos > 1 ? 's' : '') + '</button></p>';
      if (!AG.ocultos) html += '<div class="ag" style="margin-top:8px">' + lista.filter(function(t){ return !activo(t); }).map(tarjetaTurno).join('') + '</div>';
    }
    main.innerHTML = html;
    // hay días con seña y no está el alias: el cliente tiene que pedirlo por WhatsApp
    if (ROL.admin && !ROL.como && !alias() && ((D.config.sena_general || {}).activa || Object.keys(D.especiales).some(function(f){ return f >= h0 && D.especiales[f].requiere_pago && !D.especiales[f].cerrado; })))
      main.querySelector('.kpis').insertAdjacentHTML('beforebegin', '<div class="info recs"><span>Hay días que se reservan con seña y <b>falta cargar tu alias</b>. <a href="#ajustes" style="text-decoration:underline">Cargalo en Ajustes → Reservas online</a>.</span></div>');
    if (ROL.admin && !ROL.como && d === h0) {
      q(sb.from('recordatorios').select('*').eq('hecho', false).lte('fecha', h0).order('fecha')).then(function(rs){
        if (!rs.length || vista !== 'agenda' || !$('ag-fecha')) return;
        var box = document.createElement('div'); box.className = 'info recs';
        box.innerHTML = '<b>📝 Para hoy:</b> ' + rs.map(function(r){ return '<span>' + esc(r.texto) + (r.fecha < h0 ? ' <small>(atrasado)</small>' : '') + ' <button class="linkbtn" data-rh="' + r.id + '">Hecho</button></span>'; }).join('');
        main.querySelector('.kpis').insertAdjacentElement('beforebegin', box);
        box.onclick = async function(ev){ var x = ev.target.closest('[data-rh]'); if (!x) return; ev.stopPropagation(); try { await recHecho(rs.filter(function(r){ return String(r.id) === x.dataset.rh; })[0]); x.closest('span').remove(); if (!box.querySelector('span')) box.remove(); toast('Listo'); } catch(err){ fallo(err); } };
      }).catch(function(){});
    }
    var porId = {}; turnos.forEach(function(t){ porId[t.id] = t; });
    $('ag-fecha').onchange = function(){ if (this.value) { AG.fecha = this.value; refrescar(); } };
    clickAgenda(porId, d);
  };

  // Todos los turnos que vienen, agrupados por día
  async function proximos(){
    var h0 = hoy();
    var turnos = await q(sb.from('turnos').select('*').gte('fecha', h0).order('fecha').order('hora').limit(600));
    var lista = turnos.filter(function(t){ return activo(t) && porAtender(t) && delBarbero(t); });
    var semana = lista.filter(function(t){ return t.fecha <= K.addDays(h0, 6); }).length;
    var web = lista.filter(function(t){ return t.origen === 'web'; }).length;
    var html = '<div class="vh"><div><h1>Próximos turnos</h1><p class="sub">Todos los turnos reservados desde hoy, día por día.</p></div></div>' + barAgenda() +
      '<div class="kpis"><div class="kpi"><small>Reservados</small><b>' + lista.length + '</b><span>desde hoy</span></div>' +
      '<div class="kpi"><small>Esta semana</small><b>' + semana + '</b><span>hasta el ' + K.nice(K.addDays(h0, 6)).split(' ').slice(0, 2).join(' ') + '</span></div>' +
      '<div class="kpi"><small>Desde la web</small><b>' + web + '</b><span>reservaron solos</span></div>' +
      '<div class="kpi"><small>Por cobrar</small><b>' + money(lista.reduce(function(s, t){ return s + (+t.precio) - senaPagada(t); }, 0)) + '</b><span>si vienen todos</span></div></div>';
    if (!lista.length) html += '<div class="empty-s">No hay turnos reservados para los próximos días.</div>';
    else {
      var dias = {}, orden = [];
      lista.forEach(function(t){ if (!dias[t.fecha]) { dias[t.fecha] = []; orden.push(t.fecha); } dias[t.fecha].push(t); });
      html += '<div class="ag">' + orden.map(function(f){
        var l = K.dayLabel(f), n = dias[f].length;
        return '<button class="ag-day" data-a="ir" data-f="' + f + '"><b>' + (l === 'hoy' || l === 'mañana' ? K.cap(l) + ' · ' : '') + K.cap(K.nice(f)) + '</b><span>' + n + ' turno' + (n === 1 ? '' : 's') + ' · ver el día ' + ic('chev') + '</span></button>' +
          dias[f].map(tarjetaTurno).join('');
      }).join('') + '</div>';
    }
    main.innerHTML = html;
    var porId = {}; turnos.forEach(function(t){ porId[t.id] = t; });
    clickAgenda(porId, h0);
  }

  // =====================================================================
  //  NOVEDADES: quién reservó desde la web (con aviso en vivo mientras el panel está abierto)
  // =====================================================================
  var NV = { visto: '', ultimo: '', iniciado: false };
  var NV_CAMPOS = 'id,nombre,telefono,servicio_nombre,fecha,hora,duracion,barbero_id,estado,pago_estado,requiere_pago,sena,precio,creado,origen,cliente_id,nota';
  function claveVisto(){ return 'kairo:novedades:' + ($('who').textContent || ''); }
  function guardarVisto(v){ NV.visto = v; try { localStorage.setItem(claveVisto(), v); } catch(e){} }
  function haceTxt(iso){
    var m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
    if (m < 1) return 'recién'; if (m < 60) return 'hace ' + m + ' min';
    var h = Math.round(m / 60); if (h < 24) return 'hace ' + h + ' h';
    var d = Math.round(h / 24); return d === 1 ? 'ayer' : 'hace ' + d + ' días';
  }
  function diaCorto(ds){ var d = K.parse(ds); return K.DAYS[d.getDay()] + ' ' + d.getDate() + '/' + (d.getMonth() + 1); }
  function pintarBadge(n){
    var el = $('nov-n'); if (!el) return;
    el.hidden = !n; el.textContent = n > 9 ? '9+' : n;
    document.title = (n ? '(' + n + ') ' : '') + 'Panel · Kairo Studio Barbería';
  }
  function estadoNov(t){
    if (t.estado === 'cancelado') return ['Cancelado', 'bad'];
    if (vencido(t)) return ['No mandó la seña', 'bad'];
    if (senaAvisada(t)) return ['Verificar seña ' + money(t.sena), 'blue'];
    if (t.requiere_pago && t.pago_estado === 'aprobado') return ['Seña pagada ' + money(t.sena), 'ok'];
    if (t.estado === 'pendiente_pago') return ['Esperando la transferencia', 'blue'];
    return ESTADOS[t.estado] || [t.estado, ''];
  }
  function ding(){
    try {
      var C = window.AudioContext || window.webkitAudioContext; if (!C) return;
      var c = new C(), o = c.createOscillator(), g = c.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(880, c.currentTime); o.frequency.setValueAtTime(1320, c.currentTime + .12);
      g.gain.setValueAtTime(.0001, c.currentTime); g.gain.exponentialRampToValueAtTime(.25, c.currentTime + .02); g.gain.exponentialRampToValueAtTime(.0001, c.currentTime + .5);
      o.connect(g); g.connect(c.destination); o.start(); o.stop(c.currentTime + .55); setTimeout(function(){ c.close(); }, 800);
    } catch(e){}
  }
  function irAlTurno(t){ AG.fecha = t.fecha; AG.modo = 'dia'; if (vista === 'agenda') refrescar(); else location.hash = '#agenda'; }
  async function revisarNovedades(){
    try {
      var r = await q(sb.from('turnos').select(NV_CAMPOS).eq('origen', 'web').gt('creado', NV.visto).order('creado', { ascending: false }).limit(50));
      var frescos = r.filter(function(t){ return t.creado > NV.ultimo && t.estado !== 'cancelado'; });
      if (r.length && r[0].creado > NV.ultimo) NV.ultimo = r[0].creado;
      if (frescos.length) {
        var t = frescos[0], txt = (t.nombre || 'Un cliente') + ' · ' + (t.servicio_nombre || '') + ' · ' + diaCorto(t.fecha) + ' ' + K.hm(t.hora);
        toast((frescos.length > 1 ? frescos.length + ' turnos nuevos. Último: ' : 'Nuevo turno: ') + txt);
        ding();
        if (window.Notification && Notification.permission === 'granted') frescos.slice(0, 3).forEach(function(t){
          try {
            var b = barbero(t.barbero_id);
            var no = new Notification('Nuevo turno · ' + (t.nombre || 'Cliente'), { body: (t.servicio_nombre || '') + (b ? ' con ' + b.nombre.split(' ')[0] : '') + '\n' + K.cap(diaCorto(t.fecha)) + ' a las ' + K.hm(t.hora), icon: '/img/apple-touch-icon.png', tag: 'kairo-' + t.id });
            no.onclick = function(){ window.focus(); irAlTurno(t); no.close(); };
          } catch(e){}
        });
        if (!document.querySelector('.md-wrap') && (vista === 'novedades' || vista === 'agenda')) refrescar();
      }
      pintarBadge(vista === 'novedades' ? 0 : r.filter(function(t){ return t.estado !== 'cancelado' && !vencido(t); }).length);
    } catch(e){ console.warn('novedades', e); }
  }
  async function iniciarNovedades(){
    if (NV.iniciado) return; NV.iniciado = true;
    try { NV.visto = localStorage.getItem(claveVisto()) || ''; } catch(e){}
    if (!NV.visto) guardarVisto(new Date(Date.now() - 864e5).toISOString()); // la primera vez: lo de las últimas 24 h
    try { var u = await q(sb.from('turnos').select('creado').eq('origen', 'web').order('creado', { ascending: false }).limit(1)); NV.ultimo = u.length ? u[0].creado : '1970-01-01T00:00:00+00:00'; }
    catch(e){ NV.ultimo = new Date().toISOString(); }
    revisarNovedades();
    setInterval(revisarNovedades, 45000);
    document.addEventListener('visibilitychange', function(){ if (!document.hidden) revisarNovedades(); });
  }
  V.novedades = async function(){
    var r = await q(sb.from('turnos').select(NV_CAMPOS).eq('origen', 'web').order('creado', { ascending: false }).limit(80));
    if (ROL.como) r = r.filter(function(t){ return t.barbero_id === ROL.como; });
    var visto = NV.visto, perm = window.Notification ? Notification.permission : 'no';
    var html = '<div class="vh"><div><h1>Novedades</h1><p class="sub">Quién reservó desde la web, de lo más nuevo a lo más viejo.</p></div><div class="acts">' +
      (perm === 'default' ? '<button class="btn btn-primary btn-sm" data-a="notif">' + ic('bell') + 'Activar avisos en este dispositivo</button>' : perm === 'granted' ? '<span class="chip ok">' + ic('check') + 'Avisos activados en este dispositivo</span>' : '') + '</div></div>' +
      '<div class="info">' + ic('bell') + ' Con el panel abierto, cada reserva nueva aparece acá al instante con un sonido' + (perm === 'granted' ? ' y un aviso de la compu o el celu' : '') + '. Para enterarte con el panel cerrado, conectá <b>Telegram</b> en <a href="#ajustes">Ajustes</a>.</div>';
    if (perm === 'denied') html += '<p class="muted" style="font-size:13.5px;margin:-6px 0 16px">Los avisos del navegador están bloqueados para esta página: se habilitan desde el candado de la barra de direcciones.</p>';
    if (!r.length) html += '<div class="empty-s">Todavía nadie reservó desde la web. Cuando alguien lo haga, lo vas a ver acá.</div>';
    else {
      var grupo = '', h0 = hoy();
      html += '<div class="ag">' + r.map(function(t){
        var dia = K.iso(new Date(t.creado)), cab = '';
        if (dia !== grupo) { grupo = dia; cab = '<div class="ag-block">' + (dia === h0 ? 'Hoy' : dia === K.addDays(h0, -1) ? 'Ayer' : K.cap(K.nice(dia))) + '</div>'; }
        var b = barbero(t.barbero_id), e = estadoNov(t), nuevo = t.creado > visto;
        return cab + '<div class="nv' + (nuevo ? ' new' : '') + (t.estado === 'cancelado' || vencido(t) ? ' dim' : '') + '"><div class="nv-ic">' + ic('calendar') + '</div>' +
          '<div class="grow"><p><b>' + esc(t.nombre || 'Un cliente') + '</b> reservó <b>' + esc(t.servicio_nombre || 'un turno') + '</b>' + (b ? ' con ' + esc(b.nombre.split(' ')[0]) : '') + '</p>' +
          '<small>Para el ' + K.nice(t.fecha) + ' a las ' + K.hm(t.hora) + ' · ' + haceTxt(t.creado) + '</small>' + (t.nota ? '<small>“' + esc(t.nota) + '”</small>' : '') +
          '<div class="tags">' + (nuevo ? '<span class="chip solid">Nuevo</span>' : '') + '<span class="chip ' + e[1] + '">' + e[0] + '</span></div></div>' +
          '<div class="acts"><button class="btn btn-ghost btn-xs" data-a="ir" data-id="' + t.id + '">' + ic('calendar') + 'Ver en la agenda</button>' +
          (t.telefono && t.estado !== 'cancelado' ? '<button class="btn btn-wa btn-xs" data-a="wa" data-id="' + t.id + '">' + ic('wa') + 'WhatsApp</button>' : '') + '</div></div>';
      }).join('') + '</div>';
    }
    main.innerHTML = html;
    if (r.length && r[0].creado > NV.visto) guardarVisto(r[0].creado);
    if (r.length && r[0].creado > NV.ultimo) NV.ultimo = r[0].creado;
    pintarBadge(0);
    var porId = {}; r.forEach(function(t){ porId[t.id] = t; });
    main.onclick = function(ev){
      var b = ev.target.closest('[data-a]'); if (!b) return;
      var a = b.dataset.a, t = porId[b.dataset.id];
      if (a === 'notif') Notification.requestPermission().then(function(p){ if (p === 'granted') toast('Listo: te avisamos en este dispositivo'); refrescar(); });
      else if (a === 'ir') irAlTurno(t);
      else if (a === 'wa') menuWa(t);
    };
  };

  function tarjetaTurno(t){
    var e = vencido(t) ? ['Seña vencida', 'bad'] : (ESTADOS[t.estado] || [t.estado, '']);
    var b = barbero(t.barbero_id), tags = '<span class="chip ' + e[1] + '">' + e[0] + '</span>';
    if (b && AG.barbero === 'todos') tags += '<span class="chip">' + esc(b.nombre.split(' ')[0]) + '</span>';
    if (t.origen === 'web') tags += '<span class="chip">Web</span>';
    if (t.requiere_pago) tags += '<span class="chip ' + (t.pago_estado === 'aprobado' ? 'ok' : 'blue') + '">Seña ' + money(t.sena) + (t.pago_estado === 'aprobado' ? ' pagada' : senaAvisada(t) ? ' · avisó que transfirió' : ' sin pagar') + '</span>';
    if (t.gratis) tags += '<span class="chip solid">Premio Club Kairo</span>';
    if (t.estado === 'atendido' && !t.gratis) tags += '<span class="chip">' + money(t.cobrado || 0) + ' ' + esc(medioTxt(t.medio_pago)) + '</span>';
    var acts = '';
    if (ROL.admin && senaImpaga(t)) acts += '<button class="btn btn-primary btn-xs" data-a="sena" data-id="' + t.id + '">' + ic('check') + 'Seña recibida</button>';
    if (ROL.admin && (['reservado', 'confirmado'].indexOf(t.estado) > -1 || (t.estado === 'pendiente_pago' && t.pago_estado === 'aprobado'))) acts += '<button class="btn ' + (senaImpaga(t) ? 'btn-ghost' : 'btn-primary') + ' btn-xs" data-a="cobrar" data-id="' + t.id + '">' + ic('cash') + 'Cobrar</button>';
    if (t.telefono && t.estado !== 'cancelado') acts += '<button class="btn btn-wa btn-xs" data-a="wa" data-id="' + t.id + '">' + ic('wa') + 'WhatsApp</button>';
    acts += '<button class="btn btn-ghost btn-xs" data-a="mas" data-id="' + t.id + '">Más</button>';
    return '<div class="tn st-' + t.estado + '"><div class="h">' + K.hm(t.hora) + '<small>' + t.duracion + ' min</small></div>' +
      '<div class="who"><b>' + esc(t.nombre || 'Sin nombre') + '</b><small>' + esc(t.servicio_nombre || '') + ' · ' + money(t.precio) + '</small>' +
      (t.nota ? '<small>“' + esc(t.nota) + '”</small>' : '') + '<div class="tags">' + tags + '</div></div><div class="acts">' + acts + '</div></div>';
  }

  // Ramiro vio la transferencia en su cuenta: confirma el turno y la suma a la caja (una sola vez)
  function senaRecibida(t){
    modal({ title: 'Seña de ' + esc(primerNombre(t.nombre)), ok: 'Sí, la recibí', body:
      '<p style="margin-bottom:12px">¿Ya viste en tu cuenta la transferencia de <b>' + money(t.sena) + '</b>? El turno queda confirmado y la seña se suma a la caja.</p>' +
      '<div class="info">' + esc(t.nombre || '') + ' · ' + esc(t.servicio_nombre || '') + '<br>' + K.cap(K.nice(t.fecha)) + ' a las ' + K.hm(t.hora) + ' h</div>',
      onOk: async function(){
        if (vencido(t)) {
          var ch = (await q(sb.from('turnos').select('id,hora,duracion,barbero_id,estado,pago_estado,creado,nombre').eq('fecha', t.fecha).eq('barbero_id', t.barbero_id))).filter(activo)
            .filter(function(x){ return x.id !== t.id && x.hora < t.hora + t.duracion && x.hora + x.duracion > t.hora; });
          if (ch.length && !confirm('La reserva había vencido y ese horario ahora lo tiene ' + ch[0].nombre + '. ¿Confirmar igual? Van a quedar superpuestos.')) return false;
        }
        var r = await q(sb.from('turnos').update({ pago_estado: 'aprobado', estado: 'confirmado' }).eq('id', t.id).neq('pago_estado', 'aprobado').select());
        if (r && r.length) await q(sb.from('caja').insert({ fecha: hoy(), tipo: 'ingreso', concepto: 'Seña turno ' + (t.nombre || ''), monto: +t.sena || 0, medio: 'transferencia', turno_id: t.id, barbero_id: t.barbero_id }));
        toast('Seña registrada · turno confirmado'); refrescar();
        if (t.telefono) modal({ title: 'Turno confirmado ✔', ok: false, body: '<p style="margin-bottom:16px">¿Le avisás a ' + esc(primerNombre(t.nombre)) + ' que la seña llegó?</p><div style="display:grid;gap:10px"><a class="btn btn-wa" target="_blank" rel="noopener" href="' +
          waCliente(t.telefono, 'Recibimos tu seña de ' + money(t.sena) + ' ✅\n\n' + msgConfirm(t)) + '">' + ic('wa') + 'Confirmarle por WhatsApp</a><button type="button" class="btn btn-ghost" data-close>Ahora no</button></div>' });
      } });
  }

  function menuWa(t){
    var links = (senaImpaga(t) ? [['Pedirle la seña', 'Hola ' + primerNombre(t.nombre) + '! Te escribimos de ' + K.CFG.nombre + '. Para confirmar tu turno del ' + K.nice(t.fecha) + ' a las ' + K.hm(t.hora) + ' h falta la seña de ' + money(t.sena) +
      (alias() ? '. Alias: ' + alias() + ((D.config.transferencia || {}).titular ? ' (' + D.config.transferencia.titular + ')' : '') : '') + '. Cuando la hagas, mandanos el comprobante por acá.']] : []).concat([['Confirmar el turno', msgConfirm(t)], ['Recordatorio', msgRecordatorio(t)], ['Abrir chat', '']]);
    var m = modal({ title: 'WhatsApp a ' + esc(String(t.nombre || '').split(' ')[0]), ok: false, body:
      '<p class="muted" style="margin-bottom:14px">Se abre WhatsApp con el mensaje listo para mandar a ' + esc(t.telefono) + '.</p><div style="display:grid;gap:10px">' +
      links.map(function(l){ return '<a class="btn btn-ghost" target="_blank" rel="noopener" href="' + waCliente(t.telefono, l[1]) + '">' + ic('wa') + l[0] + '</a>'; }).join('') +
      (t.cliente_id ? '<button type="button" class="btn btn-ghost" id="wa-tj">' + ic('gift') + 'Mandar su tarjeta del Club Kairo</button>' : '') + '</div>' });
    var b = m.$('#wa-tj');
    if (b) b.onclick = async function(){
      try { var c = await q(sb.from('clientes').select('*').eq('id', t.cliente_id).single()), r = await resumenCliente(c.id);
        window.open(waCliente(c.telefono || t.telefono, msgTarjeta(c, r)), '_blank'); m.close(); } catch(e){ fallo(e); }
    };
  }

  async function cobrar(t){
    var r = t.cliente_id ? await resumenCliente(t.cliente_id) : null;
    var ec = club(r), disp = r ? ec.d : 0;
    var resta = function(medio){ return Math.max(0, precioPor(t, medio) - senaPagada(t)); }, refDe = null;
    var cli = t.cliente_id ? await q(sb.from('clientes').select('fecha_nacimiento').eq('id', t.cliente_id).maybeSingle()) : null;
    var esCumple = cli && cumpleMes(cli.fecha_nacimiento);
    modal({ title: 'Cobrar a ' + esc(String(t.nombre || '').split(' ')[0]), ok: 'Cobrar', body:
      '<div class="info"><b>' + esc(t.servicio_nombre) + '</b> · ' + money(t.precio) + (descEfectivo(t) ? ' · en efectivo ' + money(precioPor(t, 'efectivo')) : '') + (senaPagada(t) ? ' · seña pagada ' + money(senaPagada(t)) : '') + '</div>' +
      (esCumple ? '<div class="info green">🎂 <b>Cumple el ' + cumpleTxt(cli.fecha_nacimiento) + '.</b>' + (regalo() ? ' Regalo de cumpleaños: ' + esc(regalo()) + '.' : '') + chk('Es su regalo de cumpleaños (no se cobra)', 'cumple', false) + '</div>' : '') +
      (disp ? '<div class="info green">🎁 <b>Tiene ' + premiosTxt(disp) + '</b> del Club Kairo.' + chk('Usar el premio ahora (' + esc(premio().toLowerCase()) + ')', 'gratis', false) + '<span class="hint">Si el premio no cubre todo el servicio, ajustá el monto.</span></div>' : '') +
      (r ? '<p class="muted" style="font-size:14px;margin-bottom:12px">Club Kairo: ' + ec.s + ' de ' + meta() + ' sellos' + (ec.v && ec.s ? ' (vencen el ' + K.short(ec.v) + ')' : '') + ' · ' + r.visitas + ' visita' + (r.visitas == 1 ? '' : 's') + ' antes de hoy</p>' : '') +
      (r && !r.visitas ? buscadorHtml('¿Quién lo recomendó? <small>(opcional)</small>', 'Es su primera visita: si lo trajo otro cliente, le sumás un sello.') : '') +
      '<div class="fgrid">' + fld('Monto a cobrar', 'monto', resta('efectivo'), { type: 'number', attrs: ' min="0" step="100" inputmode="numeric"' }) +
      fld('Medio de pago', 'medio', '', { select: opts(MEDIOS, 'efectivo') }) + '</div>',
      onOpen: function(m){ var g = m.$('[name=gratis]'), cu = m.$('[name=cumple]');
        var upd = function(){ m.$('[name=monto]').value = (g && g.checked) || (cu && cu.checked) ? 0 : resta(m.$('[name=medio]').value); };
        m.$('[name=medio]').addEventListener('change', upd);
        if (g) g.onchange = function(){ if (g.checked && cu) cu.checked = false; upd(); };
        if (cu) cu.onchange = function(){ if (cu.checked && g) g.checked = false; upd(); }; if (m.$('.bus')) refDe = buscador(m.$('.bus'), t.cliente_id); },
      onOk: async function(w){
        var ref = refDe ? refDe() : null;
        var gratis = !!(w.querySelector('[name=gratis]') || {}).checked, cumple = !!(w.querySelector('[name=cumple]') || {}).checked;
        var monto = gratis || cumple ? 0 : num(w.querySelector('[name=monto]').value), medio = w.querySelector('[name=medio]').value;
        var up = { estado: 'atendido', cobrado: monto, medio_pago: medio, gratis: gratis };
        if (cumple) up.nota = (t.nota ? t.nota + ' · ' : '') + 'Regalo de cumpleaños';
        await q(sb.from('turnos').update(up).eq('id', t.id));
        if (monto > 0) await q(sb.from('caja').insert({ fecha: hoy(), tipo: 'ingreso', concepto: (t.servicio_nombre || 'Servicio') + ' · ' + (t.nombre || ''), monto: monto, medio: medio, turno_id: t.id, barbero_id: t.barbero_id }));
        if (ref) await q(sb.from('sellos').insert({ cliente_id: ref.id, motivo: 'referido', referido_id: t.cliente_id, nota: 'Trajo a ' + (t.nombre || '') }));
        toast((cumple ? 'Regalo de cumpleaños registrado' : gratis ? 'Premio del Club registrado' : 'Cobrado ' + money(monto)) + (ref ? ' · sello para ' + ref.nombre.split(' ')[0] : ''));
        refrescar();
        if (t.cliente_id && t.telefono) postCobro(t);
      } });
  }
  async function postCobro(t){
    try {
      var c = await q(sb.from('clientes').select('*').eq('id', t.cliente_id).single()), r = await resumenCliente(c.id);
      var m = meta(), e = club(r), sv = servicio(t.servicio_id), suma = !t.gratis && (!sv || sv.cuenta_fidelidad !== false), h = suma && hitoEn(e.s);
      modal({ title: h || (e.d && e.s === 0 && suma) ? '¡Ganó un premio! 🎉' : 'Listo ✔', ok: false, body:
        (h ? '<div class="info green">🎁 Llegó a <b>' + e.s + ' sellos</b>: se lleva <b>' + esc(h.premio) + '</b>.</div>' : '') +
        (e.d && e.s === 0 && suma ? '<div class="info green">🎁 ¡Completó la tarjeta! Ganó <b>' + esc(premio()) + '</b> para la próxima.</div>' : '') +
        '<p style="margin-bottom:16px">' + esc(c.nombre) + ' lleva <b>' + e.s + ' de ' + m + '</b> sellos' + (e.d ? ' y tiene <b>' + premiosTxt(e.d) + '</b>' : '') + '. ¿Le mandás su tarjeta?</p>' +
        '<div style="display:grid;gap:10px"><a class="btn btn-wa" target="_blank" rel="noopener" href="' + waCliente(c.telefono || t.telefono, msgTarjeta(c, r)) + '">' + ic('wa') + 'Mandar tarjeta por WhatsApp</a><button type="button" class="btn btn-ghost" data-close>Ahora no</button></div>' });
    } catch(e){ fallo(e); }
  }

  function masTurno(t){
    var b = barbero(t.barbero_id);
    var acciones = [];
    if (['reservado', 'pendiente_pago'].indexOf(t.estado) > -1 && !vencido(t)) acciones.push(['confirmado', senaImpaga(t) ? 'Confirmar sin seña' : 'Marcar como confirmado', 'btn-ghost']);
    if (['reservado', 'confirmado', 'pendiente_pago'].indexOf(t.estado) > -1) { acciones.push(['ausente', 'No vino', 'btn-ghost']); acciones.push(['cancelado', 'Cancelar turno', 'btn-red']); }
    if (t.estado === 'atendido' && ROL.admin) acciones.push(['deshacer', 'Deshacer cobro', 'btn-ghost']);
    if (['ausente', 'cancelado'].indexOf(t.estado) > -1 || vencido(t)) acciones.push(['confirmado', 'Volver a activar', 'btn-ghost']);
    var m = modal({ title: esc(t.nombre || 'Turno'), ok: 'Guardar cambios', wide: false, body:
      '<div class="info">' + esc(t.servicio_nombre) + ' · ' + money(t.precio) + '<br>' + (t.telefono ? 'WhatsApp ' + esc(t.telefono) + ' · ' : '') + 'Reservó ' + (t.origen === 'web' ? 'por la web' : 'en el panel') +
        (t.requiere_pago ? '<br>Seña ' + money(t.sena) + ': ' + (t.pago_estado === 'aprobado' ? (t.mp_payment_id ? 'pagada por Mercado Pago (pago ' + esc(t.mp_payment_id) + ')' : 'pagada por transferencia') : senaAvisada(t) ? 'avisó que transfirió, falta verificarla' : 'sin pagar') : '') + '</div>' +
      '<div class="fgrid">' + fld('Día', 'fecha', t.fecha, { type: 'date' }) + fld('Hora', 'hora', tstr(t.hora), { type: 'time', attrs: ' step="300"' }) +
      fld('Barbero', 'barbero', '', { select: opts(D.barberos.filter(function(x){ return ROL.admin || x.id === t.barbero_id; }).map(function(x){ return [x.id, x.nombre]; }), t.barbero_id), hidden: !ROL.admin }) +
      fld('Servicio', 'servicio', '', { select: opts(D.servicios.map(function(x){ return [x.id, x.nombre + ' · ' + x.duracion + ' min']; }), t.servicio_id) }) +
      fld('Nota', 'nota', t.nota, { area: true, full: true }) + '</div>' +
      (acciones.length ? '<div style="display:flex;flex-wrap:wrap;gap:8px;margin:6px 0 10px">' + acciones.map(function(a){ return '<button type="button" class="btn btn-sm ' + a[2] + '" data-est="' + a[0] + '">' + a[1] + '</button>'; }).join('') + '</div>' : '') +
      (t.cliente_id ? '<p><button type="button" class="linkbtn" id="ver-cli">Ver ficha del cliente</button></p>' : ''),
      onOpen: function(m){
        m.el.querySelectorAll('[data-est]').forEach(function(x){
          x.onclick = async function(){
            var est = x.dataset.est;
            try {
              if (est === 'cancelado' && !confirm('¿Cancelar el turno de ' + t.nombre + '? El horario queda libre.')) return;
              if (est === 'deshacer') {
                await q(sb.from('caja').delete().eq('turno_id', t.id).eq('tipo', 'ingreso').not('concepto', 'like', 'Seña%'));
                await q(sb.from('turnos').update({ estado: 'confirmado', cobrado: null, medio_pago: null, gratis: false }).eq('id', t.id));
              } else {
                var up = { estado: est };
                if (est === 'confirmado' && vencido(t)) up.creado = new Date().toISOString();
                await q(sb.from('turnos').update(up).eq('id', t.id));
              }
              m.close(); toast('Listo'); refrescar();
            } catch(e){ fallo(e); }
          };
        });
        var vc = m.$('#ver-cli'); if (vc) vc.onclick = function(){ m.close(); fichaCliente(t.cliente_id); };
      },
      onOk: async function(w){
        var s = servicio(w.querySelector('[name=servicio]').value), h = tmin(w.querySelector('[name=hora]').value);
        if (isNaN(h)) throw new Error('Revisá la hora');
        var up = { fecha: w.querySelector('[name=fecha]').value, hora: h, barbero_id: w.querySelector('[name=barbero]').value, nota: w.querySelector('[name=nota]').value.trim() || null };
        if (s && s.id !== t.servicio_id) { up.servicio_id = s.id; up.servicio_nombre = s.nombre; up.duracion = s.duracion; if (t.estado !== 'atendido') up.precio = s.precio; }
        await q(sb.from('turnos').update(up).eq('id', t.id));
        toast('Turno actualizado'); refrescar();
      } });
  }

  // ---------- turno rápido ----------
  async function turnoRapido(pre){
    pre = pre || {};
    var activos = D.barberos.filter(function(b){ return ROL.admin ? b.activo : b.id === ROL.barbero; }), svcs = D.servicios.filter(function(s){ return s.activo; });
    if (vistaBarbero() && !pre.barbero) pre.barbero = vistaBarbero();
    if (!activos.length || !svcs.length) return toast('Primero cargá barberos y servicios en Ajustes', true);
    var cache = {}, cliente = null;
    var m = modal({ title: 'Turno rápido', ok: 'Agendar', body:
      '<div class="fgrid">' + fld('Día', 'fecha', pre.fecha || AG.fecha || hoy(), { type: 'date' }) +
      fld('Barbero', 'barbero', '', { select: opts(activos.map(function(b){ return [b.id, b.nombre]; }), pre.barbero || activos[0].id) }) +
      fld('Servicio', 'servicio', '', { select: opts(svcs.map(function(s){ return [s.id, s.nombre + ' · ' + precioSvcTxt(s)]; }), svcs[0].id) }) +
      fld('Hora', 'hora', '', { select: '' }) +
      fld('Otra hora', 'hora2', '', { type: 'time', hidden: true, attrs: ' step="300"' }) +
      fld('DNI', 'dni', '', { attrs: ' inputmode="numeric" autocomplete="off"', hint: 'Si ya vino, se completan sus datos solos.' }) +
      fld('Nombre y apellido', 'nombre', '') + fld('WhatsApp', 'tel', '', { type: 'tel', attrs: ' inputmode="tel"' }) +
      fld('Nota', 'nota', '', { full: true }) + '</div><div id="tr-cli"></div>' +
      (ROL.admin ? chk('Ya lo atendí: cobrar ahora', 'cobrar', false) : '') +
      '<div class="fgrid" id="tr-cobro" hidden>' + fld('Monto', 'monto', '', { type: 'number', attrs: ' min="0" step="100"' }) + fld('Medio de pago', 'medio', '', { select: opts(MEDIOS, 'efectivo') }) + '</div>',
      onOpen: function(md){
        var F = function(n){ return md.$('[name=' + n + ']'); };
        async function horas(){
          var f = F('fecha').value, s = servicio(F('servicio').value); if (!f || !s) return;
          if (!cache[f]) cache[f] = await q(sb.from('turnos').select('hora,duracion,barbero_id,estado,pago_estado,creado').eq('fecha', f));
          var sl = K.slots(f, s.duracion, F('barbero').value, cache[f].filter(activo));
          var sel = pre.hora != null ? pre.hora : (sl[0] ? sl[0].t : '');
          var o = sl.map(function(x){ return [x.t, K.hm(x.t)]; });
          if (pre.hora != null && !sl.some(function(x){ return x.t === pre.hora; })) o.unshift([pre.hora, K.hm(pre.hora)]);
          F('hora').innerHTML = (o.length ? opts(o, sel) : '<option value="">Sin horarios libres</option>') + '<option value="otra">Otra hora…</option>';
          if (!o.length) F('hora').value = 'otra';
          F('hora').onchange();
          montoTR();
        }
        function montoTR(){ var s = servicio(F('servicio').value); if (s) F('monto').value = F('medio').value === 'efectivo' && K.efectivo(s) != null ? K.efectivo(s) : s.precio; }
        F('medio').addEventListener('change', montoTR);
        F('hora').onchange = function(){ F('hora2').closest('.field').hidden = F('hora').value !== 'otra'; };
        ['fecha', 'barbero', 'servicio'].forEach(function(n){ F(n).addEventListener('change', function(){ pre.hora = null; horas().catch(fallo); }); });
        if (F('cobrar')) F('cobrar').onchange = function(){ md.$('#tr-cobro').hidden = !F('cobrar').checked; };
        F('dni').addEventListener('change', async function(){
          var dni = K.digits(F('dni').value); cliente = null; md.$('#tr-cli').innerHTML = '';
          if (dni.length < 7) return;
          try {
            var c = ROL.admin ? await q(sb.from('clientes').select('*').eq('dni', dni).maybeSingle()) : await q(sb.rpc('cliente_dni', { p_dni: dni }));
            if (c) { cliente = c; F('nombre').value = c.nombre; if (c.telefono) F('tel').value = c.telefono;
              var r = ROL.admin ? await resumenCliente(c.id) : c;
              md.$('#tr-cli').innerHTML = '<div class="info green">Cliente conocido: <b>' + r.visitas + ' visita' + (r.visitas == 1 ? '' : 's') + '</b> · ' + club(r).s + ' de ' + meta() + ' sellos' + (club(r).d ? ' · 🎁 tiene premio' : '') + '</div>'; }
          } catch(e){ fallo(e); }
        });
        horas().catch(fallo);
      },
      onOk: async function(w){
        var F = function(n){ return w.querySelector('[name=' + n + ']'); };
        var s = servicio(F('servicio').value), fecha = F('fecha').value;
        var h = F('hora').value === 'otra' ? tmin(F('hora2').value) : +F('hora').value;
        if (!fecha) throw new Error('Elegí el día');
        if (isNaN(h) || F('hora').value === '') throw new Error('Elegí la hora');
        var nombre = F('nombre').value.trim().replace(/\s+/g, ' '), tel = K.digits(F('tel').value), dni = K.digits(F('dni').value);
        if (nombre.length < 2) throw new Error('Escribí el nombre del cliente');
        if (dni && (dni.length < 7 || dni.length > 9)) throw new Error('Revisá el DNI');
        var ya = (await q(sb.from('turnos').select('hora,duracion,barbero_id,estado,pago_estado,creado,nombre').eq('fecha', fecha).eq('barbero_id', F('barbero').value))).filter(activo)
          .filter(function(x){ return x.hora < h + s.duracion && x.hora + x.duracion > h; });
        if (ya.length && !confirm('Se superpone con el turno de ' + ya[0].nombre + ' a las ' + K.hm(ya[0].hora) + '. ¿Agendar igual?')) return false;
        var cid = null;
        if (dni && !ROL.admin) cid = ((await q(sb.rpc('cliente_dni', { p_dni: dni, p_nombre: nombre, p_tel: tel || null }))) || {}).id || null;
        else if (dni) {
          var c = cliente && cliente.dni === dni ? cliente : await q(sb.from('clientes').select('*').eq('dni', dni).maybeSingle());
          if (c) { cid = c.id; if (tel && tel !== c.telefono) await q(sb.from('clientes').update({ telefono: tel }).eq('id', c.id)); }
          else cid = (await q(sb.from('clientes').insert({ dni: dni, nombre: nombre, telefono: tel || null }).select().single())).id;
        }
        var cobrarYa = !!(F('cobrar') && F('cobrar').checked), monto = num(F('monto').value), medio = F('medio').value;
        var t = await q(sb.from('turnos').insert({ fecha: fecha, hora: h, duracion: s.duracion, barbero_id: F('barbero').value, servicio_id: s.id, servicio_nombre: s.nombre,
          cliente_id: cid, nombre: nombre, telefono: tel || null, precio: s.precio, estado: cobrarYa ? 'atendido' : 'confirmado', origen: 'panel',
          cobrado: cobrarYa ? monto : null, medio_pago: cobrarYa ? medio : null, nota: F('nota').value.trim() || null }).select().single());
        if (cobrarYa && monto > 0) await q(sb.from('caja').insert({ fecha: hoy(), tipo: 'ingreso', concepto: s.nombre + ' · ' + nombre, monto: monto, medio: medio, turno_id: t.id, barbero_id: t.barbero_id }));
        toast('Turno agendado: ' + K.hm(h) + ' h');
        if (vista === 'agenda') { AG.fecha = fecha; refrescar(); }
      } });
  }
  $('fab-add').onclick = function(){ turnoRapido({}); };

  // =====================================================================
  //  CAJA
  // =====================================================================
  var CJ = { per: 'hoy', desde: null, hasta: null };
  function rango(){
    var h = hoy(), d = K.parse(h);
    if (CJ.per === 'hoy') return [h, h];
    if (CJ.per === 'semana') { var lun = K.addDays(h, -((d.getDay() + 6) % 7)); return [lun, K.addDays(lun, 6)]; }
    if (CJ.per === 'mes') return [mesDe(h) + '-01', finMes(mesDe(h))];
    if (CJ.per === 'mesant') { var ma = sumarMes(mesDe(h), -1); return [ma + '-01', finMes(ma)]; }
    return [CJ.desde || h, CJ.hasta || h];
  }
  V.caja = async function(){
    var r = rango(), d0 = r[0], d1 = r[1];
    var res = await Promise.all([
      todo(function(){ return sb.from('caja').select('*').gte('fecha', d0).lte('fecha', d1).order('fecha', { ascending: false }).order('id', { ascending: false }); }),
      todo(function(){ return sb.from('gastos').select('*').gte('fecha', d0).lte('fecha', d1).eq('pagado', true); }),
      todo(function(){ return sb.from('turnos').select('barbero_id,cobrado,sena,pago_estado,gratis,precio,estado').gte('fecha', d0).lte('fecha', d1).eq('estado', 'atendido'); })
    ]);
    var mov = res[0], gastos = res[1], at = res[2];
    var ing = mov.filter(function(x){ return x.tipo === 'ingreso'; }), egr = mov.filter(function(x){ return x.tipo === 'egreso'; });
    var sIng = ing.reduce(function(s, x){ return s + (+x.monto); }, 0), sEgr = egr.reduce(function(s, x){ return s + (+x.monto); }, 0), sGas = gastos.reduce(function(s, x){ return s + (+x.monto); }, 0);
    var porMedio = {}; ing.forEach(function(x){ porMedio[x.medio] = (porMedio[x.medio] || 0) + (+x.monto); });
    var efect = (porMedio.efectivo || 0) - egr.filter(function(x){ return x.medio === 'efectivo'; }).reduce(function(s, x){ return s + (+x.monto); }, 0);
    var resul = sIng - sEgr - sGas;
    var html = '<div class="vh"><div><h1>Caja</h1><p class="sub">' + (d0 === d1 ? K.cap(K.nice(d0)) : K.short(d0) + ' al ' + K.short(d1)) + '</p></div>' +
      '<div class="acts"><button class="btn btn-ghost btn-sm" data-a="mov" data-t="egreso">' + ic('minus') + 'Egreso</button><button class="btn btn-primary btn-sm" data-a="mov" data-t="ingreso">' + ic('plus') + 'Ingreso</button></div></div>' +
      '<div class="bar"><div class="seg">' + [['hoy', 'Hoy'], ['semana', 'Semana'], ['mes', 'Este mes'], ['mesant', 'Mes pasado'], ['otro', 'Otro']].map(function(p){ return '<button data-a="per" data-p="' + p[0] + '" class="' + (CJ.per === p[0] ? 'on' : '') + '">' + p[1] + '</button>'; }).join('') + '</div>' +
      (CJ.per === 'otro' ? '<input class="dinput" type="date" id="cj-d" value="' + d0 + '"><input class="dinput" type="date" id="cj-h" value="' + d1 + '">' : '') + '</div>' +
      '<div class="kpis"><div class="kpi good"><small>Ingresos</small><b>' + money(sIng) + '</b><span>' + ing.length + ' movimientos</span></div>' +
      '<div class="kpi bad"><small>Egresos y gastos</small><b>' + money(sEgr + sGas) + '</b><span>' + money(sGas) + ' en gastos pagados</span></div>' +
      '<div class="kpi ' + (resul >= 0 ? 'good' : 'bad') + '"><small>Resultado</small><b>' + money(resul) + '</b><span>ingresos − egresos − gastos</span></div>' +
      '<div class="kpi"><small>Efectivo</small><b>' + money(efect) + '</b><span>entró en efectivo − salió en efectivo</span></div></div>';
    html += '<div class="grid2"><div class="card"><h2>Por medio de pago</h2><div class="rows">' +
      (Object.keys(porMedio).length ? Object.keys(porMedio).sort(function(a, b){ return porMedio[b] - porMedio[a]; }).map(function(k){ return '<div class="row"><span class="grow">' + esc(medioTxt(k)) + '</span><span class="amt">' + money(porMedio[k]) + '</span></div>'; }).join('') : '<div class="empty-s">Sin ingresos en el período.</div>') + '</div></div>';
    html += '<div class="card"><h2>Comisiones <small>sobre lo cobrado</small></h2><div class="rows">' + D.barberos.map(function(b){
      var mis = at.filter(function(t){ return t.barbero_id === b.id; }), fac = mis.reduce(function(s, t){ return s + facturado(t); }, 0), com = Math.round(fac * (+b.porcentaje) / 100);
      if (!mis.length && !b.activo) return '';
      return '<div class="row"><div class="grow"><b>' + esc(b.nombre) + '</b><small>' + mis.length + ' corte' + (mis.length === 1 ? '' : 's') + ' · ' + money(fac) + ' · ' + (+b.porcentaje) + '%</small></div><span class="amt">' + money(com) + '</span></div>';
    }).join('') + '</div></div></div>';
    var lista = mov.map(function(x){ return { f: x.fecha, k: 'c' + x.id, x: x, gasto: false }; }).concat(gastos.map(function(g){ return { f: g.fecha, k: 'g' + g.id, x: { id: g.id, tipo: 'egreso', concepto: g.concepto + (g.categoria ? ' (' + g.categoria + ')' : ''), monto: g.monto, medio: 'gasto ' + g.tipo, fecha: g.fecha }, gasto: true }; }));
    lista.sort(function(a, b){ return a.f < b.f ? 1 : a.f > b.f ? -1 : 0; });
    html += '<div class="card"><h2>Movimientos</h2><div class="rows">' + (lista.length ? lista.map(function(l){
      var x = l.x;
      return '<div class="row"><div class="grow"><b>' + esc(x.concepto) + '</b><small>' + K.short(x.fecha) + ' · ' + esc(l.gasto ? x.medio : medioTxt(x.medio)) + '</small></div><span class="amt ' + (x.tipo === 'ingreso' ? 'in' : 'out') + '">' + (x.tipo === 'ingreso' ? '+' : '−') + money(x.monto) + '</span>' +
        (l.gasto ? '' : '<button class="ib" data-a="del" data-id="' + x.id + '" aria-label="Borrar movimiento">' + ic('trash') + '</button>') + '</div>';
    }).join('') : '<div class="empty-s">No hay movimientos en el período.</div>') + '</div></div>';
    main.innerHTML = html;
    main.onclick = async function(e){
      var b = e.target.closest('[data-a]'); if (!b) return;
      if (b.dataset.a === 'per') { CJ.per = b.dataset.p; if (CJ.per === 'otro') { CJ.desde = d0; CJ.hasta = d1; } refrescar(); }
      else if (b.dataset.a === 'mov') movimiento(b.dataset.t);
      else if (b.dataset.a === 'del') { if (!confirm('¿Borrar este movimiento de la caja?')) return; try { await q(sb.from('caja').delete().eq('id', b.dataset.id)); toast('Borrado'); refrescar(); } catch(x){ fallo(x); } }
    };
    main.onchange = function(e){ if (e.target.id === 'cj-d') { CJ.desde = e.target.value; refrescar(); } if (e.target.id === 'cj-h') { CJ.hasta = e.target.value; refrescar(); } };
  };
  function movimiento(tipo){
    modal({ title: tipo === 'ingreso' ? 'Nuevo ingreso' : 'Nuevo egreso', body: '<div class="fgrid">' +
      fld('Concepto', 'concepto', '', { full: true, attrs: ' placeholder="' + (tipo === 'ingreso' ? 'Ej: venta de cera' : 'Ej: retiro, compra de toallas') + '"' }) +
      fld('Monto', 'monto', '', { type: 'number', attrs: ' min="0" step="100" inputmode="numeric"' }) + fld('Medio', 'medio', '', { select: opts(MEDIOS, 'efectivo') }) +
      fld('Fecha', 'fecha', hoy(), { type: 'date' }) + '</div>',
      onOk: async function(w){
        var c = w.querySelector('[name=concepto]').value.trim(), mo = num(w.querySelector('[name=monto]').value);
        if (!c) throw new Error('Escribí el concepto'); if (!(mo > 0)) throw new Error('Escribí el monto');
        await q(sb.from('caja').insert({ tipo: tipo, concepto: c, monto: mo, medio: w.querySelector('[name=medio]').value, fecha: w.querySelector('[name=fecha]').value || hoy() }));
        toast('Guardado'); refrescar();
      } });
  }

  // =====================================================================
  //  CLIENTES Y CLUB KAIRO
  // =====================================================================
  var CL = { filtro: 'todos', busca: '', sel: {} };
  V.clientes = async function(){
    var vb = vistaBarbero();
    var lista = vb ? (await q(sb.rpc('mis_clientes', { p_barbero: vb })) || []).sort(function(a, b){ return a.nombre.localeCompare(b.nombre); })
      : await todo(function(){ return sb.from('clientes_resumen').select('*').order('nombre'); });
    var m = meta(), mes = mesDe(hoy()), lim45 = K.addDays(hoy(), -45);
    var lim15 = K.addDays(hoy(), 15);
    lista.forEach(function(c){ var e = club(c); c.disp = e.d; c.cs = e.s; c.vence = e.v && e.s && e.v <= lim15 ? e.v : null; });
    var vuelven = lista.filter(function(c){ return c.visitas >= 2; }).length, conVisita = lista.filter(function(c){ return c.visitas >= 1; }).length;
    var nuevos = lista.filter(function(c){ return c.primera && mesDe(c.primera) === mes; }).length, conGratis = lista.filter(function(c){ return c.disp > 0; }).length;
    function cumples(){
      var l = lista.filter(function(c){ return c.fecha_nacimiento && diasAlCumple(c.fecha_nacimiento) <= 7; }).sort(function(a, b){ return diasAlCumple(a.fecha_nacimiento) - diasAlCumple(b.fecha_nacimiento); });
      if (!l.length) return '';
      return '<div class="card"><h2>🎂 Cumpleaños de esta semana' + (regalo() ? ' <small>regalo: ' + esc(regalo()) + '</small>' : '') + '</h2><div class="rows">' + l.map(function(c){
        var d = diasAlCumple(c.fecha_nacimiento);
        return '<div class="row"><div class="grow"><b>' + esc(c.nombre) + '</b><small>' + (d === 0 ? '¡Hoy!' : d === 1 ? 'Mañana' : 'En ' + d + ' días') + ' · ' + cumpleTxt(c.fecha_nacimiento) + '</small></div>' +
          (c.telefono ? '<a class="btn btn-wa btn-xs" target="_blank" rel="noopener" href="' + waCliente(c.telefono, msgCumple(c)) + '">' + ic('wa') + 'Saludar</a>' : '') + '</div>';
      }).join('') + '</div></div>';
    }
    var html = '<div class="vh"><div><h1>' + (vb ? (ROL.como ? 'Clientes de ' + esc(nombreCorto(barbero(vb))) : 'Mis clientes') : 'Clientes') + '</h1><p class="sub">' + (vb ? 'Los que reservaron o se atendieron con ' + (ROL.como ? esc(nombreCorto(barbero(vb))) : 'vos') + '. ' : '') + clubTxt() + '</p></div>' + (ROL.admin && !vb ? '<div class="acts"><button class="btn btn-primary btn-sm" data-a="nuevo">' + ic('plus') + 'Cliente</button></div>' : '') + '</div>' +
      '<div class="kpis"><div class="kpi"><small>Clientes</small><b>' + lista.length + '</b><span>' + conVisita + ' ya vinieron</span></div>' +
      '<div class="kpi good"><small>Vuelven</small><b>' + vuelven + '</b><span>' + (conVisita ? Math.round(vuelven / conVisita * 100) : 0) + '% vino 2 veces o más</span></div>' +
      '<div class="kpi"><small>Nuevos este mes</small><b>' + nuevos + '</b><span>primera visita en ' + K.MONTHS[+mes.slice(5) - 1] + '</span></div>' +
      '<div class="kpi"><small>Con premio</small><b>' + conGratis + '</b><span>' + (venceDias() ? lista.filter(function(c){ return c.vence; }).length + ' con sellos por vencer' : 'para usar') + '</span></div></div>' +
      '<div class="bar"><input class="search" id="cl-busca" type="search" placeholder="Buscar por nombre, DNI o teléfono" value="' + esc(CL.busca) + '"><div class="seg">' +
      [['todos', 'Todos'], ['vuelven', 'Vuelven'], ['gratis', 'Con premio'], ['vencen', 'Sellos por vencer'], ['cumple', 'Cumplen este mes'], ['perdidos', '+45 días sin venir']].map(function(f){ return '<button data-a="f" data-f="' + f[0] + '" class="' + (CL.filtro === f[0] ? 'on' : '') + '">' + f[1] + '</button>'; }).join('') + '</div></div>' +
      cumples() + '<div class="card"><div class="rows" id="cl-rows"></div></div><div id="cl-sel"></div>';
    main.innerHTML = html;
    function filtrados(){
      var b = CL.busca.toLowerCase(), bd = K.digits(CL.busca);
      return lista.filter(function(c){
        if (CL.filtro === 'vuelven' && c.visitas < 2) return false;
        if (CL.filtro === 'gratis' && !c.disp) return false;
        if (CL.filtro === 'vencen' && !c.vence) return false;
        if (CL.filtro === 'perdidos' && !(c.ultima && c.ultima < lim45)) return false;
        if (CL.filtro === 'cumple' && !cumpleMes(c.fecha_nacimiento)) return false;
        if (!b) return true;
        return c.nombre.toLowerCase().indexOf(b) > -1 || (bd && ((c.dni || '').indexOf(bd) > -1 || (c.telefono || '').indexOf(bd) > -1));
      });
    }
    function pintar(){
      var f = filtrados(), vis = f.slice(0, 300);
      $('cl-rows').innerHTML = (vis.length ? '<div class="row" style="padding-top:0"><label class="tog" style="font-size:13px;color:var(--muted)"><input type="checkbox" class="chk" id="cl-all"' + (vis.length && vis.every(function(c){ return CL.sel[c.id]; }) ? ' checked' : '') + '>Seleccionar ' + (f.length > 300 ? 'los primeros 300' : 'todos (' + f.length + ')') + '</label></div>' : '') +
        (vis.length ? vis.map(function(c){
          var s = c.cs, pr = ''; for (var i = 0; i < m; i++) pr += '<i class="' + (i < s ? 'on' : '') + '"></i>';
          return '<div class="row"><input type="checkbox" class="chk" data-sel="' + c.id + '"' + (CL.sel[c.id] ? ' checked' : '') + ' aria-label="Seleccionar ' + esc(c.nombre) + '">' +
            '<div class="grow"><b>' + esc(c.nombre) + '</b><small>DNI ' + esc(c.dni) + (c.telefono ? ' · ' + esc(c.telefono) : '') + '</small>' +
            '<small>' + (c.visitas ? c.visitas + ' visita' + (c.visitas == 1 ? '' : 's') + ' · última ' + K.short(c.ultima) : 'Todavía sin visitas') + (c.ausencias ? ' · faltó ' + c.ausencias : '') + (c.referidos ? ' · trajo ' + c.referidos + (c.referidos == 1 ? ' amigo' : ' amigos') : '') + (c.fecha_nacimiento ? ' · 🎂 ' + cumpleTxt(c.fecha_nacimiento) : '') + '</small>' +
            (c.disp ? '<span class="chip solid" style="margin-top:5px">🎁 ' + (c.disp > 1 ? c.disp + ' premios' : esc(premio())) + '</span>' : '<div class="prog" title="' + s + ' de ' + m + ' sellos">' + pr + '</div>') +
            (c.vence ? '<span class="chip bad" style="margin-top:5px">Sellos vencen el ' + K.short(c.vence) + '</span>' : '') + '</div>' +
            '<div class="acts">' + (c.telefono ? (c.vence ? '<a class="btn btn-wa btn-xs" target="_blank" rel="noopener" href="' + waCliente(c.telefono, msgVence(c)) + '">' + ic('wa') + 'Avisar</a>' : '<a class="btn btn-wa btn-xs" target="_blank" rel="noopener" href="' + waCliente(c.telefono, msgTarjeta(c, c)) + '">' + ic('wa') + 'Tarjeta</a>') : '') +
            '<button class="btn btn-ghost btn-xs" data-a="ficha" data-id="' + c.id + '">Ficha</button></div></div>';
        }).join('') : '<div class="empty-s">' + (lista.length ? 'Ningún cliente coincide.' : 'Todavía no hay clientes. Se cargan solos cuando reservan por la web.') + '</div>');
      var n = Object.keys(CL.sel).length;
      $('cl-sel').innerHTML = n ? '<div class="sel-bar"><span>' + n + ' seleccionado' + (n > 1 ? 's' : '') + '</span><span style="display:flex;gap:8px"><button class="btn btn-sm" style="background:transparent;color:#0A0A0A;border:1px solid #0A0A0A" data-a="nosel">Limpiar</button><button class="btn btn-sm" data-a="qrs">' + ic('download') + 'Imprimir QR</button></span></div>' : '';
    }
    pintar();
    var porId = {}; lista.forEach(function(c){ porId[c.id] = c; });
    $('cl-busca').oninput = function(){ CL.busca = this.value; pintar(); };
    main.onchange = function(e){
      if (e.target.dataset.sel) { if (e.target.checked) CL.sel[e.target.dataset.sel] = 1; else delete CL.sel[e.target.dataset.sel]; pintar(); }
      if (e.target.id === 'cl-all') { filtrados().slice(0, 300).forEach(function(c){ if (e.target.checked) CL.sel[c.id] = 1; else delete CL.sel[c.id]; }); pintar(); }
    };
    main.onclick = function(e){
      var b = e.target.closest('[data-a]'); if (!b) return;
      var a = b.dataset.a;
      if (a === 'f') { CL.filtro = b.dataset.f; refrescar(); }
      else if (a === 'nuevo') nuevoCliente();
      else if (a === 'ficha') fichaCliente(b.dataset.id);
      else if (a === 'nosel') { CL.sel = {}; pintar(); }
      else if (a === 'qrs') imprimirQR(Object.keys(CL.sel).map(function(id){ return porId[id]; }).filter(Boolean));
    };
  };

  function qrSvg(texto){ var qr = window.qrcode(0, 'M'); qr.addData(texto); qr.make(); return qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); }
  function imprimirQR(clientes){
    if (!clientes.length) return;
    $('print').innerHTML = clientes.map(function(c){
      return '<div class="qr-card"><img src="/img/logo-white.png" alt=""><b>' + esc(c.nombre) + '</b>' + qrSvg(linkTarjeta(c)) + '<small>Escaneá para ver tu tarjeta del Club Kairo</small><small>Cada ' + meta() + ' cortes: ' + esc(premio().toLowerCase()) + '</small></div>';
    }).join('');
    document.body.classList.add('printing');
    var fin = function(){ document.body.classList.remove('printing'); window.removeEventListener('afterprint', fin); };
    window.addEventListener('afterprint', fin);
    setTimeout(function(){ window.print(); setTimeout(fin, 1500); }, 150);
  }
  function nuevoCliente(){
    modal({ title: 'Nuevo cliente', body: '<div class="fgrid">' + fld('DNI', 'dni', '', { attrs: ' inputmode="numeric"' }) + fld('Nombre y apellido', 'nombre', '') + fld('WhatsApp', 'tel', '', { type: 'tel' }) + fld('Fecha de nacimiento', 'nac', '', { type: 'date' }) + fld('Nota', 'nota', '', { full: true }) + '</div>',
      onOk: async function(w){
        var dni = K.digits(w.querySelector('[name=dni]').value), nom = w.querySelector('[name=nombre]').value.trim().replace(/\s+/g, ' ');
        if (dni.length < 7 || dni.length > 9) throw new Error('Revisá el DNI'); if (nom.length < 3) throw new Error('Escribí nombre y apellido');
        var ex = await q(sb.from('clientes').select('id').eq('dni', dni).maybeSingle()); if (ex) throw new Error('Ya hay un cliente con ese DNI');
        await q(sb.from('clientes').insert({ dni: dni, nombre: nom, telefono: K.digits(w.querySelector('[name=tel]').value) || null, fecha_nacimiento: w.querySelector('[name=nac]').value || null, nota: w.querySelector('[name=nota]').value.trim() || null }));
        toast('Cliente guardado'); refrescar();
      } });
  }
  async function fichaCliente(id){
    try {
      var res = await Promise.all([q(sb.from('clientes').select('*').eq('id', id).single()), resumenCliente(id), q(sb.from('turnos').select('*').eq('cliente_id', id).order('fecha', { ascending: false }).order('hora', { ascending: false }).limit(30)),
        q(sb.from('sellos').select('*').eq('cliente_id', id).order('creado', { ascending: false }))]);
      var c = res[0], r = res[1], ts = res[2], ss = res[3], m = meta(), s = club(r).s, gr = club(r).d;
      var md = modal({ title: esc(c.nombre), wide: true, ok: 'Guardar datos', body:
        '<div class="grid2" style="align-items:start"><div>' +
          '<div class="mini" style="grid-template-columns:repeat(4,minmax(0,1fr))"><div><small>Visitas</small><b>' + r.visitas + '</b></div><div><small>Sellos</small><b>' + s + '/' + m + '</b></div><div><small>Referidos</small><b>' + ss.length + '</b></div><div><small>Gratis</small><b>' + gr + '</b></div></div>' +
          (ROL.admin ? '<p style="margin:-2px 0 14px"><button type="button" class="btn btn-ghost btn-xs" id="fc-ref">' + ic('plus') + 'Sumar sello por referido</button></p>' : '') +
          fld('Nombre y apellido', 'nombre', c.nombre) + '<div class="fgrid">' + fld('DNI', 'dni', c.dni, { attrs: ' inputmode="numeric"' }) + fld('WhatsApp', 'tel', c.telefono, { type: 'tel' }) + '</div>' + fld('Fecha de nacimiento', 'nac', c.fecha_nacimiento, { type: 'date' }) + fld('Nota', 'nota', c.nota, { area: true }) +
        '</div><div style="text-align:center"><div class="qrbox">' + qrSvg(linkTarjeta(c)) + '</div>' +
          '<p style="font-size:12.5px;color:var(--muted);margin:10px 0;word-break:break-all">' + esc(linkTarjeta(c)) + '</p>' +
          '<div style="display:grid;gap:8px">' + (c.telefono ? '<a class="btn btn-wa btn-sm" target="_blank" rel="noopener" href="' + waCliente(c.telefono, msgTarjeta(c, r)) + '">' + ic('wa') + 'Mandar tarjeta</a>' : '') +
          (c.telefono && c.fecha_nacimiento && diasAlCumple(c.fecha_nacimiento) <= 7 ? '<a class="btn btn-ghost btn-sm" target="_blank" rel="noopener" href="' + waCliente(c.telefono, msgCumple(c)) + '">🎂 Saludar por el cumple</a>' : '') +
          '<button type="button" class="btn btn-ghost btn-sm" id="fc-qr">' + ic('download') + 'Imprimir QR</button><button type="button" class="btn btn-ghost btn-sm" id="fc-copy">Copiar link</button></div></div></div>' +
        '<h3 style="font-size:15px;margin:20px 0 6px">Historial</h3><div class="rows">' + (ts.length ? ts.map(function(t){
          var e = ESTADOS[t.estado] || [t.estado, ''];
          return '<div class="row"><div class="grow"><b>' + K.short(t.fecha) + ' · ' + K.hm(t.hora) + '</b><small>' + esc(t.servicio_nombre || '') + (barbero(t.barbero_id) ? ' con ' + esc(barbero(t.barbero_id).nombre.split(' ')[0]) : '') + '</small></div>' +
            (t.gratis ? '<span class="chip solid">Gratis</span>' : '') + '<span class="chip ' + e[1] + '">' + e[0] + '</span></div>';
        }).join('') : '<div class="empty-s">Sin turnos todavía.</div>') + '</div>' +
        (ss.length ? '<h3 style="font-size:15px;margin:20px 0 6px">Sellos por referidos</h3><div class="rows">' + ss.map(function(x){
          return '<div class="row"><div class="grow"><b>' + K.short(x.creado.slice(0, 10)) + '</b><small>' + esc(x.nota || 'Trajo a un cliente') + '</small></div><button type="button" class="ib" data-delsello="' + x.id + '" aria-label="Quitar sello">' + ic('trash') + '</button></div>';
        }).join('') + '</div>' : ''),
        onOpen: function(w){
          w.$('#fc-qr').onclick = function(){ imprimirQR([c]); };
          if (w.$('#fc-ref')) w.$('#fc-ref').onclick = function(){ w.close(); sumarReferido(c, function(){ fichaCliente(c.id); if (vista === 'clientes') refrescar(); }); };
          w.el.querySelectorAll('[data-delsello]').forEach(function(b){ b.onclick = async function(){
            if (!confirm('¿Quitar este sello por referido?')) return;
            try { await q(sb.from('sellos').delete().eq('id', b.dataset.delsello)); w.close(); toast('Sello quitado'); fichaCliente(c.id); if (vista === 'clientes') refrescar(); } catch(e){ fallo(e); }
          }; });
          w.$('#fc-copy').onclick = function(){ (navigator.clipboard ? navigator.clipboard.writeText(linkTarjeta(c)) : Promise.reject()).then(function(){ toast('Link copiado'); }, function(){ toast('No se pudo copiar', true); }); };
        },
        onOk: async function(w){
          var dni = K.digits(w.querySelector('[name=dni]').value), nom = w.querySelector('[name=nombre]').value.trim();
          if (dni.length < 7 || dni.length > 9) throw new Error('Revisá el DNI'); if (nom.length < 3) throw new Error('Escribí nombre y apellido');
          await q(sb.from('clientes').update({ dni: dni, nombre: nom, telefono: K.digits(w.querySelector('[name=tel]').value) || null, fecha_nacimiento: w.querySelector('[name=nac]').value || null, nota: w.querySelector('[name=nota]').value.trim() || null }).eq('id', c.id));
          toast('Datos guardados'); if (vista === 'clientes') refrescar();
        } });
    } catch(e){ fallo(e); }
  }

  // =====================================================================
  //  GASTOS
  // =====================================================================
  var GS = { mes: null };
  var CATS = ['Alquiler', 'Luz', 'Agua', 'Gas', 'Internet', 'Impuestos', 'Sueldos', 'Insumos', 'Productos para vender', 'Mantenimiento', 'Publicidad', 'Otros'];
  V.gastos = async function(){
    if (!GS.mes) GS.mes = mesDe(hoy());
    var d0 = GS.mes + '-01', d1 = finMes(GS.mes);
    var gs = await todo(function(){ return sb.from('gastos').select('*').gte('fecha', d0).lte('fecha', d1).order('fecha'); });
    var fijos = gs.filter(function(g){ return g.tipo === 'fijo'; }), vars = gs.filter(function(g){ return g.tipo === 'variable'; });
    var sum = function(l){ return l.reduce(function(s, g){ return s + (+g.monto); }, 0); };
    var pend = gs.filter(function(g){ return !g.pagado; });
    var html = '<div class="vh"><div><h1>Gastos</h1><p class="sub">Fijos (alquiler, luz…) y variables (insumos, compras).</p></div>' +
      '<div class="acts"><button class="ib prev" data-a="mes" data-n="-1" aria-label="Mes anterior">' + ic('chev') + '</button><span style="font-weight:700;align-self:center;min-width:130px;text-align:center">' + mesNombre(GS.mes) + '</span><button class="ib" data-a="mes" data-n="1" aria-label="Mes siguiente">' + ic('chev') + '</button>' +
      '<button class="btn btn-primary btn-sm" data-a="nuevo">' + ic('plus') + 'Gasto</button></div></div>' +
      '<div class="kpis"><div class="kpi"><small>Fijos</small><b>' + money(sum(fijos)) + '</b><span>' + fijos.length + ' gastos</span></div>' +
      '<div class="kpi"><small>Variables</small><b>' + money(sum(vars)) + '</b><span>' + vars.length + ' gastos</span></div>' +
      '<div class="kpi bad"><small>Total del mes</small><b>' + money(sum(gs)) + '</b><span>fijos + variables</span></div>' +
      '<div class="kpi ' + (pend.length ? 'bad' : '') + '"><small>Por pagar</small><b>' + money(sum(pend)) + '</b><span>' + pend.length + ' pendiente' + (pend.length === 1 ? '' : 's') + '</span></div></div>';
    function lista(l, t){
      return '<div class="card"><h2>' + t + ' <small>' + money(sum(l)) + '</small></h2><div class="rows">' + (l.length ? l.map(function(g){
        return '<div class="row"><div class="grow"><b>' + esc(g.concepto) + '</b><small>' + K.short(g.fecha) + (g.categoria ? ' · ' + esc(g.categoria) : '') + '</small></div><span class="amt">' + money(g.monto) + '</span>' +
          '<button class="chip ' + (g.pagado ? 'ok' : 'warn') + '" data-a="pag" data-id="' + g.id + '" title="Cambiar">' + (g.pagado ? 'Pagado' : 'A pagar') + '</button>' +
          '<button class="ib" data-a="edit" data-id="' + g.id + '" aria-label="Editar">' + ic('gear') + '</button><button class="ib" data-a="del" data-id="' + g.id + '" aria-label="Borrar">' + ic('trash') + '</button></div>';
      }).join('') : '<div class="empty-s">Sin gastos ' + t.toLowerCase() + ' este mes.</div>') + '</div></div>';
    }
    var copiar = !fijos.length ? '<p style="margin-bottom:14px"><button class="btn btn-ghost btn-sm" data-a="copiar">Copiar los fijos de ' + mesNombre(sumarMes(GS.mes, -1)) + '</button></p>' : '';
    main.innerHTML = html + copiar + '<div class="grid2">' + lista(fijos, 'Fijos') + lista(vars, 'Variables') + '</div>';
    var porId = {}; gs.forEach(function(g){ porId[g.id] = g; });
    main.onclick = async function(e){
      var b = e.target.closest('[data-a]'); if (!b) return;
      var a = b.dataset.a, g = porId[b.dataset.id];
      try {
        if (a === 'mes') { GS.mes = sumarMes(GS.mes, +b.dataset.n); refrescar(); }
        else if (a === 'nuevo') gasto(null);
        else if (a === 'edit') gasto(g);
        else if (a === 'pag') { await q(sb.from('gastos').update({ pagado: !g.pagado }).eq('id', g.id)); refrescar(); }
        else if (a === 'del') { if (!confirm('¿Borrar "' + g.concepto + '"?')) return; await q(sb.from('gastos').delete().eq('id', g.id)); toast('Borrado'); refrescar(); }
        else if (a === 'copiar') {
          var ant = sumarMes(GS.mes, -1), prev = await q(sb.from('gastos').select('*').eq('tipo', 'fijo').gte('fecha', ant + '-01').lte('fecha', finMes(ant)));
          if (!prev.length) return toast('El mes pasado no tiene gastos fijos', true);
          var ult = +finMes(GS.mes).slice(8);
          await q(sb.from('gastos').insert(prev.map(function(p){ return { tipo: 'fijo', concepto: p.concepto, categoria: p.categoria, monto: p.monto, pagado: false, fecha: GS.mes + '-' + K.pad(Math.min(+p.fecha.slice(8), ult)) }; })));
          toast('Copiados ' + prev.length + ' gastos fijos'); refrescar();
        }
      } catch(x){ fallo(x); }
    };
  };
  function gasto(g){
    var def = g || { tipo: 'variable', fecha: GS.mes === mesDe(hoy()) ? hoy() : GS.mes + '-01', pagado: true };
    modal({ title: g ? 'Editar gasto' : 'Nuevo gasto', body: '<div class="fgrid">' +
      fld('Tipo', 'tipo', '', { select: opts([['fijo', 'Fijo (todos los meses)'], ['variable', 'Variable']], def.tipo) }) +
      fld('Categoría', 'categoria', def.categoria, { attrs: ' list="cats"' }) +
      fld('Concepto', 'concepto', def.concepto, { full: true, attrs: ' placeholder="Ej: alquiler del local"' }) +
      fld('Monto', 'monto', def.monto, { type: 'number', attrs: ' min="0" step="100" inputmode="numeric"' }) + fld('Fecha', 'fecha', def.fecha, { type: 'date' }) + '</div>' +
      chk('Ya está pagado', 'pagado', def.pagado) + '<datalist id="cats">' + CATS.map(function(c){ return '<option value="' + c + '">'; }).join('') + '</datalist>',
      onOk: async function(w){
        var v = function(n){ return w.querySelector('[name=' + n + ']'); };
        var row = { tipo: v('tipo').value, categoria: v('categoria').value.trim() || null, concepto: v('concepto').value.trim(), monto: num(v('monto').value), fecha: v('fecha').value, pagado: v('pagado').checked };
        if (!row.concepto) throw new Error('Escribí el concepto'); if (!(row.monto > 0)) throw new Error('Escribí el monto'); if (!row.fecha) throw new Error('Elegí la fecha');
        if (g) await q(sb.from('gastos').update(row).eq('id', g.id)); else await q(sb.from('gastos').insert(row));
        toast('Gasto guardado'); refrescar();
      } });
  }

  // =====================================================================
  //  STOCK
  // =====================================================================
  var ST = { busca: '' };
  V.stock = async function(){
    var ps = await todo(function(){ return sb.from('productos').select('*').order('nombre'); });
    var bajos = ps.filter(function(p){ return p.activo && p.stock <= p.stock_min; });
    var html = '<div class="vh"><div><h1>Stock</h1><p class="sub">Productos para vender e insumos del local.</p></div><div class="acts"><button class="btn btn-primary btn-sm" data-a="nuevo">' + ic('plus') + 'Producto</button></div></div>' +
      '<div class="kpis"><div class="kpi"><small>Productos</small><b>' + ps.filter(function(p){ return p.activo; }).length + '</b><span>activos</span></div>' +
      '<div class="kpi"><small>Unidades</small><b>' + ps.reduce(function(s, p){ return s + Math.max(0, p.stock); }, 0) + '</b><span>en total</span></div>' +
      '<div class="kpi ' + (bajos.length ? 'bad' : 'good') + '"><small>Stock bajo</small><b>' + bajos.length + '</b><span>' + (bajos.length ? 'para reponer' : 'todo bien') + '</span></div>' +
      '<div class="kpi"><small>Valor al costo</small><b>' + money(ps.reduce(function(s, p){ return s + Math.max(0, p.stock) * (+p.costo); }, 0)) + '</b><span>de lo que hay</span></div></div>' +
      '<div class="bar"><input class="search" id="st-busca" type="search" placeholder="Buscar producto" value="' + esc(ST.busca) + '"></div><div class="card"><div class="rows" id="st-rows"></div></div>';
    main.innerHTML = html;
    var porId = {}; ps.forEach(function(p){ porId[p.id] = p; });
    function pintar(){
      var b = ST.busca.toLowerCase(), l = ps.filter(function(p){ return !b || (p.nombre + ' ' + (p.categoria || '')).toLowerCase().indexOf(b) > -1; });
      $('st-rows').innerHTML = l.length ? l.map(function(p){
        var bajo = p.stock <= p.stock_min;
        return '<div class="row"' + (p.activo ? '' : ' style="opacity:.5"') + '><div class="grow"><b>' + esc(p.nombre) + '</b><small>' + (p.categoria ? esc(p.categoria) + ' · ' : '') + 'venta ' + money(p.precio) + ' · costo ' + money(p.costo) + '</small>' +
          (bajo && p.activo ? '<span class="chip bad" style="margin-top:5px">Stock bajo (mín. ' + p.stock_min + ')</span>' : '') + '</div>' +
          '<div style="display:flex;align-items:center;gap:8px"><button class="ib" data-a="menos" data-id="' + p.id + '" aria-label="Restar uno">' + ic('minus') + '</button><b style="min-width:34px;text-align:center;font-size:18px">' + p.stock + '</b><button class="ib" data-a="mas" data-id="' + p.id + '" aria-label="Sumar uno">' + ic('plus') + '</button></div>' +
          '<div class="acts"><button class="btn btn-primary btn-xs" data-a="vender" data-id="' + p.id + '">' + ic('cash') + 'Vender</button><button class="btn btn-ghost btn-xs" data-a="edit" data-id="' + p.id + '">Editar</button></div></div>';
      }).join('') : '<div class="empty-s">' + (ps.length ? 'Ningún producto coincide.' : 'Cargá tus productos (ceras, shampoo, navajas…) para llevar el stock.') + '</div>';
    }
    pintar();
    $('st-busca').oninput = function(){ ST.busca = this.value; pintar(); };
    main.onclick = async function(e){
      var b = e.target.closest('[data-a]'); if (!b) return;
      var a = b.dataset.a, p = porId[b.dataset.id];
      try {
        if (a === 'nuevo') producto(null);
        else if (a === 'edit') producto(p);
        else if (a === 'mas' || a === 'menos') { p.stock += a === 'mas' ? 1 : -1; if (p.stock < 0) { p.stock = 0; return; } await q(sb.from('productos').update({ stock: p.stock }).eq('id', p.id)); pintar(); }
        else if (a === 'vender') vender(p);
      } catch(x){ fallo(x); }
    };
  };
  function producto(p){
    var d = p || { activo: true, stock: 0, stock_min: 2, costo: 0, precio: 0 };
    modal({ title: p ? 'Editar producto' : 'Nuevo producto', body: '<div class="fgrid">' + fld('Nombre', 'nombre', d.nombre, { full: true, attrs: ' placeholder="Ej: cera mate 100 g"' }) +
      fld('Categoría', 'categoria', d.categoria, { attrs: ' list="pcats"' }) + fld('Stock actual', 'stock', d.stock, { type: 'number', attrs: ' min="0" step="1"' }) +
      fld('Precio de venta', 'precio', d.precio, { type: 'number', attrs: ' min="0" step="100"' }) + fld('Costo', 'costo', d.costo, { type: 'number', attrs: ' min="0" step="100"' }) +
      fld('Avisar cuando queden', 'stock_min', d.stock_min, { type: 'number', attrs: ' min="0" step="1"' }) + '</div>' + chk('Activo', 'activo', d.activo) +
      '<datalist id="pcats"><option value="Para vender"><option value="Insumo del local"></datalist>' +
      (p ? '<p style="margin-top:10px"><button type="button" class="linkbtn" id="p-del" style="color:var(--red)">Borrar producto</button></p>' : ''),
      onOpen: function(m){ var x = m.$('#p-del'); if (x) x.onclick = async function(){ if (!confirm('¿Borrar ' + p.nombre + '?')) return; try { await q(sb.from('productos').delete().eq('id', p.id)); m.close(); toast('Borrado'); refrescar(); } catch(e){ fallo(e); } }; },
      onOk: async function(w){
        var v = function(n){ return w.querySelector('[name=' + n + ']'); };
        var row = { nombre: v('nombre').value.trim(), categoria: v('categoria').value.trim() || null, stock: Math.max(0, parseInt(v('stock').value, 10) || 0), precio: num(v('precio').value), costo: num(v('costo').value), stock_min: Math.max(0, parseInt(v('stock_min').value, 10) || 0), activo: v('activo').checked };
        if (!row.nombre) throw new Error('Escribí el nombre');
        if (p) await q(sb.from('productos').update(row).eq('id', p.id)); else await q(sb.from('productos').insert(row));
        toast('Producto guardado'); refrescar();
      } });
  }
  function vender(p){
    modal({ title: 'Vender ' + esc(p.nombre), ok: 'Registrar venta', body: '<div class="info">Hay <b>' + p.stock + '</b> en stock.</div><div class="fgrid">' +
      fld('Cantidad', 'cant', 1, { type: 'number', attrs: ' min="1" step="1" max="' + Math.max(1, p.stock) + '"' }) + fld('Precio por unidad', 'precio', p.precio, { type: 'number', attrs: ' min="0" step="100"' }) +
      fld('Medio de pago', 'medio', '', { select: opts(MEDIOS, 'efectivo') }) + '</div>',
      onOk: async function(w){
        var c = parseInt(w.querySelector('[name=cant]').value, 10) || 0, pr = num(w.querySelector('[name=precio]').value);
        if (c < 1) throw new Error('Revisá la cantidad'); if (c > p.stock) throw new Error('No hay stock suficiente (quedan ' + p.stock + ')');
        await q(sb.from('productos').update({ stock: p.stock - c }).eq('id', p.id));
        if (pr * c > 0) await q(sb.from('caja').insert({ tipo: 'ingreso', concepto: 'Venta: ' + p.nombre + (c > 1 ? ' ×' + c : ''), monto: pr * c, medio: w.querySelector('[name=medio]').value, fecha: hoy() }));
        toast('Venta registrada: ' + money(pr * c)); refrescar();
      } });
  }

  // =====================================================================
  //  BARBEROS
  // =====================================================================
  var BB = { mes: null, abierto: null };
  V.barberos = async function(){
    if (!BB.mes) BB.mes = mesDe(hoy());
    var d0 = BB.mes + '-01', d1 = finMes(BB.mes);
    var ts = await todo(function(){ return sb.from('turnos').select('id,fecha,hora,barbero_id,nombre,servicio_nombre,cobrado,sena,pago_estado,gratis,estado').gte('fecha', d0).lte('fecha', d1).in('estado', ['atendido', 'ausente']).order('fecha').order('hora'); });
    var usuarios = null; try { usuarios = await q(sb.from('barberos_usuarios').select('*')); } catch(e){}
    var usr = function(id){ return (usuarios || []).filter(function(u){ return u.barbero_id === id; })[0]; };
    var html = '<div class="vh"><div><h1>Barberos</h1><p class="sub">Cortes, facturación y comisión de cada uno.</p></div>' +
      '<div class="acts"><button class="ib prev" data-a="mes" data-n="-1" aria-label="Mes anterior">' + ic('chev') + '</button><span style="font-weight:700;align-self:center;min-width:130px;text-align:center">' + mesNombre(BB.mes) + '</span><button class="ib" data-a="mes" data-n="1" aria-label="Mes siguiente">' + ic('chev') + '</button>' +
      '<button class="btn btn-primary btn-sm" data-a="nuevo">' + ic('plus') + 'Barbero</button></div></div><div class="grid2">';
    html += D.barberos.map(function(b){
      var mis = ts.filter(function(t){ return t.barbero_id === b.id; }), at = mis.filter(function(t){ return t.estado === 'atendido'; });
      var fac = at.reduce(function(s, t){ return s + facturado(t); }, 0), com = Math.round(fac * (+b.porcentaje) / 100), aus = mis.length - at.length;
      return '<div class="card"' + (b.activo ? '' : ' style="opacity:.6"') + '><div class="bcard"><div class="bav">' + (b.foto_url ? '<img src="' + esc(b.foto_url) + '" alt="">' : K.initials(b.nombre)) + '</div><div>' +
        '<h2 style="margin-bottom:6px">' + esc(b.nombre) + (b.apodo ? ' <small>“' + esc(b.apodo) + '”</small>' : '') + '</h2>' +
        '<div style="display:flex;gap:6px;flex-wrap:wrap"><span class="chip ' + (b.activo ? 'ok' : 'bad') + '">' + (b.activo ? 'Toma turnos' : 'Inactivo') + '</span><span class="chip">Comisión ' + (+b.porcentaje) + '%</span>' +
        (usuarios ? (usr(b.id) ? '<span class="chip blue" title="' + esc(usr(b.id).email) + '">Entra al panel</span>' : '<span class="chip">Sin usuario</span>') : '') + '</div></div></div>' +
        '<div class="mini"><div><small>Cortes</small><b>' + at.length + '</b></div><div><small>Facturó</small><b>' + money(fac) + '</b></div><div><small>Comisión</small><b>' + money(com) + '</b></div></div>' +
        (aus ? '<p class="muted" style="font-size:13px;margin-bottom:8px">' + aus + ' cliente' + (aus > 1 ? 's' : '') + ' no vino' + (aus > 1 ? 'eron' : '') + '</p>' : '') +
        '<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-ghost btn-xs" data-a="edit" data-id="' + b.id + '">Editar</button><button class="btn btn-ghost btn-xs" data-a="ver" data-id="' + b.id + '">' + (BB.abierto === b.id ? 'Ocultar cortes' : 'Ver cortes del mes') + '</button>' +
        '<button class="btn btn-ghost btn-xs" data-a="como" data-id="' + b.id + '">' + ic('user') + 'Entrar a su panel</button>' +
        (usuarios ? '<button class="btn btn-ghost btn-xs" data-a="acceso" data-id="' + b.id + '">' + (usr(b.id) ? 'Usuario' : 'Crear usuario') + '</button><button class="btn btn-ghost btn-xs" data-a="act" data-id="' + b.id + '">Actividad</button>' : '') + '</div>' +
        (BB.abierto === b.id ? '<div class="rows" style="margin-top:12px">' + (at.length ? at.map(function(t){ return '<div class="row"><div class="grow"><b>' + K.short(t.fecha) + ' · ' + K.hm(t.hora) + '</b><small>' + esc(t.nombre || '') + ' · ' + esc(t.servicio_nombre || '') + '</small></div><span class="amt">' + (t.gratis ? 'Gratis' : money(facturado(t))) + '</span></div>'; }).join('') : '<div class="empty-s">Sin cortes este mes.</div>') + '</div>' : '') +
        '</div>';
    }).join('') + '</div>';
    main.innerHTML = html;
    main.onclick = function(e){
      var b = e.target.closest('[data-a]'); if (!b) return;
      if (b.dataset.a === 'mes') { BB.mes = sumarMes(BB.mes, +b.dataset.n); refrescar(); }
      else if (b.dataset.a === 'nuevo') editarBarbero(null);
      else if (b.dataset.a === 'edit') editarBarbero(barbero(b.dataset.id));
      else if (b.dataset.a === 'ver') { BB.abierto = BB.abierto === b.dataset.id ? null : b.dataset.id; refrescar(); }
      else if (b.dataset.a === 'como') entrarComo(b.dataset.id);
      else if (b.dataset.a === 'acceso') accesoBarbero(barbero(b.dataset.id), usr(b.dataset.id));
      else if (b.dataset.a === 'act') actividadBarbero(barbero(b.dataset.id));
    };
    if (!usuarios) main.insertAdjacentHTML('beforeend', '<p class="muted" style="font-size:13px;margin-top:14px">Para darle usuario a cada barbero falta correr en Supabase el SQL supabase/2026-12-14-barberos-usuarios.sql.</p>');
  };
  // ---------- accesos de los barberos ----------
  async function apiUsuarios(datos){
    var s = (await sb.auth.getSession()).data.session;
    var r = await fetch('/api/usuarios', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (s ? s.access_token : '') }, body: JSON.stringify(datos) });
    var j = await r.json().catch(function(){ return {}; });
    if (!r.ok || j.error) throw new Error(j.error || 'No se pudo completar');
    return j;
  }
  function claveProvisoria(){
    var c = 'abcdefghjkmnpqrstuvwxyz23456789', a = new Uint32Array(8), out = '';
    crypto.getRandomValues(a); for (var i = 0; i < 8; i++) out += c[a[i] % c.length];
    return 'kairo-' + out;
  }
  function mostrarAcceso(b, email, clave){
    var msg = 'Hola ' + nombreCorto(b) + '! Ya tenés tu acceso al panel de Kairo Studio Barbería 💈\n\nEntrá en ' + location.origin + '/panel/\nMail: ' + email + '\nContraseña provisoria: ' + clave + '\n\nAl entrar te pide elegir una contraseña tuya. Ahí ves tus turnos, tus clientes y marcás los días que no trabajás.';
    modal({ title: 'Acceso listo ✔', ok: false, body: '<p style="margin-bottom:12px">Mandale estos datos a ' + esc(nombreCorto(b)) + '. Cuando entre, el panel le pide cambiar la contraseña.</p>' +
      '<div class="info" style="font-family:ui-monospace,monospace;font-size:14px;word-break:break-all">' + esc(location.origin) + '/panel/<br>Mail: ' + esc(email) + '<br>Contraseña: ' + esc(clave) + '</div>' +
      '<div style="display:grid;gap:10px;margin-top:12px">' + (b.telefono ? '<a class="btn btn-wa" target="_blank" rel="noopener" href="' + waCliente(b.telefono, msg) + '">' + ic('wa') + 'Mandárselo por WhatsApp</a>' : '') +
      '<button type="button" class="btn btn-ghost" id="ac-copy">Copiar mensaje</button></div>',
      onOpen: function(m){ m.$('#ac-copy').onclick = function(){ (navigator.clipboard ? navigator.clipboard.writeText(msg) : Promise.reject()).then(function(){ toast('Copiado'); }, function(){ toast('No se pudo copiar', true); }); }; } });
  }
  function accesoBarbero(b, u){
    if (!u) {
      var clave = claveProvisoria();
      return modal({ title: 'Usuario para ' + esc(nombreCorto(b)), ok: 'Crear usuario', body:
        '<p class="muted" style="font-size:14px;margin-bottom:12px">Con su usuario ve solo sus turnos, sus clientes y marca sus días libres. No ve la caja, los gastos ni los ajustes, y no puede cobrar.</p>' +
        fld('Mail del barbero', 'mail', '', { type: 'email', attrs: ' autocomplete="off"' }) + fld('Contraseña provisoria', 'clave', clave, { attrs: ' autocomplete="off"', hint: 'Se la mandás vos. Al entrar la cambia por una suya.' }),
        onOk: async function(w){
          var mail = w.querySelector('[name=mail]').value.trim(), cl = w.querySelector('[name=clave]').value.trim();
          var r = await apiUsuarios({ accion: 'crear', barbero_id: b.id, email: mail, password: cl });
          refrescar();
          if (r.yaExistia) modal({ title: 'Listo', ok: false, body: '<p>Ese mail ya tenía usuario: ' + esc(nombreCorto(b)) + ' entra con la contraseña que ya usaba. Si no la recuerda, tocá "Usuario" → "Nueva contraseña".</p>' });
          else mostrarAcceso(b, r.email, cl);
        } });
    }
    var m = modal({ title: 'Usuario de ' + esc(nombreCorto(b)), ok: false, body:
      '<div class="info">Entra al panel con <b>' + esc(u.email) + '</b>.</div>' +
      '<div style="display:grid;gap:10px"><button type="button" class="btn btn-ghost" data-ac="como">' + ic('user') + 'Entrar a su panel</button><button type="button" class="btn btn-ghost" data-ac="clave">Nueva contraseña provisoria</button>' +
      '<button type="button" class="btn btn-red" data-ac="quitar">Quitarle el acceso</button></div>' });
    m.el.querySelectorAll('[data-ac]').forEach(function(x){ x.onclick = async function(){
      try {
        if (x.dataset.ac === 'como') { m.close(); entrarComo(b.id); }
        else if (x.dataset.ac === 'clave') {
          if (!u.user_id) throw new Error('Este usuario se creó con un mail que ya existía: que use "Olvidé mi contraseña" al entrar.');
          var cl = claveProvisoria(); x.disabled = true;
          await apiUsuarios({ accion: 'clave', barbero_id: b.id, password: cl }); m.close(); mostrarAcceso(b, u.email, cl);
        } else {
          if (!confirm('¿Quitarle el acceso al panel a ' + nombreCorto(b) + '? Sus turnos y clientes quedan igual.')) return;
          await apiUsuarios({ accion: 'quitar', barbero_id: b.id }); m.close(); toast('Acceso quitado'); refrescar();
        }
      } catch(e){ x.disabled = false; fallo(e); }
    }; });
  }
  async function actividadBarbero(b){
    try {
      var l = await q(sb.from('actividad').select('*').eq('barbero_id', b.id).order('creado', { ascending: false }).limit(150));
      modal({ title: 'Actividad de ' + esc(nombreCorto(b)), ok: false, wide: true, body:
        '<p class="muted" style="font-size:14px;margin-bottom:10px">Todo lo que hizo desde su usuario: turnos que agendó, movió o canceló, días libres y cambios en clientes.</p><div class="rows">' +
        (l.length ? l.map(function(a){
          var d = new Date(a.creado), ds = K.iso(d);
          return '<div class="row"><div class="grow"><b>' + esc(a.accion) + '</b><small>' + esc(a.detalle || '') + '</small></div><small class="muted" style="white-space:nowrap">' + (ds === hoy() ? 'hoy' : K.short(ds)) + ' ' + K.pad(d.getHours()) + ':' + K.pad(d.getMinutes()) + '</small></div>';
        }).join('') : '<div class="empty-s">Todavía no hizo cambios desde su usuario.</div>') + '</div>' });
    } catch(e){ fallo(e); }
  }
  function editarBarbero(b){
    var d = b || { activo: true, porcentaje: 50, orden: D.barberos.length + 1 }, foto = d.foto_url || null;
    modal({ title: b ? 'Editar barbero' : 'Nuevo barbero', body:
      '<div style="display:flex;align-items:center;gap:14px;margin-bottom:16px"><div class="bav" id="eb-av">' + (foto ? '<img src="' + esc(foto) + '" alt="">' : K.initials(d.nombre || '?')) + '</div>' +
      '<label class="btn btn-ghost btn-sm" style="cursor:pointer">' + ic('camera') + 'Cambiar foto<input type="file" accept="image/*" id="eb-file" hidden></label>' + (foto ? '<button type="button" class="linkbtn" id="eb-sin">Sacar foto</button>' : '') + '</div>' +
      '<div class="fgrid">' + fld('Nombre y apellido', 'nombre', d.nombre) + fld('Apodo', 'apodo', d.apodo, { hint: 'Opcional, se muestra al reservar.' }) +
      fld('WhatsApp', 'telefono', d.telefono, { type: 'tel' }) + fld('Comisión (%)', 'porcentaje', d.porcentaje, { type: 'number', attrs: ' min="0" max="100" step="1"', hint: 'Lo que le corresponde de cada corte.' }) +
      fld('Orden en la web', 'orden', d.orden, { type: 'number', attrs: ' min="0" step="1"' }) + '</div>' + chk('Toma turnos (aparece en la web)', 'activo', d.activo),
      onOpen: function(m){
        m.$('#eb-file').onchange = async function(){
          var f = this.files[0]; if (!f) return;
          m.$('#eb-av').innerHTML = '<div class="spin" style="width:26px;height:26px;margin:0"></div>';
          try { foto = await subirFoto(f, 'barberos'); m.$('#eb-av').innerHTML = '<img src="' + esc(foto) + '" alt="">'; } catch(e){ fallo(e); m.$('#eb-av').textContent = '!'; }
        };
        var s = m.$('#eb-sin'); if (s) s.onclick = function(){ foto = null; m.$('#eb-av').textContent = K.initials(d.nombre); };
      },
      onOk: async function(w){
        var v = function(n){ return w.querySelector('[name=' + n + ']'); };
        var row = { nombre: v('nombre').value.trim(), apodo: v('apodo').value.trim() || null, telefono: K.digits(v('telefono').value) || null, porcentaje: Math.min(100, Math.max(0, num(v('porcentaje').value))), orden: parseInt(v('orden').value, 10) || 0, activo: v('activo').checked, foto_url: foto };
        if (row.nombre.length < 2) throw new Error('Escribí el nombre');
        if (b) await q(sb.from('barberos').update(row).eq('id', b.id)); else await q(sb.from('barberos').insert(row));
        await cargarBase(); toast('Barbero guardado'); refrescar();
      } });
  }


  // =====================================================================
  //  MENSAJES: recordatorios a clientes, campañas por WhatsApp, plantillas, recordatorios del equipo y Telegram
  // =====================================================================
  var MS = { dia: 1, aud: 'vuelve', dias: 45, texto: {} };
  function enviadosCamp(){ try { return JSON.parse(localStorage.getItem('kairo:camp:' + MS.aud) || '{}'); } catch(e){ return {}; } }
  function guardarCamp(o){ try { localStorage.setItem('kairo:camp:' + MS.aud, JSON.stringify(o)); } catch(e){} }
  function sigFecha(f, rep){ var d = K.parse(f), h = hoy(); do { if (rep === 'semana') d.setDate(d.getDate() + 7); else d.setMonth(d.getMonth() + 1); } while (K.iso(d) <= h); return K.iso(d); }
  async function recHecho(r){
    if (r.repetir && r.repetir !== 'no') await q(sb.from('recordatorios').update({ fecha: sigFecha(r.fecha, r.repetir) }).eq('id', r.id));
    else await q(sb.from('recordatorios').update({ hecho: true }).eq('id', r.id));
  }
  var AUDS = [['vuelve', 'No vienen hace tiempo', 'vuelve'], ['cumple', 'Cumplen esta semana', 'cumple'], ['vence', 'Sellos por vencer', 'vence'], ['premio', 'Premio sin usar', 'premio'], ['todos', 'Todos (promo)', 'promo']];
  V.mensajes = async function(){
    var h = hoy(), vb = vistaBarbero(), adm = ROL.admin && !ROL.como;
    var fecha = K.addDays(h, MS.dia);
    var tq = sb.from('turnos').select('*').eq('fecha', fecha).order('hora'); if (vb) tq = tq.eq('barbero_id', vb);
    var res = await Promise.all([
      q(tq),
      adm ? q(sb.from('recordatorios').select('*').eq('hecho', false).order('fecha')).catch(function(){ return null; }) : null,
      adm ? q(sb.from('telegram_chats').select('*').order('creado')).catch(function(){ return []; }) : [],
      adm ? todo(function(){ return sb.from('clientes_resumen').select('*').order('nombre'); }) : [],
      adm ? q(sb.from('turnos').select('cliente_id,estado,pago_estado,creado').gte('fecha', h)) : []
    ]);
    var turnos = res[0].filter(function(t){ return activo(t) && porAtender(t); }), recs = res[1], tchats = res[2], clientes = res[3], futuros = {};
    res[4].filter(activo).forEach(function(t){ if (t.cliente_id) futuros[t.cliente_id] = 1; });
    var locales = {}; try { locales = JSON.parse(localStorage.getItem('kairo:recordados') || '{}'); } catch(e){}
    var yaRec = function(t){ return t.recordado || locales[t.id]; };
    var env = turnos.filter(yaRec).length;
    var html = '<div class="vh"><div><h1>Mensajes</h1><p class="sub">' + (adm ? 'WhatsApp a tus clientes, recordatorios y avisos por Telegram para el equipo.' : 'Recordatorios por WhatsApp a tus clientes.') + '</p></div></div>';

    // 1 · recordatorios de turnos
    html += '<div class="card"><h2>Recordatorios de turnos <small>' + env + ' de ' + turnos.length + ' enviados</small></h2>' +
      '<div class="bar" style="margin-bottom:10px"><div class="seg">' + [[0, 'Hoy'], [1, 'Mañana'], [2, 'Pasado']].map(function(x){ return '<button data-a="ms-dia" data-n="' + x[0] + '" class="' + (MS.dia === x[0] ? 'on' : '') + '">' + x[1] + '</button>'; }).join('') + '</div></div>' +
      '<p class="muted" style="font-size:14px;margin-bottom:8px">' + K.cap(K.nice(fecha)) + '. Tocá cada uno: se abre WhatsApp con el mensaje listo y queda marcado como enviado. Menos ausencias, más turnos aprovechados.</p><div class="rows">' +
      (turnos.length ? turnos.map(function(t){
        var r = yaRec(t);
        return '<div class="row' + (r ? ' sent' : '') + '"><div class="grow"><b>' + K.hm(t.hora) + ' · ' + esc(t.nombre || 'Sin nombre') + '</b><small>' + esc(t.servicio_nombre || '') + (vb ? '' : ' · ' + esc(nombreCorto(barbero(t.barbero_id)))) + (r ? ' · enviado' : '') + '</small></div>' +
          (t.telefono ? '<a class="btn ' + (r ? 'btn-ghost' : 'btn-wa') + ' btn-xs" target="_blank" rel="noopener" data-rec="' + t.id + '" href="' + waCliente(t.telefono, msgRecordatorio(t)) + '">' + ic(r ? 'check' : 'wa') + (r ? 'Reenviar' : 'Recordar') + '</a>' : '<small class="muted">sin WhatsApp</small>') + '</div>';
      }).join('') : '<div class="empty-s">No hay turnos para ese día.</div>') + '</div></div>';

    if (adm) {
      // 2 · campañas
      var lim = K.addDays(h, -MS.dias), lim15 = K.addDays(h, 15);
      var aud = clientes.filter(function(c){
        if (!c.telefono) return false;
        var e = club(c);
        if (MS.aud === 'vuelve') return c.ultima && c.ultima < lim && !futuros[c.id];
        if (MS.aud === 'cumple') return c.fecha_nacimiento && diasAlCumple(c.fecha_nacimiento) <= 7;
        if (MS.aud === 'vence') return e.v && e.s && e.v <= lim15;
        if (MS.aud === 'premio') return e.d > 0;
        return true;
      });
      var A = AUDS.filter(function(a){ return a[0] === MS.aud; })[0], txt = MS.texto[MS.aud] != null ? MS.texto[MS.aud] : plantilla(A[2]), envc = enviadosCamp();
      var hechos = aud.filter(function(c){ return envc[c.id]; }).length;
      html += '<div class="card" id="camp"><h2>Campañas por WhatsApp <small>' + hechos + ' de ' + aud.length + ' enviados</small></h2>' +
        '<p class="muted" style="font-size:14px;margin-bottom:10px">Elegí a quién escribirle, revisá el mensaje y mandalo uno por uno. Cada envío queda marcado para seguir después.</p>' +
        '<div class="bar" style="margin-bottom:10px"><div class="seg">' + AUDS.map(function(a){ return '<button data-a="ms-aud" data-v="' + a[0] + '" class="' + (MS.aud === a[0] ? 'on' : '') + '">' + a[1] + '</button>'; }).join('') + '</div>' +
        (MS.aud === 'vuelve' ? '<select class="dinput" id="ms-dias" aria-label="Días sin venir">' + opts([[30, '+30 días sin venir'], [45, '+45 días sin venir'], [60, '+60 días sin venir'], [90, '+90 días sin venir']], MS.dias) + '</select>' : '') + '</div>' +
        '<div class="field"><label for="ms-texto">Mensaje <small>({nombre} se cambia por el nombre de cada uno)</small></label><textarea id="ms-texto" rows="4">' + esc(txt) + '</textarea>' +
        '<span class="hint">Se pueden usar: ' + VARS_AYUDA + '. <button type="button" class="linkbtn" data-a="ms-tpl">Guardar como plantilla</button></span></div>' +
        '<div class="rows" id="ms-lista">' + (aud.length ? aud.slice(0, 200).map(function(c){
          var e = club(c), info = MS.aud === 'vuelve' ? 'última visita ' + K.short(c.ultima) : MS.aud === 'cumple' ? '🎂 ' + cumpleTxt(c.fecha_nacimiento) : MS.aud === 'vence' ? e.s + ' sellos · vencen el ' + K.short(e.v) : MS.aud === 'premio' ? '🎁 ' + esc(premio()) : (c.visitas ? c.visitas + ' visitas' : 'sin visitas');
          return '<div class="row' + (envc[c.id] ? ' sent' : '') + '"><div class="grow"><b>' + esc(c.nombre) + '</b><small>' + info + (envc[c.id] ? ' · enviado' : '') + '</small></div><a class="btn ' + (envc[c.id] ? 'btn-ghost' : 'btn-wa') + ' btn-xs" target="_blank" rel="noopener" data-camp="' + c.id + '" href="#">' + ic(envc[c.id] ? 'check' : 'wa') + (envc[c.id] ? 'Reenviar' : 'Enviar') + '</a></div>';
        }).join('') : '<div class="empty-s">No hay clientes en este grupo ahora.</div>') + '</div>' +
        (hechos ? '<p style="margin-top:10px"><button class="linkbtn" data-a="ms-reset">Empezar la campaña de nuevo</button></p>' : '') + '</div>';

      // 3 · recordatorios del equipo
      html += '<div class="card"><h2>Recordatorios para el equipo</h2><p class="muted" style="font-size:14px;margin-bottom:10px">Pagos, pedidos a proveedores, cosas para no olvidar. Llegan en el resumen de las 8 de la mañana por Telegram y aparecen arriba de la agenda ese día.</p>' +
        (recs === null ? '<div class="empty-s">Para usar esto falta correr en Supabase el SQL supabase/2026-12-14-mensajes.sql.</div>' :
        '<div class="fgrid">' + fld('Qué hay que hacer', 'rc-texto', '', { attrs: ' maxlength="140" placeholder="Ej: pagar el alquiler, pedir ceras"', full: true }) + fld('Día', 'rc-fecha', h, { type: 'date' }) +
        fld('Se repite', 'rc-rep', '', { select: opts([['no', 'Una sola vez'], ['semana', 'Todas las semanas'], ['mes', 'Todos los meses']], 'no') }) +
        fld('Para', 'rc-para', '', { select: opts([['', 'Ramiro (avisos generales)']].concat(D.barberos.filter(function(b){ return b.activo; }).map(function(b){ return [b.id, nombreCorto(b) + ' (su Telegram)']; })), '') }) + '</div>' +
        '<button class="btn btn-primary btn-sm" data-a="rc-nuevo">' + ic('plus') + 'Agregar recordatorio</button>' +
        '<div class="rows" style="margin-top:12px">' + (recs.length ? recs.map(function(r){
          return '<div class="row"' + (r.fecha < h ? ' style="border-left:3px solid var(--red);padding-left:10px"' : '') + '><div class="grow"><b>' + esc(r.texto) + '</b><small>' + (r.fecha === h ? 'Hoy' : r.fecha < h ? 'Atrasado · ' + K.short(r.fecha) : K.cap(K.nice(r.fecha))) +
            (r.repetir === 'semana' ? ' · todas las semanas' : r.repetir === 'mes' ? ' · todos los meses' : '') + (r.barbero_id ? ' · para ' + esc(nombreCorto(barbero(r.barbero_id))) : '') + '</small></div>' +
            '<button class="btn btn-ghost btn-xs" data-a="rc-hecho" data-id="' + r.id + '">' + ic('check') + 'Hecho</button><button class="ib" data-a="rc-del" data-id="' + r.id + '" aria-label="Borrar">' + ic('trash') + '</button></div>';
        }).join('') : '<div class="empty-s">No hay recordatorios pendientes.</div>') + '</div>') + '</div>';

      // 4 · plantillas
      var mm = D.config.mensajes || {};
      html += '<div class="card"><h2>Plantillas de mensajes <button class="btn btn-primary btn-xs" data-a="pl-guardar">Guardar</button></h2><p class="muted" style="font-size:14px;margin-bottom:10px">Los textos que arma el panel para WhatsApp. Se pueden usar: ' + VARS_AYUDA + '.</p>' +
        Object.keys(PLANT).map(function(k){ return '<details class="pl"' + (mm[k] ? ' open' : '') + '><summary>' + PLANT[k][0] + (mm[k] ? ' <span class="chip blue">editada</span>' : '') + '</summary><textarea data-pl="' + k + '" rows="4">' + esc(plantilla(k)) + '</textarea><button type="button" class="linkbtn" data-a="pl-rest" data-k="' + k + '">Volver al texto original</button></details>'; }).join('') + '</div>';

      // 5 · Telegram
      html += '<div class="card"><h2>Telegram <button class="btn btn-primary btn-xs" data-a="tg-conectar">' + ic('plus') + 'Conectar un Telegram</button></h2>' +
        '<p class="muted" style="font-size:14px;margin-bottom:8px">Aviso al instante con cada turno nuevo de la web (con botón para confirmarle por WhatsApp) y, cada mañana a las 8, el resumen del día: turnos, cumpleaños, poco stock y recordatorios. Cada barbero puede conectar su Telegram y recibir solo lo suyo.</p><div class="rows">' +
        (tchats.length ? tchats.map(function(c){
          return '<div class="row"><div class="grow"><b>' + esc(c.nombre || 'Telegram') + '</b><small>Conectado el ' + K.short(String(c.creado).slice(0, 10)) + '</small></div>' +
            '<select class="dinput" data-tgb="' + c.chat_id + '" aria-label="Qué turnos recibe">' + opts([['', 'Recibe todo']].concat(D.barberos.map(function(b){ return [b.id, 'Solo lo de ' + b.nombre.split(' ')[0]]; })), c.barbero_id || '') + '</select>' +
            '<button class="ib" data-a="tg-borrar" data-id="' + c.chat_id + '" aria-label="Desconectar">' + ic('trash') + '</button></div>';
        }).join('') : '<div class="empty-s">Todavía no hay ningún Telegram conectado.</div>') + '</div>' +
        (tchats.length ? '<div class="field" style="margin-top:14px"><label for="tg-texto">Mandar un mensaje al equipo</label><textarea id="tg-texto" rows="2" maxlength="1500" placeholder="Ej: mañana abrimos 9:30. Llegan los productos nuevos."></textarea></div>' +
          '<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-primary btn-sm" data-a="tg-equipo">Enviar por Telegram</button><button class="btn btn-ghost btn-sm" data-a="tg-prueba">Mensaje de prueba</button></div>' : '') + '</div>';
    }
    main.innerHTML = html;
    var porId = {}; turnos.forEach(function(t){ porId[t.id] = t; });
    var porCli = {}; clientes.forEach(function(c){ porCli[c.id] = c; });
    var val = function(n){ var el = main.querySelector('[name=' + n + ']'); return el ? el.value : ''; };
    main.onchange = async function(e){
      if (e.target.id === 'ms-dias') { MS.dias = +e.target.value; refrescar(); return; }
      var c = e.target.dataset.tgb; if (c == null) return;
      try { await q(sb.from('telegram_chats').update({ barbero_id: e.target.value || null }).eq('chat_id', c)); toast('Guardado'); } catch(x){ fallo(x); }
    };
    main.oninput = function(e){ if (e.target.id === 'ms-texto') MS.texto[MS.aud] = e.target.value; };
    main.onclick = async function(e){
      var rec = e.target.closest('[data-rec]');
      if (rec) {
        var t = porId[rec.dataset.rec], ahora = new Date().toISOString();
        setTimeout(function(){ rec.className = 'btn btn-ghost btn-xs'; rec.innerHTML = ic('check') + 'Reenviar'; rec.closest('.row').classList.add('sent'); }, 300);
        try { await q(sb.from('turnos').update({ recordado: ahora }).eq('id', t.id)); t.recordado = ahora; }
        catch(x){ locales[t.id] = ahora; try { localStorage.setItem('kairo:recordados', JSON.stringify(locales)); } catch(z){} }
        return;
      }
      var cp = e.target.closest('[data-camp]');
      if (cp) {
        var cl = porCli[cp.dataset.camp], txt = $('ms-texto').value;
        cp.href = waCliente(cl.telefono, llenar(txt, varsCliente(cl)));
        var o = enviadosCamp(); o[cl.id] = Date.now(); guardarCamp(o);
        setTimeout(function(){ cp.className = 'btn btn-ghost btn-xs'; cp.innerHTML = ic('check') + 'Reenviar'; cp.closest('.row').classList.add('sent'); }, 300);
        return;
      }
      var b = e.target.closest('[data-a]'); if (!b) return;
      var a = b.dataset.a;
      try {
        if (a === 'ms-dia') { MS.dia = +b.dataset.n; refrescar(); }
        else if (a === 'ms-aud') { MS.aud = b.dataset.v; refrescar(); }
        else if (a === 'ms-reset') { if (confirm('¿Empezar de nuevo? Se desmarcan los enviados de esta campaña.')) { guardarCamp({}); refrescar(); } }
        else if (a === 'ms-tpl') { var k = AUDS.filter(function(x){ return x[0] === MS.aud; })[0][2]; await guardarPlantillas(Object.assign({}, D.config.mensajes || {}, (function(){ var o = {}; o[k] = $('ms-texto').value.trim(); return o; })())); toast('Plantilla guardada'); }
        else if (a === 'pl-rest') { main.querySelector('[data-pl="' + b.dataset.k + '"]').value = PLANT[b.dataset.k][1]; }
        else if (a === 'pl-guardar') {
          var m = {}; main.querySelectorAll('[data-pl]').forEach(function(x){ var v = x.value.trim(); if (v && v !== PLANT[x.dataset.pl][1]) m[x.dataset.pl] = v; });
          await guardarPlantillas(m); toast('Plantillas guardadas'); refrescar();
        }
        else if (a === 'rc-nuevo') {
          var tx = val('rc-texto').trim(), f = val('rc-fecha');
          if (!tx) throw new Error('Escribí qué hay que hacer'); if (!f) throw new Error('Elegí el día');
          b.disabled = true;
          await q(sb.from('recordatorios').insert({ texto: tx, fecha: f, repetir: val('rc-rep'), barbero_id: val('rc-para') || null }));
          toast('Recordatorio agregado'); refrescar();
        }
        else if (a === 'rc-hecho') { await recHecho(recs.filter(function(r){ return String(r.id) === b.dataset.id; })[0]); toast('Listo'); refrescar(); }
        else if (a === 'rc-del') { if (!confirm('¿Borrar este recordatorio?')) return; await q(sb.from('recordatorios').delete().eq('id', b.dataset.id)); refrescar(); }
        else if (a === 'tg-conectar') conectarTelegram();
        else if (a === 'tg-prueba') { var r = await apiPanel('prueba'); toast(r.enviados ? 'Mensaje enviado a ' + r.enviados + ' Telegram' : 'No se pudo enviar', !r.enviados); }
        else if (a === 'tg-equipo') { var tt = $('tg-texto').value.trim(); if (!tt) throw new Error('Escribí el mensaje'); b.disabled = true; var r2 = await apiPanel('equipo', { texto: tt }); b.disabled = false; $('tg-texto').value = ''; toast('Enviado a ' + r2.enviados + ' Telegram'); }
        else if (a === 'tg-borrar') { if (!confirm('¿Desconectar este Telegram? Deja de recibir avisos.')) return; await q(sb.from('telegram_chats').delete().eq('chat_id', b.dataset.id)); toast('Desconectado'); refrescar(); }
      } catch(x){ b.disabled = false; fallo(x); }
    };
  };
  async function guardarPlantillas(m){ await q(sb.from('config').upsert({ clave: 'mensajes', valor: m })); D.config.mensajes = m; }

  // =====================================================================
  //  DÍAS LIBRES (cada barbero marca los días que no trabaja)
  // =====================================================================
  async function recargarLibres(){ D.libres = await q(sb.from('dias_libres').select('*').gte('fecha', K.addDays(hoy(), -60)).order('fecha')); K.setLibres(D.libres); }
  V.dias = async function(){
    var b = vistaBarbero(), h = hoy(), lista;
    try { await recargarLibres(); } catch(e){
      main.innerHTML = '<div class="vh"><div><h1>Días libres</h1></div></div><div class="card"><div class="empty-s">Para usar esta parte falta correr en Supabase el SQL de barberos (supabase/2026-12-14-barberos-usuarios.sql).</div></div>'; return;
    }
    lista = D.libres.filter(function(l){ return l.fecha >= h && (!b || l.barbero_id === b); });
    var fechas = lista.map(function(l){ return l.fecha; }).filter(function(f, i, a){ return a.indexOf(f) === i; });
    var choques = fechas.length ? (await q(sb.from('turnos').select('*').in('fecha', fechas).order('fecha').order('hora'))).filter(function(t){
      return activo(t) && porAtender(t) && lista.some(function(l){ return l.fecha === t.fecha && l.barbero_id === t.barbero_id; });
    }) : [];
    var quien = b ? (ROL.como ? esc(nombreCorto(barbero(b))) : 'vos') : null;
    var activos = D.barberos.filter(function(x){ return x.activo; });
    var html = '<div class="vh"><div><h1>Días libres</h1><p class="sub">' + (b ? 'Los días que marcás acá no aparecen en el turnero para reservar con ' + quien + '.' : 'Días que cada barbero no trabaja: ese día no aparece en el turnero para él.') + '</p></div></div>';
    html += '<div class="card"><h2>Marcar un día libre</h2><div class="fgrid">' +
      (b ? '' : fld('Barbero', 'lb-barb', '', { select: opts(activos.map(function(x){ return [x.id, x.nombre]; }), activos[0] ? activos[0].id : '') })) +
      fld('Día', 'lb-desde', '', { type: 'date', attrs: ' min="' + h + '"' }) +
      fld('Hasta <small>(si son varios días)</small>', 'lb-hasta', '', { type: 'date', attrs: ' min="' + h + '"', hint: 'Ej: vacaciones. Dejalo vacío si es un solo día.' }) +
      fld('Motivo <small>(opcional)</small>', 'lb-nota', '', { attrs: ' placeholder="Ej: turno médico, viaje"', hint: 'Lo ve solo la barbería, no los clientes.' }) +
      '</div><button class="btn btn-primary btn-sm" data-a="lb-marcar">' + ic('plus') + 'Marcar como libre</button></div>';
    if (choques.length) html += '<div class="card warn"><h2>⚠️ Turnos en días libres</h2><p class="muted" style="font-size:14px;margin-bottom:8px">Ya estaban reservados antes de marcar el día. Avisales y movelos o cancelalos.</p><div class="rows">' + choques.map(function(t){
      return '<div class="row"><div class="grow"><b>' + K.cap(K.DAYS[K.parse(t.fecha).getDay()]) + ' ' + K.short(t.fecha) + ' · ' + K.hm(t.hora) + '</b><small>' + esc(t.nombre || '') + ' · ' + esc(t.servicio_nombre || '') + (b ? '' : ' · con ' + esc(nombreCorto(barbero(t.barbero_id)))) + '</small></div>' +
        (t.telefono ? '<button class="btn btn-wa btn-xs" data-a="lb-wa" data-id="' + t.id + '">' + ic('wa') + 'Avisar</button>' : '') + '<button class="btn btn-ghost btn-xs" data-a="lb-mas" data-id="' + t.id + '">Mover</button></div>';
    }).join('') + '</div></div>';
    html += '<div class="card"><h2>Próximos días libres</h2><div class="rows">' + (lista.length ? lista.map(function(l){
      var n = choques.filter(function(t){ return t.fecha === l.fecha && t.barbero_id === l.barbero_id; }).length;
      return '<div class="row"><div class="grow"><b>' + K.cap(K.nice(l.fecha)) + '</b><small>' + (b ? '' : esc(barbero(l.barbero_id) ? barbero(l.barbero_id).nombre : '') + (l.nota ? ' · ' : '')) + (l.nota ? esc(l.nota) : '') + '</small>' +
        (n ? '<span class="chip bad" style="margin-top:5px">' + n + ' turno' + (n > 1 ? 's' : '') + ' para avisar</span>' : '') + '</div>' +
        '<button class="btn btn-ghost btn-xs" data-a="lb-del" data-b="' + l.barbero_id + '" data-f="' + l.fecha + '">Volver a habilitar</button></div>';
    }).join('') : '<div class="empty-s">No hay días libres marcados.</div>') + '</div></div>';
    if (ROL.barbero) html += '<div class="card"><h2>Mi cuenta</h2><p class="muted" style="font-size:14px;margin-bottom:10px">Entrás con ' + esc($('who').textContent) + '.</p><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-ghost btn-sm" data-a="pass">Cambiar mi contraseña</button><button class="btn btn-ghost btn-sm" data-a="salir">Cerrar sesión</button></div></div>';
    main.innerHTML = html;
    var porId = {}; choques.forEach(function(t){ porId[t.id] = t; });
    var val = function(n){ var el = main.querySelector('[name=' + n + ']'); return el ? el.value : ''; };
    main.onclick = async function(e){
      var x = e.target.closest('[data-a]'); if (!x) return;
      var a = x.dataset.a;
      try {
        if (a === 'lb-wa') menuWa(porId[x.dataset.id]);
        else if (a === 'lb-mas') masTurno(porId[x.dataset.id]);
        else if (a === 'pass') cambiarPass();
        else if (a === 'salir') salir();
        else if (a === 'lb-del') {
          if (!confirm('¿Habilitar de nuevo el ' + K.nice(x.dataset.f) + '? Vuelve a aparecer en el turnero.')) return;
          await q(sb.from('dias_libres').delete().eq('barbero_id', x.dataset.b).eq('fecha', x.dataset.f));
          toast('Día habilitado'); refrescar();
        }
        else if (a === 'lb-marcar') {
          var bid = b || val('lb-barb'), d0 = val('lb-desde'), d1 = val('lb-hasta') || d0, nota = val('lb-nota').trim() || null;
          if (!bid) throw new Error('Elegí el barbero');
          if (!d0) throw new Error('Elegí el día');
          if (d0 < h) throw new Error('Ese día ya pasó');
          if (d1 < d0) throw new Error('"Hasta" tiene que ser después del primer día');
          var rows = []; for (var f = d0; f <= d1 && rows.length < 62; f = K.addDays(f, 1)) rows.push({ barbero_id: bid, fecha: f, nota: nota });
          var ya = (await q(sb.from('turnos').select('fecha,hora,estado,pago_estado,creado,nombre').eq('barbero_id', bid).gte('fecha', d0).lte('fecha', d1))).filter(function(t){ return activo(t) && porAtender(t); });
          if (ya.length && !confirm((b && !ROL.como ? 'Tenés ' : nombreCorto(barbero(bid)) + ' tiene ') + ya.length + ' turno' + (ya.length > 1 ? 's' : '') + ' esos días (' + ya.slice(0, 3).map(function(t){ return t.nombre; }).join(', ') + (ya.length > 3 ? '…' : '') + '). Se marca igual y después les avisás. ¿Seguir?')) return;
          x.disabled = true;
          await q(sb.from('dias_libres').upsert(rows, { onConflict: 'barbero_id,fecha' }));
          toast(rows.length > 1 ? rows.length + ' días marcados como libres' : 'Día marcado como libre'); refrescar();
        }
      } catch(err){ x.disabled = false; fallo(err); }
    };
  };

  // =====================================================================
  //  AJUSTES
  // =====================================================================
  var DIAS = [[2, 'Martes'], [3, 'Miércoles'], [4, 'Jueves'], [5, 'Viernes'], [6, 'Sábado'], [0, 'Domingo'], [1, 'Lunes']];
  var PASOS = [[10, '10 min'], [15, '15 min'], [20, '20 min'], [30, '30 min'], [40, '40 min'], [45, '45 min'], [60, '1 hora']];
  function cfgTurnos(){ return D.config.turnos || {}; }
  function pasoDia(d){ var t = cfgTurnos(), p = t.pasos || {}; return +p[d] || +t.paso || 20; }
  function minTxt(m){ return +m === 60 ? '1 hora' : m + ' min'; }
  function blkHtml(b){ return '<div class="blk"><input type="time" step="300" value="' + tstr(b[0]) + '" aria-label="Desde"> a <input type="time" step="300" value="' + tstr(b[1]) + '" aria-label="Hasta"><button type="button" class="ib" data-blk="del" aria-label="Quitar franja">' + ic('close') + '</button></div>'; }
  function leerBloques(cont){
    var out = [];
    cont.querySelectorAll('.blk').forEach(function(b){
      var i = b.querySelectorAll('input'), a = tmin(i[0].value), z = tmin(i[1].value);
      if (isNaN(a) || isNaN(z)) throw new Error('Completá las horas de todas las franjas');
      if (z <= a) throw new Error('Cada franja tiene que terminar después de empezar (' + i[0].value + ' a ' + i[1].value + ')');
      out.push([a, z]);
    });
    return out.sort(function(x, y){ return x[0] - y[0]; });
  }
  function bloquesUI(cont){
    cont.addEventListener('click', function(e){
      var b = e.target.closest('[data-blk]'); if (!b) return;
      if (b.dataset.blk === 'del') b.closest('.blk').remove();
      if (b.dataset.blk === 'add') { var l = b.closest('.blocks'); b.insertAdjacentHTML('beforebegin', blkHtml(l.querySelector('.blk') ? [900, 1200] : [540, 720])); }
    });
  }
  V.ajustes = async function(){
    await cargarBase();
    var tchats = await q(sb.from('telegram_chats').select('*').order('creado'));
    var cfg = D.config, sg = cfg.sena_general || {}, tu = cfg.turnos || {}, ng = cfg.negocio || {};
    var esp = Object.keys(D.especiales).filter(function(f){ return f >= K.addDays(hoy(), -7); }).sort();
    var html = '<div class="vh"><div><h1>Ajustes</h1><p class="sub">Servicios, horarios, fechas especiales y reservas online.</p></div></div>';
    html += '<div class="card"><h2>Servicios <button class="btn btn-primary btn-xs" data-a="svc-nuevo">' + ic('plus') + 'Servicio</button></h2><div class="rows">' + D.servicios.map(function(s){
      return '<div class="row"' + (s.activo ? '' : ' style="opacity:.5"') + '>' + (s.foto_url ? '<img src="' + esc(s.foto_url) + '" alt="" style="width:54px;height:54px;object-fit:contain;border-radius:10px;background:#000">' : '') +
        '<div class="grow"><b>' + esc(s.nombre) + '</b><small>' + s.duracion + ' min · ' + precioSvcTxt(s) + (s.cuenta_fidelidad ? ' · suma sello' : ' · no suma sello') + (s.activo ? '' : ' · oculto') + '</small></div>' +
        '<button class="btn btn-ghost btn-xs" data-a="svc" data-id="' + s.id + '">Editar</button></div>';
    }).join('') + '</div></div>';
    html += '<div class="card"><h2>Horario de todas las semanas <button class="btn btn-primary btn-xs" data-a="hor-guardar">Guardar horario</button></h2><p class="muted" style="font-size:14px;margin-bottom:4px">En cada día elegís en qué horario se atiende y cada cuánto empieza un turno.</p><div id="hor">' + DIAS.map(function(d){
      var bl = D.horarios.filter(function(h){ return h.dia === d[0]; }).map(function(h){ return [h.desde, h.hasta]; });
      return '<div class="daysched" data-dia="' + d[0] + '"><div class="dh"><b>' + d[1] + '</b><label class="paso">Turnos cada <select class="dinput" data-paso aria-label="Turnos del ' + d[1].toLowerCase() + ' cada">' + opts(PASOS, pasoDia(d[0])) + '</select></label></div><div class="blocks">' + bl.map(blkHtml).join('') + '<button type="button" class="linkbtn" data-blk="add" style="align-self:flex-start">+ Agregar franja' + (bl.length ? '' : ' (hoy cerrado)') + '</button></div></div>';
    }).join('') + '</div></div>';
    html += '<div class="card"><h2>Fechas especiales <button class="btn btn-primary btn-xs" data-a="fe-nueva">' + ic('plus') + 'Fecha</button></h2><p class="muted" style="font-size:14px;margin-bottom:8px">Feriados, fiestas, días con otro horario o que se reservan con seña por transferencia.</p><div class="rows">' +
      (esp.length ? esp.map(function(f){
        var fe = D.especiales[f], b = K.blocks(f);
        return '<div class="row"' + (f < hoy() ? ' style="opacity:.5"' : '') + '><div class="grow"><b>' + K.cap(K.nice(f)) + '</b><small>' + (fe.cerrado ? 'Cerrado' : (fe.bloques && fe.bloques.length ? '' : 'Horario normal: ') + (b.map(function(x){ return K.hm(x[0]) + ' a ' + K.hm(x[1]); }).join(' y ') || 'cerrado') + (b.length ? ' · turnos cada ' + minTxt(K.paso(f)) : '')) + (fe.nota ? ' · ' + esc(fe.nota) : '') + '</small>' +
          (fe.requiere_pago ? '<span class="chip blue" style="margin-top:5px">Seña ' + (fe.sena_tipo === 'monto' ? money(fe.sena_valor) : (+fe.sena_valor) + '%') + ' por transferencia</span>' : '') + '</div>' +
          '<button class="btn btn-ghost btn-xs" data-a="fe" data-f="' + f + '">Editar</button></div>';
      }).join('') : '<div class="empty-s">No hay fechas especiales cargadas.</div>') + '</div></div>';
    var VENCE = [[0, 'Nunca'], [30, 'Al mes'], [60, 'A los 2 meses'], [90, 'A los 3 meses'], [120, 'A los 4 meses'], [180, 'A los 6 meses']];
    html += '<div class="card" id="club"><h2>Club Kairo <button class="btn btn-primary btn-xs" data-a="club-guardar">Guardar</button></h2>' +
      '<p class="muted" style="font-size:14px;margin-bottom:12px">La tarjeta de sellos de los clientes: suman uno por cada servicio que "suma sello" y uno extra por cada amigo que traen.</p><div class="fgrid">' +
      fld('Sellos para completar la tarjeta', 'club-n', meta(), { type: 'number', attrs: ' min="2" max="20"' }) +
      fld('Premio al completarla', 'club-premio', premio(), { attrs: ' maxlength="60" placeholder="Ej: Corte gratis"', hint: 'Ej: Corte gratis, Corte + barba gratis, 50% en el próximo corte.' }) +
      fld('Los sellos vencen', 'club-vence', '', { select: opts(VENCE, venceDias()), hint: 'Cada sello dura ese tiempo desde la visita. Si no completa la tarjeta a tiempo, los sellos viejos se pierden.' }) + '</div>' +
      '<div class="field"><label>Premios en el camino <small>(opcional)</small></label><div id="club-hitos" class="blocks">' + hitos().map(hitoHtml).join('') +
      '<button type="button" class="linkbtn" data-a="h-add" style="align-self:flex-start">+ Agregar un premio en el camino</button></div><span class="hint">Ej: a los 3 sellos, una bebida o un producto de regalo. Le avisa el panel al cobrar y se ve en la tarjeta del cliente.</span></div>' +
      '<div class="info" id="club-prev" style="margin:4px 0 0"></div></div>';
    html += '<div class="grid2"><div class="card"><h2>Reservas online</h2>' +
      fld('Se puede reservar con hasta (días)', 'dias', tu.dias_adelante || 45, { type: 'number', attrs: ' min="1" max="120"' }) +
      fld('Alias o CVU para la seña', 'tr-alias', (cfg.transferencia || {}).alias || '', { attrs: ' maxlength="60" autocomplete="off" placeholder="Ej: kairo.barberia"', hint: 'Lo ve el cliente cuando reserva un día con seña. Revisalo bien: ahí te transfieren.' }) +
      fld('Titular de la cuenta', 'tr-titular', (cfg.transferencia || {}).titular || '', { attrs: ' maxlength="60" autocomplete="off"', hint: 'Para que confirmen a quién le transfieren.' }) +
      fld('Tiempo para mandar la seña', 'minpago', '', { select: opts([15, 20, 30, 60, 120, 180, 360, 720, 1440].concat(minPago()).filter(function(x, i, l){ return l.indexOf(x) === i; }).sort(function(x, y){ return x - y; }).map(function(x){ return [x, minutosTxt(x)]; }), minPago()), hint: 'Si en ese tiempo no avisa que transfirió, el horario se libera. Si avisa, queda guardado hasta que lo verifiques.' }) +
      chk('Pedir seña en TODAS las reservas', 'sg', sg.activa) + '<div class="fgrid">' + fld('Seña', 'sgtipo', '', { select: opts([['pct', 'Porcentaje'], ['monto', 'Monto fijo']], sg.tipo || 'pct') }) + fld('Valor', 'sgvalor', sg.valor || 50, { type: 'number', attrs: ' min="0"' }) + '</div>' +
      fld('Regalo de cumpleaños', 'regalo', (D.config.cumpleanos || {}).regalo || '', { attrs: ' placeholder="Ej: un corte gratis, 20% de descuento"', hint: 'Se ve en la reserva, en la tarjeta del cliente y en el saludo. Vacío = solo saludo.' }) +
      '<button class="btn btn-primary btn-sm" data-a="cfg-guardar">Guardar</button></div>' +
      '<div class="card"><h2>Datos de la barbería</h2>' + fld('WhatsApp de la barbería', 'wa', ng.whatsapp || K.CFG.whatsapp, { type: 'tel', hint: 'Con 549 adelante, ej. 5493329664453.' }) +
      fld('Dirección', 'dir', ng.direccion || K.CFG.direccion) + fld('Ciudad', 'ciu', ng.ciudad || K.CFG.ciudad) + fld('Instagram (sin @)', 'ig', ng.instagram || K.CFG.instagram) +
      '<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-primary btn-sm" data-a="neg-guardar">Guardar</button><button class="btn btn-ghost btn-sm" data-a="pass">Cambiar mi contraseña</button><button class="btn btn-ghost btn-sm" data-a="salir">Cerrar sesión</button></div></div></div>';
    html += '<div class="card"><h2>Avisos por Telegram</h2><p class="muted" style="font-size:14px">' + (tchats.length ? tchats.length + ' Telegram conectado' + (tchats.length > 1 ? 's' : '') + '. ' : '') + 'Ahora se maneja desde <a href="#mensajes" style="text-decoration:underline">Mensajes</a>: conectar, elegir qué recibe cada uno, mensajes al equipo y recordatorios.</p></div>';
    main.innerHTML = html;
    bloquesUI($('hor'));
    function leerClub(){
      var val = function(n){ return main.querySelector('[name=' + n + ']').value; };
      var n = parseInt(val('club-n'), 10), hs = [];
      $('club-hitos').querySelectorAll('.hito').forEach(function(h){ var s = parseInt(h.querySelector('[data-h=s]').value, 10), p = h.querySelector('[data-h=p]').value.trim(); if (s || p) hs.push({ sellos: s, premio: p }); });
      return { cortes: n, premio: val('club-premio').trim() || 'Corte gratis', vence_dias: +val('club-vence') || 0, hitos: hs };
    }
    function prevClub(){
      var c = leerClub(), v = VENCE.filter(function(x){ return x[0] === c.vence_dias; })[0];
      $('club-prev').innerHTML = '<b>Así lo ve el cliente:</b> cada ' + (c.cortes || '?') + ' sellos, ' + esc(c.premio.toLowerCase()) +
        c.hitos.filter(function(h){ return h.sellos && h.premio; }).sort(function(a, b){ return a.sellos - b.sellos; }).map(function(h){ return ' · a los ' + h.sellos + ', ' + esc(h.premio.toLowerCase()); }).join('') +
        (c.vence_dias ? ' · los sellos vencen ' + esc(v ? v[1].toLowerCase() : c.vence_dias + ' días') : ' · los sellos no vencen') + '.';
    }
    prevClub();
    $('club').addEventListener('input', prevClub); $('club').addEventListener('change', prevClub);
    main.onchange = async function(e){
      var c = e.target.dataset.tgb; if (c == null) return;
      try { await q(sb.from('telegram_chats').update({ barbero_id: e.target.value || null }).eq('chat_id', c)); toast('Guardado'); } catch(x){ fallo(x); }
    };
    var val = function(n){ var el = main.querySelector('[name=' + n + ']'); return el.type === 'checkbox' ? el.checked : el.value; };
    main.onclick = async function(e){
      if (e.target.closest('[data-blk]')) return;
      var b = e.target.closest('[data-a]'); if (!b) return;
      var a = b.dataset.a;
      try {
        if (a === 'svc' || a === 'svc-nuevo') editarServicio(a === 'svc' ? servicio(b.dataset.id) : null);
        else if (a === 'h-add') { b.insertAdjacentHTML('beforebegin', hitoHtml({ sellos: Math.max(1, Math.floor(meta() / 2)), premio: '' })); prevClub(); }
        else if (a === 'h-del') { b.closest('.hito').remove(); prevClub(); }
        else if (a === 'club-guardar') {
          var cc = leerClub();
          if (!(cc.cortes >= 2 && cc.cortes <= 20)) throw new Error('La tarjeta tiene que tener entre 2 y 20 sellos');
          cc.hitos.forEach(function(h){
            if (!h.premio) throw new Error('Escribí el premio de los ' + h.sellos + ' sellos');
            if (!(h.sellos >= 1 && h.sellos < cc.cortes)) throw new Error('Los premios en el camino tienen que ser antes de los ' + cc.cortes + ' sellos');
          });
          cc.hitos.sort(function(x, y){ return x.sellos - y.sellos; });
          await q(sb.from('config').upsert({ clave: 'fidelidad', valor: Object.assign({}, cfgClub(), cc) }));
          toast('Club Kairo guardado'); await cargarBase(); refrescar();
        }
        else if (a === 'fe' || a === 'fe-nueva') editarFecha(a === 'fe' ? b.dataset.f : null);
        else if (a === 'hor-guardar') {
          var rows = [], pasos = {};
          $('hor').querySelectorAll('.daysched').forEach(function(ds){
            pasos[ds.dataset.dia] = +ds.querySelector('[data-paso]').value;
            leerBloques(ds).forEach(function(x){ rows.push({ dia: +ds.dataset.dia, desde: x[0], hasta: x[1] }); });
          });
          b.disabled = true;
          await q(sb.from('horarios').delete().gte('id', 0));
          if (rows.length) await q(sb.from('horarios').insert(rows));
          await q(sb.from('config').upsert({ clave: 'turnos', valor: Object.assign({}, cfgTurnos(), { pasos: pasos }) }));
          toast('Horario guardado'); refrescar();
        }
        else if (a === 'cfg-guardar') {
          var dias = parseInt(val('dias'), 10), mp = parseInt(val('minpago'), 10);
          await q(sb.from('config').upsert([
            { clave: 'turnos', valor: Object.assign({}, cfgTurnos(), { dias_adelante: Math.min(120, Math.max(1, dias || 45)), minutos_pago: Math.min(1440, Math.max(5, mp || 20)) }) },
            { clave: 'transferencia', valor: { alias: val('tr-alias').trim(), titular: val('tr-titular').trim() } },
            { clave: 'sena_general', valor: { activa: val('sg'), tipo: val('sgtipo'), valor: num(val('sgvalor')) } },
            { clave: 'cumpleanos', valor: { activo: !!val('regalo').trim(), regalo: val('regalo').trim() } }]));
          toast('Guardado'); refrescar();
        }
        else if (a === 'neg-guardar') {
          var wa = K.digits(val('wa')); if (wa.length < 10) throw new Error('Revisá el WhatsApp');
          await q(sb.from('config').upsert({ clave: 'negocio', valor: Object.assign({}, D.config.negocio || {}, { whatsapp: wa, direccion: val('dir').trim(), ciudad: val('ciu').trim(), instagram: val('ig').trim().replace(/^@/, '') }) }));
          toast('Guardado'); refrescar();
        }
        else if (a === 'tg-conectar') conectarTelegram();
        else if (a === 'tg-prueba') { var r = await apiPanel('prueba'); toast(r.enviados ? 'Mensaje enviado a ' + r.enviados + ' Telegram' : 'No se pudo enviar', !r.enviados); }
        else if (a === 'tg-borrar') { if (!confirm('¿Desconectar este Telegram? Deja de recibir avisos.')) return; await q(sb.from('telegram_chats').delete().eq('chat_id', b.dataset.id)); toast('Desconectado'); refrescar(); }
        else if (a === 'pass') cambiarPass();
        else if (a === 'salir') salir();
      } catch(x){ b.disabled = false; fallo(x); }
    };
  };
  function hitoHtml(h){ return '<div class="blk hito">A los <input type="number" data-h="s" min="1" max="19" value="' + (+h.sellos || '') + '" aria-label="Sellos" style="width:74px"> sellos: <input type="text" data-h="p" value="' + esc(h.premio || '') + '" placeholder="Ej: bebida de regalo" aria-label="Premio" maxlength="60" style="flex:1;min-width:160px"><button type="button" class="ib" data-a="h-del" aria-label="Quitar">' + ic('close') + '</button></div>'; }
  function editarServicio(s){
    var d = s || { activo: true, cuenta_fidelidad: true, duracion: 40, precio: 0, orden: D.servicios.length + 1 }, foto = d.foto_url || null;
    modal({ title: s ? 'Editar servicio' : 'Nuevo servicio', body:
      '<div style="display:flex;align-items:center;gap:14px;margin-bottom:16px"><div id="es-img" style="width:76px;height:76px;border-radius:14px;background:#000;display:grid;place-items:center;overflow:hidden">' + (foto ? '<img src="' + esc(foto) + '" alt="" style="width:100%;height:100%;object-fit:contain">' : '') + '</div>' +
      '<label class="btn btn-ghost btn-sm" style="cursor:pointer">' + ic('camera') + 'Foto de referencia<input type="file" accept="image/*" id="es-file" hidden></label></div>' +
      '<div class="fgrid">' + fld('Nombre', 'nombre', d.nombre, { full: true }) + fld('Descripción', 'descripcion', d.descripcion, { area: true, full: true }) +
      fld('Duración', 'duracion', '', { select: opts([10, 15, 20, 30, 40, 45, 60, 75, 80, 90, 120, 150, 180].map(function(x){ return [x, x + ' min']; }), d.duracion) }) +
      fld('Precio por transferencia', 'precio', d.precio, { type: 'number', attrs: ' min="0" step="100"', hint: 'La seña se calcula sobre este precio.' }) +
      fld('Precio en efectivo', 'precio_efectivo', d.precio_efectivo == null ? '' : d.precio_efectivo, { type: 'number', attrs: ' min="0" step="100" placeholder="Igual"', hint: 'Dejalo vacío si es el mismo precio.' }) +
      fld('Orden', 'orden', d.orden, { type: 'number', attrs: ' min="0"' }) + '</div>' +
      chk('Suma sello en el Club Kairo', 'fid', d.cuenta_fidelidad) + chk('Se puede reservar (visible en la web)', 'activo', d.activo),
      onOpen: function(m){
        m.$('#es-file').onchange = async function(){
          var f = this.files[0]; if (!f) return;
          try { foto = await subirFoto(f, 'servicios'); m.$('#es-img').innerHTML = '<img src="' + esc(foto) + '" alt="" style="width:100%;height:100%;object-fit:cover">'; } catch(e){ fallo(e); }
        };
      },
      onOk: async function(w){
        var v = function(n){ return w.querySelector('[name=' + n + ']'); };
        var row = { nombre: v('nombre').value.trim(), descripcion: v('descripcion').value.trim() || null, duracion: +v('duracion').value, precio: num(v('precio').value), orden: parseInt(v('orden').value, 10) || 0, cuenta_fidelidad: v('fid').checked, activo: v('activo').checked, foto_url: foto };
        if (!row.nombre) throw new Error('Escribí el nombre');
        var ef = v('precio_efectivo').value.trim();
        row.precio_efectivo = ef === '' ? null : num(ef);
        if (row.precio_efectivo != null && row.precio_efectivo > row.precio) throw new Error('El precio en efectivo no puede ser mayor que el de transferencia');
        if (row.precio_efectivo === row.precio) row.precio_efectivo = null;
        if (s) await q(sb.from('servicios').update(row).eq('id', s.id)); else await q(sb.from('servicios').insert(row));
        toast('Servicio guardado'); refrescar();
      } });
  }
  function editarFecha(f){
    var fe = f ? D.especiales[f] : { cerrado: false, bloques: null, requiere_pago: false, sena_tipo: 'pct', sena_valor: 50 };
    var modo = fe.cerrado ? 'cerrado' : (fe.bloques && fe.bloques.length ? 'especial' : 'normal');
    var pf = cfgTurnos().pasos_fecha || {};
    var pasoOpts = function(fx){ return [['', fx ? 'Como todos los ' + K.DAYS[K.parse(fx).getDay()].replace(/([^s])$/, '$1s') + ' (' + minTxt(pasoDia(K.parse(fx).getDay())) + ')' : 'Como ese día de la semana']].concat(PASOS); };
    // guarda el intervalo de la fecha en config.turnos.pasos_fecha (y limpia las fechas pasadas)
    var guardarPaso = async function(fecha, paso){
      var t = cfgTurnos(), nuevo = {}, h = hoy();
      Object.keys(t.pasos_fecha || {}).forEach(function(k){ if (k >= h && k !== fecha) nuevo[k] = t.pasos_fecha[k]; });
      if (paso) nuevo[fecha] = paso;
      if (JSON.stringify(nuevo) === JSON.stringify(t.pasos_fecha || {})) return;
      await q(sb.from('config').upsert({ clave: 'turnos', valor: Object.assign({}, t, { pasos_fecha: nuevo }) }));
    };
    modal({ title: f ? K.cap(K.nice(f)) : 'Nueva fecha especial', body:
      (f ? '' : fld('Fecha', 'fecha', '', { type: 'date' })) +
      fld('Ese día', 'modo', '', { select: opts([['cerrado', 'No se trabaja (cerrado)'], ['especial', 'Se trabaja con otro horario'], ['normal', 'Horario de siempre']], modo) }) +
      '<div id="fe-blq" class="field"' + (modo === 'especial' ? '' : ' hidden') + '><label>Horario de ese día</label><div class="blocks">' + (fe.bloques && fe.bloques.length ? fe.bloques : [[480, 1200]]).map(blkHtml).join('') + '<button type="button" class="linkbtn" data-blk="add" style="align-self:flex-start">+ Agregar franja</button></div></div>' +
      '<div id="fe-paso"' + (modo === 'cerrado' ? ' hidden' : '') + '>' + fld('Turnos cada', 'paso', '', { select: opts(pasoOpts(f), pf[f] || ''), hint: 'Ej: en las fiestas, turnos cada 30 min aunque los demás días sean cada 40.' }) + '</div>' +
      '<div id="fe-pago"' + (modo === 'cerrado' ? ' hidden' : '') + '>' + chk('Se reserva con seña por transferencia', 'pago', fe.requiere_pago) +
      '<div class="fgrid">' + fld('Seña', 'stipo', '', { select: opts([['pct', 'Porcentaje del servicio'], ['monto', 'Monto fijo']], fe.sena_tipo) }) + fld('Valor', 'svalor', fe.sena_valor, { type: 'number', attrs: ' min="0"', hint: 'Ej: 50 (%) o 5000 ($). El resto se paga en el local.' }) + '</div></div>' +
      fld('Nota (se ve en la web)', 'nota', fe.nota, { attrs: ' placeholder="Ej: Fiestas: 8 a 20 h"' }) +
      (f ? '<p style="margin-top:6px"><button type="button" class="linkbtn" id="fe-del" style="color:var(--red)">Borrar esta fecha especial</button></p>' : ''),
      onOpen: function(m){
        bloquesUI(m.$('#fe-blq'));
        m.$('[name=modo]').onchange = function(){ m.$('#fe-blq').hidden = this.value !== 'especial'; m.$('#fe-pago').hidden = this.value === 'cerrado'; m.$('#fe-paso').hidden = this.value === 'cerrado'; };
        var fi = m.$('[name=fecha]'); if (fi) fi.onchange = function(){ var p = m.$('[name=paso]'), v = p.value; p.innerHTML = opts(pasoOpts(this.value || null), v); };
        var d = m.$('#fe-del'); if (d) d.onclick = async function(){ if (!confirm('¿Borrar la fecha especial? Ese día vuelve al horario de siempre.')) return; try { await q(sb.from('fechas_especiales').delete().eq('fecha', f)); await guardarPaso(f, 0); m.close(); toast('Borrada'); refrescar(); } catch(e){ fallo(e); } };
      },
      onOk: async function(w){
        var v = function(n){ return w.querySelector('[name=' + n + ']'); };
        var fecha = f || v('fecha').value; if (!fecha) throw new Error('Elegí la fecha');
        var md = v('modo').value;
        var row = { fecha: fecha, cerrado: md === 'cerrado', bloques: md === 'especial' ? leerBloques(w.querySelector('#fe-blq')) : null,
          requiere_pago: md !== 'cerrado' && v('pago').checked, sena_tipo: v('stipo').value, sena_valor: num(v('svalor').value), nota: v('nota').value.trim() || null };
        if (md === 'especial' && !row.bloques.length) throw new Error('Agregá al menos una franja horaria');
        if (row.requiere_pago && !(row.sena_valor > 0)) throw new Error('Escribí el valor de la seña');
        await q(sb.from('fechas_especiales').upsert(row));
        await guardarPaso(fecha, md === 'cerrado' ? 0 : +v('paso').value || 0);
        toast('Fecha guardada'); refrescar();
      } });
  }
  async function apiPanel(accion, extra){
    var s = (await sb.auth.getSession()).data.session;
    var r = await fetch('/api/telegram', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (s ? s.access_token : '') }, body: JSON.stringify(Object.assign({ accion: accion }, extra || {})) });
    var j = await r.json().catch(function(){ return {}; });
    if (j.error === 'sin_token') throw new Error('sin_token');
    if (!r.ok || j.error) throw new Error(j.error || 'No se pudo conectar con el servidor');
    return j;
  }
  async function conectarTelegram(){
    try {
      var codigo = Array.from(crypto.getRandomValues(new Uint8Array(8))).map(function(x){ return ('0' + x.toString(16)).slice(-2); }).join('');
      await q(sb.from('ajustes_privados').upsert({ clave: 'telegram_codigo', valor: { codigo: codigo } }));
      var bot = (await apiPanel('bot')).bot, link = 'https://t.me/' + bot + '?start=' + codigo;
      modal({ title: 'Conectar Telegram', ok: 'Ya toqué Iniciar', noFocus: true, body:
        '<ol style="padding-left:20px;display:grid;gap:10px;margin-bottom:16px;color:var(--muted)"><li>En el celu que va a recibir los avisos, abrí este link (o escaneá el QR con la cámara).</li><li>En Telegram tocá <b style="color:var(--ink)">Iniciar</b>.</li><li>Volvé acá y tocá <b style="color:var(--ink)">Ya toqué Iniciar</b>.</li></ol>' +
        '<div class="qrbox">' + qrSvg(link) + '</div><p style="text-align:center;margin:14px 0"><a class="btn btn-ghost btn-sm" href="' + link + '" target="_blank" rel="noopener">Abrir @' + esc(bot) + '</a></p>',
        onOk: async function(){
          var r = await apiPanel('vincular');
          if (!r.vinculados.length) throw new Error('Todavía no llegó el "Iniciar". Esperá unos segundos y probá de nuevo.');
          toast('Conectado: ' + r.vinculados.join(', ')); refrescar();
        } });
    } catch(e){
      if (e.message !== 'sin_token') return fallo(e);
      modal({ title: 'Falta crear el bot', ok: false, body: '<p class="muted">Para los avisos por Telegram hay que crear el bot de Kairo una sola vez y cargar su token en Vercel (variable <b>TELEGRAM_BOT_TOKEN</b>). Pedíselo a Potenciapp.</p>' });
    }
  }
  function cambiarPass(){
    modal({ title: 'Cambiar contraseña', body: fld('Contraseña nueva', 'p', '', { type: 'password', attrs: ' minlength="8" autocomplete="new-password"', hint: 'Mínimo 8 caracteres.' }),
      onOk: async function(w){ var p = w.querySelector('[name=p]').value; if (p.length < 8) throw new Error('Mínimo 8 caracteres'); await q(sb.auth.updateUser({ password: p })); toast('Contraseña cambiada'); } });
  }
  async function salir(){ await sb.auth.signOut(); location.hash = ''; location.reload(); }
  $('logout').onclick = salir;

  // =====================================================================
  //  INGRESO
  // =====================================================================
  function verLogin(){ $('boot').hidden = true; $('app').hidden = true; $('login').hidden = false; $('login-form').hidden = false; $('pass-form').hidden = true; }
  function verPass(){ $('boot').hidden = true; $('app').hidden = true; $('login').hidden = false; $('login-form').hidden = true; $('pass-form').hidden = false; setTimeout(function(){ $('p-new').focus(); }, 50); }
  var arrancado = false;
  async function entrar(sesion){
    if (arrancado) return;
    var admin = await q(sb.rpc('es_admin')), mb = null;
    if (!admin) { try { mb = await q(sb.rpc('mi_barbero')); } catch(e){} }
    if (!admin && !mb) {
      verLogin(); $('login-err').textContent = 'El usuario ' + sesion.user.email + ' no tiene permiso para el panel. Pedile a Potenciapp que lo habilite.'; $('login-err').hidden = false;
      await sb.auth.signOut(); return;
    }
    if (sesion.user.user_metadata && sesion.user.user_metadata.cambiar_pass) return verPass();
    ROL.admin = !!admin; ROL.barbero = admin ? null : mb;
    arrancado = true;
    $('who').textContent = sesion.user.email;
    await cargarBase();
    $('login').hidden = true; $('boot').hidden = true; $('app').hidden = false;
    ir();
    iniciarNovedades();
  }
  var olvido = false;
  $('login-forgot').onclick = function(){
    olvido = !olvido;
    $('l-pass-f').hidden = olvido; $('login-go').textContent = olvido ? 'Mandarme el link' : 'Ingresar';
    $('login-sub').textContent = olvido ? 'Te mandamos un mail con un link para elegir una contraseña nueva.' : 'Ingresá con tu mail y contraseña.';
    this.textContent = olvido ? 'Volver' : 'Olvidé mi contraseña'; $('login-err').hidden = true;
  };
  $('login-form').onsubmit = async function(e){
    e.preventDefault();
    var mail = $('l-mail').value.trim(), err = $('login-err'), b = $('login-go'); err.hidden = true;
    if (!mail) return;
    b.disabled = true;
    try {
      if (olvido) {
        await q(sb.auth.resetPasswordForEmail(mail, { redirectTo: location.origin + '/panel/' }));
        err.style.color = 'var(--green)'; err.textContent = 'Listo: revisá tu mail (y el spam).'; err.hidden = false;
      } else {
        var r = await sb.auth.signInWithPassword({ email: mail, password: $('l-pass').value });
        if (r.error) throw new Error(/invalid/i.test(r.error.message) ? 'Mail o contraseña incorrectos.' : r.error.message);
        await entrar(r.data.session);
      }
    } catch(x){ err.style.color = ''; err.textContent = x.message; err.hidden = false; }
    b.disabled = false;
  };
  $('pass-form').onsubmit = async function(e){
    e.preventDefault();
    var p = $('p-new').value, err = $('pass-err'); err.hidden = true;
    if (p.length < 8) { err.textContent = 'Mínimo 8 caracteres.'; err.hidden = false; return; }
    try {
      await q(sb.auth.updateUser({ password: p, data: { cambiar_pass: false } }));
      history.replaceState(null, '', '/panel/');
      var s = (await sb.auth.getSession()).data.session; await entrar(s);
      toast('Contraseña guardada');
    } catch(x){ err.textContent = x.message; err.hidden = false; }
  };

  sb.auth.onAuthStateChange(function(ev){ if (ev === 'PASSWORD_RECOVERY') verPass(); });
  (async function(){
    try {
      if (/error_description=/.test(location.hash)) {
        verLogin(); var m = decodeURIComponent((/error_description=([^&]+)/.exec(location.hash) || [])[1] || '').replace(/\+/g, ' ');
        $('login-err').textContent = 'El link ya no sirve (' + m + '). Pedí uno nuevo con "Olvidé mi contraseña".'; $('login-err').hidden = false;
        history.replaceState(null, '', '/panel/'); return;
      }
      var s = (await sb.auth.getSession()).data.session;
      if (s && (urlTipo === 'invite' || urlTipo === 'recovery')) return verPass();
      if (s) { if (/access_token=/.test(location.hash)) history.replaceState(null, '', '/panel/'); return await entrar(s); }
      verLogin();
    } catch(e){ verLogin(); fallo(e); }
  })();
})();
