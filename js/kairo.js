/* Kairo Studio Barbería · datos del negocio y conexión con la base (Supabase).
   La web pública solo lee servicios, barberos, horarios y fechas especiales, y reserva
   con la función segura "reservar" de la base. Nada de datos de clientes pasa por acá. */
(function(){
  var K = window.KAIRO = {};

  K.SB_URL = 'https://hecmwnyfrsrqayzjzpje.supabase.co';
  K.SB_KEY = 'sb_publishable_ny7b96xFF5iHmKKAtz-rvw_v6ukcbpF';   // clave pública (es segura en el navegador)

  K.CFG = {
    nombre: 'Kairo Studio Barbería',
    whatsapp: '5493329664453',
    direccion: 'Av. San Martín 1846',
    ciudad: 'Baradero',
    instagram: 'morri.barber'
  };

  // ---------- utilidades ----------
  var MONTHS = K.MONTHS = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
  var DAYS = K.DAYS = ['domingo','lunes','martes','miércoles','jueves','viernes','sábado'];
  function pad(n){ return (n < 10 ? '0' : '') + n; }
  K.pad = pad;
  K.iso = function(d){ return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
  K.parse = function(s){ var p = String(s).slice(0, 10).split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); };
  K.addDays = function(s, n){ var d = K.parse(s); d.setDate(d.getDate() + n); return K.iso(d); };
  K.hm = function(m){ return Math.floor(m / 60) + ':' + pad(m % 60); };
  K.nice = function(s){ var d = K.parse(s); return DAYS[d.getDay()] + ' ' + d.getDate() + ' de ' + MONTHS[d.getMonth()]; };
  K.short = function(s){ var d = K.parse(s); return d.getDate() + '/' + (d.getMonth() + 1); };
  K.cap = function(s){ s = String(s || ''); return s.charAt(0).toUpperCase() + s.slice(1); };
  K.money = function(n){ n = Math.round(+n || 0); return (n < 0 ? '−$' : '$') + Math.abs(n).toLocaleString('es-AR'); };
  // Precio en efectivo (si es distinto del de transferencia / tarjeta). null = mismo precio.
  K.efectivo = function(s){ return s && s.precio_efectivo != null && s.precio_efectivo !== '' && +s.precio_efectivo < +s.precio ? +s.precio_efectivo : null; };
  K.esc = function(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  K.digits = function(s){ return String(s || '').replace(/\D/g, ''); };
  K.telWa = function(t){ var d = K.digits(t); if (!d) return ''; if (d.indexOf('54') === 0) return d; d = d.replace(/^0/, '').replace(/^(\d{2,4})15/, '$1'); return '549' + d; };
  K.waLink = function(text, to){ return 'https://wa.me/' + (to || K.CFG.whatsapp) + (text ? '?text=' + encodeURIComponent(text) : ''); };
  K.waShow = function(){ var d = K.CFG.whatsapp.replace(/^549/, ''); return d.slice(0, 4) + ' ' + d.slice(4); };
  K.maps = function(){ return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(K.CFG.direccion + ', ' + K.CFG.ciudad + ', Buenos Aires'); };
  // Hora de Argentina, aunque el celular tenga otra zona
  K.now = function(){
    var p = {}; new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
      .formatToParts(new Date()).forEach(function(x){ p[x.type] = x.value; });
    return { ds: p.year + '-' + p.month + '-' + p.day, min: (+p.hour % 24) * 60 + (+p.minute) };
  };
  K.dayLabel = function(ds){
    var diff = Math.round((K.parse(ds) - K.parse(K.now().ds)) / 864e5);
    if (diff === 0) return 'hoy';
    if (diff === 1) return 'mañana';
    return K.nice(ds);
  };
  K.initials = function(n){ return String(n || '').split(' ').filter(Boolean).slice(0, 2).map(function(w){ return w[0]; }).join('').toUpperCase(); };

  // ---------- conexión ----------
  function req(path, opts){
    opts = opts || {};
    var h = { apikey: K.SB_KEY, 'Content-Type': 'application/json' };
    return fetch(K.SB_URL + '/rest/v1/' + path, { method: opts.method || 'GET', headers: h, body: opts.body ? JSON.stringify(opts.body) : undefined })
      .then(function(r){
        return r.text().then(function(t){
          var j = null; try { j = t ? JSON.parse(t) : null; } catch(e){}
          if (!r.ok) throw new Error((j && (j.message || j.hint)) || 'No pudimos conectarnos. Probá de nuevo en un momento.');
          return j;
        });
      });
  }
  K.get = function(path){ return req(path); };
  K.rpc = function(fn, args){ return req('rpc/' + fn, { method: 'POST', body: args || {} }); };

  // Carga todo lo que necesita la web (una sola vez por página)
  var loading = null;
  K.load = function(){
    if (loading) return loading;
    var hoy = K.now().ds;
    loading = Promise.all([
      K.get('config?select=clave,valor'),
      K.get('barberos?select=id,nombre,apodo,foto_url,orden&activo=eq.true&order=orden.asc'),
      K.get('servicios?select=id,nombre,descripcion,duracion,precio,precio_efectivo,foto_url,orden&activo=eq.true&order=orden.asc')
        .catch(function(){ return K.get('servicios?select=id,nombre,descripcion,duracion,precio,foto_url,orden&activo=eq.true&order=orden.asc'); }),
      K.get('horarios?select=dia,desde,hasta&order=dia.asc,desde.asc'),
      K.get('fechas_especiales?select=*&fecha=gte.' + hoy + '&order=fecha.asc'),
      K.get('dias_libres?select=barbero_id,fecha&fecha=gte.' + hoy).catch(function(){ return []; })
    ]).then(function(r){
      var cfg = {}; (r[0] || []).forEach(function(c){ cfg[c.clave] = c.valor; });
      if (cfg.negocio) Object.keys(cfg.negocio).forEach(function(k){ if (cfg.negocio[k]) K.CFG[k] = cfg.negocio[k]; });
      K.config = cfg;
      K.STEP = (cfg.turnos && +cfg.turnos.paso) || 20;
      K.DIAS_ADELANTE = (cfg.turnos && +cfg.turnos.dias_adelante) || 45;
      K.barberos = r[1] || []; K.servicios = r[2] || [];
      K.HOURS = {}; (r[3] || []).forEach(function(h){ (K.HOURS[h.dia] = K.HOURS[h.dia] || []).push([h.desde, h.hasta]); });
      K.especiales = {}; (r[4] || []).forEach(function(f){ K.especiales[f.fecha] = f; });
      K.setLibres(r[5]);
      return K;
    });
    return loading;
  };

  // Turnos tomados entre dos fechas (sin datos personales)
  K.agenda = function(desde, hasta){
    return K.rpc('agenda_publica', { desde: desde, hasta: hasta }).then(function(rows){
      var by = {}; (rows || []).forEach(function(t){ (by[t.fecha] = by[t.fecha] || []).push(t); });
      return by;
    });
  };

  // ---------- horarios ----------
  K.blocks = function(ds){
    var fe = K.especiales && K.especiales[ds];
    if (fe) { if (fe.cerrado) return []; if (fe.bloques && fe.bloques.length) return fe.bloques; }
    return (K.HOURS && K.HOURS[K.parse(ds).getDay()]) || [];
  };
  // Cada cuántos minutos empiezan los turnos: por fecha especial, por día de la semana o el general.
  K.paso = function(ds){
    var t = (K.config && K.config.turnos) || {}, pf = t.pasos_fecha || {}, pd = t.pasos || {};
    return +pf[ds] || +pd[K.parse(ds).getDay()] || K.STEP || 20;
  };
  // Días que un barbero no trabaja: { '2026-12-23': [barbero_id, …] }
  K.setLibres = function(rows){ K.libres = {}; (rows || []).forEach(function(l){ (K.libres[l.fecha] = K.libres[l.fecha] || []).push(l.barbero_id); }); };
  K.libre = function(ds, barberoId){ return !!(K.libres && K.libres[ds] && K.libres[ds].indexOf(barberoId) > -1); };
  K.isOpenDay = function(ds){ return K.blocks(ds).length > 0; };
  K.especial = function(ds){ return (K.especiales && K.especiales[ds]) || null; };
  K.requierePago = function(ds){
    var fe = K.especial(ds), sg = K.config && K.config.sena_general;
    if (fe && fe.requiere_pago) return { tipo: fe.sena_tipo, valor: +fe.sena_valor };
    if (sg && sg.activa) return { tipo: sg.tipo || 'pct', valor: +sg.valor || 50 };
    return null;
  };
  K.sena = function(ds, precio){
    var r = K.requierePago(ds); if (!r) return 0;
    return r.tipo === 'monto' ? Math.min(r.valor, precio) : Math.round(precio * r.valor / 100);
  };

  // Horarios libres de un día para un servicio. barberoId null = cualquiera.
  // Devuelve [{ t: minutos, libres: [ids de barberos libres] }]
  K.slots = function(ds, dur, barberoId, tomados){
    var n = K.now(), out = [], step = K.paso(ds);
    var barbs = (K.barberos || []).filter(function(b){ return (!barberoId || b.id === barberoId) && !K.libre(ds, b.id); });
    tomados = tomados || [];
    K.blocks(ds).forEach(function(bl){
      for (var t = bl[0]; t + dur <= bl[1]; t += step) {
        if (ds === n.ds && t <= n.min + 10) continue;
        var libres = barbs.filter(function(b){
          return !tomados.some(function(x){ return x.barbero_id === b.id && x.hora < t + dur && x.hora + x.duracion > t; });
        }).map(function(b){ return b.id; });
        if (libres.length) out.push({ t: t, libres: libres });
      }
    });
    return out;
  };

  K.openStatus = function(){
    var n = K.now(), bl = K.blocks(n.ds);
    for (var i = 0; i < bl.length; i++) {
      if (n.min >= bl[i][0] && n.min < bl[i][1]) return { open: true, text: 'Abierto ahora', sub: 'hasta las ' + K.hm(bl[i][1]) };
      if (n.min < bl[i][0]) return { open: false, text: 'Cerrado ahora', sub: 'abrimos hoy a las ' + K.hm(bl[i][0]) };
    }
    for (var d = 1; d < 15; d++) {
      var ds = K.addDays(n.ds, d), b2 = K.blocks(ds);
      if (b2.length) return { open: false, text: 'Cerrado ahora', sub: 'abrimos ' + (d === 1 ? 'mañana' : K.DAYS[K.parse(ds).getDay()]) + ' a las ' + K.hm(b2[0][0]) };
    }
    return { open: false, text: 'Cerrado', sub: '' };
  };

  K.foto = function(url){ return url ? (/^https?:/.test(url) ? url : url) : ''; };
})();
