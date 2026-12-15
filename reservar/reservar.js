/* Reservar: asistente de un paso por pantalla.
   Barbero → Servicio → Día → Horario → Tus datos → (seña por transferencia si el día la pide) → Listo. */
(function(){
  var K = window.KAIRO, $ = function(id){ return document.getElementById(id); };
  var ICON = '/img/icons.svg#';
  var view = $('view'), qs = new URLSearchParams(location.search);
  var S = { barbero: undefined, servicio: null, fecha: null, hora: null, mes: null, presetServicio: qs.get('servicio'), presetFecha: qs.get('fecha') };
  var STEPS = ['barbero', 'servicio', 'dia', 'hora', 'datos'];
  var TITLES = { barbero: 'Barbero', servicio: 'Servicio', dia: 'Día', hora: 'Horario', datos: 'Tus datos' };
  var cur = 0, agenda = {}, saltarBarbero = false;

  function ic(n){ return '<svg aria-hidden="true"><use href="' + ICON + n + '"/></svg>'; }
  function svc(){ return K.servicios.filter(function(s){ return s.id === S.servicio; })[0]; }
  function barb(id){ return K.barberos.filter(function(b){ return b.id === id; })[0]; }
  function avatar(b){ return '<span class="av">' + (b.foto_url ? '<img src="' + K.esc(b.foto_url) + '" alt="">' : K.initials(b.nombre)) + '</span>'; }
  function nombreBarbero(b){ return b ? b.nombre + (b.apodo ? ' “' + b.apodo + '”' : '') : 'El que esté libre'; }

  // ---------- navegación ----------
  function go(i, back){
    cur = i;
    if (!back) history.pushState({ i: i }, '', location.pathname + location.search);
    render(back);
  }
  window.addEventListener('popstate', function(e){
    if (e.state && typeof e.state.i === 'number') { cur = e.state.i; render(true); }
  });
  function next(){
    var i = cur + 1;
    if (STEPS[i] === 'servicio' && S.presetServicio && svc()) { S.presetServicio = null; i++; }
    go(i);
  }
  $('back').addEventListener('click', function(){ history.back(); });

  function chips(){
    var c = [];
    if (cur > 0 && S.barbero !== undefined && !saltarBarbero) c.push(ic('user') + '<b>' + K.esc(S.barbero ? barb(S.barbero).nombre : 'El que esté libre') + '</b>');
    if (cur > 1 && svc()) c.push(ic('scissors') + '<b>' + K.esc(svc().nombre) + '</b>');
    if (cur > 2 && S.fecha) c.push(ic('calendar') + '<b>' + K.cap(K.nice(S.fecha)) + '</b>');
    if (cur > 3 && S.hora != null) c.push(ic('clock') + '<b>' + K.hm(S.hora) + ' h</b>');
    return c.length ? '<div class="wz-chips">' + c.map(function(x){ return '<span>' + x + '</span>'; }).join('') + '</div>' : '';
  }

  function render(back){
    var step = STEPS[cur], first = saltarBarbero ? 1 : 0, total = STEPS.length - first;
    $('back').hidden = cur <= first;
    $('count').textContent = 'Paso ' + (cur - first + 1) + ' de ' + total + ' · ' + TITLES[step];
    $('prog').style.width = ((cur - first + 1) / (total + 1) * 100) + '%';
    var html = '<div class="wz-step' + (back ? ' back' : '') + '">' + R[step]() + '</div>';
    view.innerHTML = html;
    if (A[step]) A[step]();
    window.scrollTo(0, 0);
  }

  // ---------- pasos ----------
  var R = {}, A = {};

  R.barbero = function(){
    return '<h1>¿Con quién te <span class="out">cortás?</span></h1><p class="lead">Elegí tu barbero o dejá que te toque el primero que esté libre.</p>' +
      '<div class="opts two">' + K.barberos.map(function(b){
        return '<button type="button" class="opt' + (S.barbero === b.id ? ' sel' : '') + '" data-b="' + b.id + '">' + avatar(b) +
          '<span class="tx"><b>' + K.esc(b.nombre) + '</b>' + (b.apodo ? '<small>“' + K.esc(b.apodo) + '”</small>' : '') + '</span></button>';
      }).join('') +
      '<button type="button" class="opt' + (S.barbero === null ? ' sel' : '') + '" data-b="" style="grid-column:1/-1;flex-direction:row;text-align:left;padding:16px 20px 16px 16px"><span class="av any" style="width:64px;height:64px">' + ic('people') + '</span><span class="tx"><b>El que esté libre</b><small>Ves más horarios disponibles.</small></span>' + ic('chev').replace('<svg', '<svg class="chev"') + '</button></div>';
  };
  A.barbero = function(){
    view.querySelectorAll('[data-b]').forEach(function(b){
      b.addEventListener('click', function(){ S.barbero = b.dataset.b || null; S.hora = null; next(); });
    });
  };

  R.servicio = function(){
    return chips() + '<h1>¿Qué te <span class="out">hacés?</span></h1><p class="lead">Precio y duración a la vista. Se abona en el local.</p>' +
      '<div class="opts">' + K.servicios.map(function(s){
        return '<button type="button" class="opt' + (S.servicio === s.id ? ' sel' : '') + '" data-s="' + s.id + '">' +
          (s.foto_url ? '<img class="ill" src="' + K.esc(s.foto_url) + '" alt="">' : '') +
          '<span class="tx"><b>' + K.esc(s.nombre) + '</b><small>' + K.esc(s.descripcion || '') + '</small></span>' +
          '<span class="pr"><strong>' + K.money(K.efectivo(s) != null ? K.efectivo(s) : s.precio) + '</strong>' + (K.efectivo(s) != null ? '<em class="ef">efectivo · ' + K.money(s.precio) + ' transf.</em>' : '') + '<em>' + s.duracion + ' min</em></span></button>';
      }).join('') + '</div>';
  };
  A.servicio = function(){
    view.querySelectorAll('[data-s]').forEach(function(b){
      b.addEventListener('click', function(){ S.servicio = b.dataset.s; S.hora = null; next(); });
    });
  };

  function diaInfo(ds){
    var hoy = K.now().ds, lim = K.addDays(hoy, K.DIAS_ADELANTE);
    if (ds < hoy || ds > lim || !K.isOpenDay(ds) || (S.barbero && K.libre(ds, S.barbero))) return { off: true };
    var n = K.slots(ds, svc().duracion, S.barbero, agenda[ds]).length;
    return { off: !n, full: !n, few: n > 0 && n <= 3, pay: !!K.requierePago(ds) };
  }
  R.dia = function(){
    var hayPago = false, hoy = K.now().ds;
    for (var i = 0; i <= K.DIAS_ADELANTE; i++) if (K.requierePago(K.addDays(hoy, i))) { hayPago = true; break; }
    return chips() + '<h1>¿Qué <span class="out">día?</span></h1><p class="lead">Los días tachados ya no tienen lugar para este servicio.</p>' +
      '<div class="cal"><div class="cal-head"><button type="button" class="cal-nav prev" id="cal-prev" aria-label="Mes anterior">' + ic('chev') + '</button>' +
      '<strong id="cal-title" aria-live="polite"></strong><button type="button" class="cal-nav" id="cal-next" aria-label="Mes siguiente">' + ic('chev') + '</button></div>' +
      '<div class="cal-dow" aria-hidden="true"><span>Lu</span><span>Ma</span><span>Mi</span><span>Ju</span><span>Vi</span><span>Sá</span><span>Do</span></div>' +
      '<div class="cal-days" id="cal-days"></div>' +
      '<div class="cal-legend"><span><i style="background:var(--amber)"></i>Últimos horarios</span>' + (hayPago ? '<span><i style="background:#53BDEB"></i>Con seña por transferencia</span>' : '') + '</div></div>';
  };
  A.dia = function(){
    var hoy = K.parse(K.now().ds);
    if (!S.mes) { var base = S.fecha ? K.parse(S.fecha) : hoy; S.mes = new Date(base.getFullYear(), base.getMonth(), 1); }
    function draw(){
      var m = S.mes, y = m.getFullYear(), mo = m.getMonth();
      $('cal-title').textContent = K.MONTHS[mo] + ' ' + y;
      var lim = K.parse(K.addDays(K.now().ds, K.DIAS_ADELANTE));
      $('cal-prev').disabled = y === hoy.getFullYear() && mo === hoy.getMonth();
      $('cal-next').disabled = new Date(y, mo + 1, 1) > lim;
      var lead = (new Date(y, mo, 1).getDay() + 6) % 7, days = new Date(y, mo + 1, 0).getDate(), h = '';
      for (var i = 0; i < lead; i++) h += '<span class="blank"></span>';
      for (var d = 1; d <= days; d++) {
        var ds = K.iso(new Date(y, mo, d)), inf = diaInfo(ds), cls = [];
        if (S.fecha === ds) cls.push('sel'); if (inf.full) cls.push('full'); if (inf.few) cls.push('few'); if (inf.pay && !inf.off) cls.push('pay');
        h += '<button type="button" class="' + cls.join(' ') + '" data-d="' + ds + '"' + (inf.off ? ' disabled' : '') + ' aria-label="' + K.nice(ds) + (inf.full ? ', sin lugar' : '') + '">' + d + '</button>';
      }
      $('cal-days').innerHTML = h;
    }
    $('cal-prev').addEventListener('click', function(){ S.mes = new Date(S.mes.getFullYear(), S.mes.getMonth() - 1, 1); draw(); });
    $('cal-next').addEventListener('click', function(){ S.mes = new Date(S.mes.getFullYear(), S.mes.getMonth() + 1, 1); draw(); });
    $('cal-days').addEventListener('click', function(e){
      var b = e.target.closest('button[data-d]'); if (!b) return;
      if (S.fecha !== b.dataset.d) S.hora = null;
      S.fecha = b.dataset.d; next();
    });
    draw();
  };

  R.hora = function(){
    return chips() + '<h1>¿A qué <span class="out">hora?</span></h1><p class="lead">' + K.cap(K.nice(S.fecha)) + '. Solo ves los horarios libres.</p><div id="slots"><div class="cal-load"><div class="spin"></div>Buscando horarios…</div></div>';
  };
  A.hora = function(){
    var ds = S.fecha;
    K.agenda(ds, ds).then(function(by){ agenda[ds] = by[ds] || []; pintar(); }).catch(pintar);
    function pintar(){
      var sl = K.slots(ds, svc().duracion, S.barbero, agenda[ds]);
      if (!sl.length) { $('slots').innerHTML = '<div class="empty"><b>Se ocuparon todos los horarios de este día.</b>Volvé y elegí otro día.</div>'; return; }
      var am = sl.filter(function(x){ return x.t < 780; }), pm = sl.filter(function(x){ return x.t >= 780; });
      function g(t, l){ return l.length ? '<div class="slot-g"><h3>' + t + '</h3><div class="slots">' + l.map(function(x){ return '<button type="button" data-t="' + x.t + '"' + (S.hora === x.t ? ' class="sel"' : '') + '>' + K.hm(x.t) + '</button>'; }).join('') + '</div></div>' : ''; }
      $('slots').innerHTML = g('Mañana', am) + g('Tarde', pm);
      $('slots').addEventListener('click', function(e){
        var b = e.target.closest('button[data-t]'); if (!b) return;
        S.hora = +b.dataset.t; next();
      });
    }
  };

  function regalo(){ var c = K.config && K.config.cumpleanos; return c && c.activo !== false && c.regalo ? c.regalo : ''; }
  function dtoEf(t){ // descuento por pagar en efectivo, según el servicio de la web
    var s = K.servicios.filter(function(x){ return x.nombre === t.servicio; })[0];
    return s && K.efectivo(s) != null ? +s.precio - K.efectivo(s) : 0;
  }
  function guardado(){ try { return JSON.parse(localStorage.getItem('kairo:cliente')) || {}; } catch(e){ return {}; } }
  R.datos = function(){
    var s = svc(), g = guardado(), sena = K.sena(S.fecha, +s.precio), b = S.barbero ? barb(S.barbero) : null;
    return chips() + '<h1>Tus <span class="out">datos.</span></h1><p class="lead">Con tu DNI sumás sellos en tu tarjeta del Club Kairo: cada ' + (((K.config.fidelidad || {}).cortes) || 6) + ' cortes, ' + K.esc(String((K.config.fidelidad || {}).premio || 'uno de regalo').toLowerCase()) + '.</p>' +
      '<form id="f" novalidate>' +
      '<div class="field"><label for="f-dni">DNI</label><input id="f-dni" inputmode="numeric" autocomplete="off" maxlength="11" placeholder="Ej: 38123456" value="' + K.esc(g.dni || '') + '" required></div>' +
      '<div class="field"><label for="f-nom">Nombre y apellido</label><input id="f-nom" autocomplete="name" placeholder="Ej: Tomás García" value="' + K.esc(g.nombre || '') + '" required></div>' +
      '<div class="field"><label for="f-tel">Tu WhatsApp</label><input id="f-tel" type="tel" inputmode="tel" autocomplete="tel" placeholder="Ej: 3329 123456" value="' + K.esc(g.tel || '') + '" required><span class="hint">Con código de área, sin 0 ni 15.</span></div>' +
      '<div class="field"><label for="f-nac">Fecha de nacimiento <small>(opcional)</small></label><input id="f-nac" type="date" max="' + K.addDays(K.now().ds, -365 * 3) + '" min="1920-01-01" value="' + K.esc(g.nac || '') + '"><span class="hint">' + (regalo() ? 'En tu cumple te regalamos ' + K.esc(regalo()) + '.' : 'Para saludarte en tu cumple.') + '</span></div>' +
      '<div class="field"><label for="f-nota">¿Algo para aclarar? <small>(opcional)</small></label><textarea id="f-nota" maxlength="300" placeholder="Ej: traigo foto del corte que quiero"></textarea></div>' +
      '<div class="sum"><dl>' +
        '<div><dt>Barbero</dt><dd>' + K.esc(nombreBarbero(b)) + '</dd></div>' +
        '<div><dt>Servicio</dt><dd>' + K.esc(s.nombre) + ' · ' + s.duracion + ' min</dd></div>' +
        '<div><dt>Día y hora</dt><dd>' + K.cap(K.nice(S.fecha)) + ', ' + K.hm(S.hora) + ' h</dd></div>' +
        (sena ? '<div><dt>Seña ahora</dt><dd>' + K.money(sena) + '</dd></div>' : '') +
        (K.efectivo(s) != null ? '<div class="tot"><dt>' + (sena ? 'Resta en efectivo' : 'En efectivo') + '</dt><dd>' + K.money(K.efectivo(s) - sena) + '</dd></div>' +
          '<div><dt>' + (sena ? 'Resta por transferencia' : 'Transferencia o tarjeta') + '</dt><dd>' + K.money(s.precio - sena) + '</dd></div>'
        : (sena ? '<div><dt>En el local</dt><dd>' + K.money(s.precio - sena) + '</dd></div>' : '') + '<div class="tot"><dt>Total</dt><dd>' + K.money(s.precio) + '</dd></div>') + '</dl></div>' +
      (sena ? '<div class="pay-note">' + ic('card') + '<span>Este día se reserva con una <b>seña de ' + K.money(sena) + '</b> por transferencia. Al confirmar te mostramos los datos y tenés ' + plazo() + ' para hacerla; si no, el horario se libera.</span></div>' : '') +
      '<p class="form-err" id="f-err" hidden></p>' +
      '<button class="btn btn-primary btn-block" type="submit" id="f-go">' + (sena ? 'Reservar y ver datos para la seña' : 'Confirmar turno') + ' ' + ic('arrow') + '</button>' +
      '<p class="legal">Tus datos se usan solo para tu turno y tu tarjeta del Club Kairo.</p></form>';
  };
  A.datos = function(){
    var f = $('f');
    f.addEventListener('submit', function(e){
      e.preventDefault();
      var nac = $('f-nac').value || null, dni = K.digits($('f-dni').value), nom = $('f-nom').value.trim().replace(/\s+/g, ' '), tel = K.digits($('f-tel').value), ok = true;
      [['f-dni', dni.length >= 7 && dni.length <= 8, 'Revisá el DNI: 7 u 8 números.'],
       ['f-nom', nom.length >= 3 && nom.indexOf(' ') > 0, 'Escribí tu nombre y apellido.'],
       ['f-tel', tel.length >= 10 && tel.length <= 13, 'Revisá el número: código de área y número, ej. 3329 123456.']].forEach(function(c){
        var fl = $(c[0]).closest('.field'), m = fl.querySelector('.msg');
        if (m) m.remove();
        fl.classList.toggle('err', !c[1]);
        if (!c[1]) { ok = false; fl.insertAdjacentHTML('beforeend', '<span class="msg">' + c[2] + '</span>'); }
      });
      if (!ok) { var first = f.querySelector('.err input'); if (first) first.focus(); return; }
      try { localStorage.setItem('kairo:cliente', JSON.stringify({ dni: dni, nombre: nom, tel: tel, nac: nac })); } catch(x){}
      $('f-go').disabled = true; $('f-err').hidden = true;
      cover('Reservando tu turno…', 'Estamos guardando tu horario en la agenda de Kairo.');
      K.rpc('reservar', { p_barbero: S.barbero || null, p_servicio: S.servicio, p_fecha: S.fecha, p_hora: S.hora,
        p_dni: dni, p_nombre: nom, p_telefono: tel, p_nota: $('f-nota').value.trim() || null, p_nacimiento: nac })
      .then(function(r){
        if (r.requiere_pago) { uncover(); return listo(Object.assign({ estado: 'pendiente_pago', pago_estado: 'pendiente', nombre: nom }, r)); }
        avisar(r.id);
        uncover(); listo(Object.assign({ estado: 'reservado', pago_estado: 'no_requiere', nombre: nom }, r));
      })
      .catch(function(err){
        uncover(); $('f-go').disabled = false;
        $('f-err').textContent = err.message; $('f-err').hidden = false;
      });
    });
  };

  // Aviso a la barbería por Telegram (si no está configurado, no hace nada)
  function avisar(id){ try { fetch('/api/aviso', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ turno: id }), keepalive: true }).catch(function(){}); } catch(e){} }

  // ---------- pago ----------
  function cover(t, p){ uncover(); document.body.insertAdjacentHTML('beforeend', '<div class="cover" id="cover" role="status"><div><div class="spin"></div><strong>' + t + '</strong><p>' + (p || '') + '</p></div></div>'); }
  function uncover(){ var c = $('cover'); if (c) c.remove(); }
  function plazo(){ var m = (K.config && K.config.turnos && +K.config.turnos.minutos_pago) || 20; return m < 60 ? m + ' minutos' : m % 60 ? (m / 60).toFixed(1).replace('.', ',') + ' horas' : m === 60 ? '1 hora' : m / 60 + ' horas'; }
  function datosTransf(){ var c = (K.config && K.config.transferencia) || {}; return { alias: String(c.alias || '').trim(), titular: String(c.titular || '').trim() }; }
  function msgTurno(t){ return '• ' + t.servicio + ' con ' + t.barbero + '\n• ' + K.cap(K.nice(t.fecha)) + ' a las ' + K.hm(t.hora) + ' h\n• A nombre de ' + t.nombre; }
  // Avisa que transfirió: el turno deja de vencer y Ramiro lo verifica
  function transferi(t){
    cover('Registrando tu aviso…', 'Acordate de adjuntar el comprobante en el chat de WhatsApp.');
    return fetch('/api/transferencia', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ turno: t.id }), keepalive: true })
      .then(function(r){ return r.json().then(function(j){ if (!r.ok || !j.ok) throw new Error(j.error || 'No pudimos registrar tu aviso.'); }); })
      .then(function(){ return K.rpc('turno_publico', { p_id: t.id }); })
      .then(function(n){ uncover(); listo(n || t); })
      .catch(function(e){ uncover(); listo(t, e.message || 'No pudimos registrar tu aviso. Probá de nuevo.'); });
  }
  function copiar(txt, b){
    var ok = function(){ var a = b.textContent; b.textContent = 'Copiado ✓'; setTimeout(function(){ b.textContent = a; }, 1800); };
    var viejo = function(){ var i = document.createElement('textarea'); i.value = txt; i.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(i); i.select(); try { if (document.execCommand('copy')) ok(); } catch(e){} i.remove(); };
    if (navigator.clipboard) navigator.clipboard.writeText(txt).then(ok, viejo); else viejo();
  }

  // ---------- confirmación ----------
  function listo(t, errPago){
    $('back').hidden = true; $('count').textContent = ''; $('prog').style.width = '100%';
    history.replaceState({ fin: true }, '', '/reservar/?turno=' + t.id);
    var aprobado = t.pago_estado === 'aprobado', canc = t.estado === 'cancelado';
    var pend = !canc && t.requiere_pago && !aprobado && t.estado === 'pendiente_pago', venc = pend && t.vencido;
    var verif = !canc && t.requiere_pago && !aprobado && t.estado === 'reservado';   // avisó que transfirió, falta que Ramiro lo vea
    var nom = String(t.nombre || '').split(' ')[0], tr = datosTransf();
    var icono = venc || canc ? '<div class="ok bad">' + ic('close') + '</div>' : pend || verif ? '<div class="ok wait">' + ic('clock') + '</div>' : '<div class="ok">' + ic('check') + '</div>';
    var titulo = canc ? 'Este turno está <span class="out">cancelado.</span>' : venc ? 'La reserva <span class="out">venció.</span>' : pend ? 'Falta la <span class="out">seña.</span>' :
      verif ? 'Estamos verificando <span class="out">tu seña.</span>' : '¡Listo' + (nom ? ', ' + K.esc(nom) : '') + '! <span class="out">Te esperamos.</span>';
    var lead = canc ? 'Si querés otro horario, podés reservar de nuevo o escribirnos por WhatsApp.' :
      venc ? 'Se pasó el plazo de ' + plazo() + ' para la seña. Si ya habías transferido, tocá “Ya transferí” y mandanos el comprobante.' :
      pend ? 'Transferí <b>' + K.money(t.sena) + '</b> dentro de los próximos ' + plazo() + ' y tocá “Ya transferí” para que no se libere tu horario.' :
      verif ? 'Tu horario está guardado. Si todavía no mandaste el comprobante, hacelo por WhatsApp: cuando veamos la transferencia, te confirmamos.' :
      'Tu turno quedó reservado' + (aprobado ? ' y la seña, pagada' : '') + '. Si no podés venir, avisanos por WhatsApp así liberamos el horario para otro.';
    var msg = 'Hola! Vengo de la web de Kairo Studio Barbería. Reservé un turno:\n' + msgTurno(t) + (aprobado ? '\n• Seña pagada: ' + K.money(t.sena) : '');
    var msgComp = 'Hola! Vengo de la web de Kairo Studio Barbería. Ya transferí la seña de ' + K.money(t.sena) + ' de mi turno:\n' + msgTurno(t) + '\nAcá va el comprobante:';
    var msgAlias = 'Hola! Vengo de la web de Kairo Studio Barbería. Reservé un turno y quiero transferir la seña de ' + K.money(t.sena) + ':\n' + msgTurno(t) + '\n¿Me pasás el alias?';
    var caja = !pend || venc ? '' : tr.alias ?
      '<div class="sum transf"><dl><div><dt>Alias o CVU</dt><dd><b id="tr-alias">' + K.esc(tr.alias) + '</b> <button type="button" class="copy" data-copy="' + K.esc(tr.alias) + '">Copiar</button></dd></div>' +
        (tr.titular ? '<div><dt>A nombre de</dt><dd>' + K.esc(tr.titular) + '</dd></div>' : '') +
        '<div class="tot"><dt>Seña a transferir</dt><dd>' + K.money(t.sena) + '</dd></div></dl></div>' :
      '<div class="pay-note" style="max-width:520px;margin-inline:auto;text-align:left">' + ic('wa') + '<span>Pedinos el alias por WhatsApp y transferí <b>' + K.money(t.sena) + '</b> para confirmar tu turno.</span></div>';
    var gcal = 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=' + encodeURIComponent('Turno en Kairo Studio Barbería') +
      '&dates=' + gdate(t.fecha, t.hora) + '/' + gdate(t.fecha, t.hora + t.duracion) + '&ctz=America/Argentina/Buenos_Aires' +
      '&details=' + encodeURIComponent(t.servicio + ' con ' + t.barbero) + '&location=' + encodeURIComponent(K.CFG.direccion + ', ' + K.CFG.ciudad);
    var comp = '<a class="btn btn-wa" id="ya-transf" href="' + K.waLink(msgComp) + '" target="_blank" rel="noopener">' + ic('wa') + (verif ? 'Mandar el comprobante' : 'Ya transferí: mandar comprobante') + '</a>';
    var botones = canc ? '<a class="btn btn-primary" href="/reservar/">Reservar de nuevo ' + ic('arrow') + '</a>' :
      venc ? comp + '<a class="btn btn-ghost" href="/reservar/">Reservar de nuevo</a>' :
      pend ? (tr.alias ? '' : '<a class="btn btn-primary" href="' + K.waLink(msgAlias) + '" target="_blank" rel="noopener">' + ic('wa') + 'Pedir el alias</a>') + comp :
      verif ? comp :
      '<a class="btn btn-wa" href="' + K.waLink(msg) + '" target="_blank" rel="noopener">' + ic('wa') + 'Avisar a Kairo por WhatsApp</a>' +
      '<a class="btn btn-ghost" href="' + gcal + '" target="_blank" rel="noopener">' + ic('calendar') + 'Agendar en mi calendario</a>';
    view.innerHTML = '<div class="wz-step done">' + icono + '<h1>' + titulo + '</h1><p class="lead">' + lead + '</p>' + (errPago ? '<p class="form-err" role="alert" style="max-width:520px;margin:0 auto 18px">' + K.esc(errPago) + '</p>' : '') + caja +
      '<div class="sum"><dl>' +
        '<div><dt>Día</dt><dd>' + K.cap(K.nice(t.fecha)) + '</dd></div>' +
        '<div><dt>Hora</dt><dd>' + K.hm(t.hora) + ' h</dd></div>' +
        '<div><dt>Barbero</dt><dd>' + K.esc(t.barbero || '') + '</dd></div>' +
        '<div><dt>Servicio</dt><dd>' + K.esc(t.servicio || '') + '</dd></div>' +
        '<div><dt>Dónde</dt><dd>' + K.esc(K.CFG.direccion) + '</dd></div>' +
        (aprobado || pend || verif ? '<div><dt>' + (aprobado ? 'Seña pagada' : verif ? 'Seña (a verificar)' : 'Seña') + '</dt><dd>' + K.money(t.sena) + '</dd></div><div class="tot"><dt>Resta en el local</dt><dd>' + K.money(t.precio - t.sena) + '</dd></div>' :
          '<div class="tot"><dt>' + (canc ? 'Total' : 'Se abona en el local') + '</dt><dd>' + K.money(t.precio) + '</dd></div>') +
        (dtoEf(t) && !canc ? '<div><dt>' + (t.requiere_pago ? 'Pagando el resto en efectivo' : 'Pagando en efectivo') + '</dt><dd>' + K.money(t.precio - (aprobado || pend || verif ? t.sena : 0) - dtoEf(t)) + '</dd></div>' : '') +
      '</dl></div><div class="ctas">' + botones +
      '<a class="btn btn-ghost" href="/">Volver al inicio</a></div></div>';
    var yt = $('ya-transf'); if (yt && pend) yt.addEventListener('click', function(){ transferi(t); });   // el link abre WhatsApp y acá queda registrado
    view.querySelectorAll('[data-copy]').forEach(function(b){ b.addEventListener('click', function(){ copiar(b.dataset.copy, b); }); });
    window.scrollTo(0, 0);
  }
  function gdate(ds, m){ return ds.replace(/-/g, '') + 'T' + K.pad(Math.floor(m / 60)) + K.pad(m % 60) + '00'; }

  // Link a un turno: /reservar/?turno=<id> (payment_id: pagos viejos de Mercado Pago)
  function verTurno(id){
    view.innerHTML = '<div class="cal-load"><div class="spin"></div>Verificando tu turno…</div>';
    var pid = qs.get('payment_id') || qs.get('collection_id');
    var verif = pid && pid !== 'null' ? fetch('/api/verificar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ turno: id, pago: pid }) }).catch(function(){}) : Promise.resolve();
    return verif.then(function(){ return K.rpc('turno_publico', { p_id: id }); }).then(function(t){
      if (!t) throw new Error('No encontramos ese turno.');
      listo(t);
    });
  }

  // ---------- inicio ----------
  K.load().then(function(){
    if (qs.get('turno')) return verTurno(qs.get('turno'));
    if (!K.servicios.length || !K.barberos.length) throw new Error('Todavía no hay turnos online disponibles.');
    if (S.presetServicio && K.servicios.some(function(s){ return s.id === S.presetServicio; })) S.servicio = S.presetServicio; else S.presetServicio = null;
    if (S.presetFecha) { S.mes = new Date(K.parse(S.presetFecha).getFullYear(), K.parse(S.presetFecha).getMonth(), 1); }
    if (K.barberos.length === 1) { S.barbero = K.barberos[0].id; saltarBarbero = true; cur = 1; if (S.servicio) { S.presetServicio = null; cur = 2; } }
    var hoy = K.now().ds;
    return K.agenda(hoy, K.addDays(hoy, K.DIAS_ADELANTE)).then(function(by){
      agenda = by;
      history.replaceState({ i: cur }, '', location.pathname + location.search);
      render();
    });
  }).catch(function(e){
    view.innerHTML = '<div class="empty"><b>' + K.esc(e.message) + '</b>Escribinos por WhatsApp y te damos un turno.<div class="ctas" style="justify-content:center;margin-top:18px"><a class="btn btn-wa" href="' +
      K.waLink('Hola! Vengo de la web de Kairo Studio Barbería y quiero sacar un turno.') + '" target="_blank" rel="noopener">' + ic('wa') + 'Escribinos</a></div></div>';
  });
})();
