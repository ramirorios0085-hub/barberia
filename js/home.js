/* Inicio: completa servicios, horarios, estado y próximo turno con los datos reales de la base. */
(function(){
  // Links de invitación / recuperación de contraseña de Supabase: van al panel
  if (/(access_token|error_description)=/.test(location.hash)) { location.replace('/panel/' + location.hash); return; }
  var K = window.KAIRO, $ = function(id){ return document.getElementById(id); };

  // Tarjeta de ejemplo del Club Kairo
  function stamps(n, meta){
    var h = '';
    for (var i = 0; i < meta; i++) h += '<i class="' + (i < n ? 'on' : '') + '">' + (i < n ? '<svg aria-hidden="true"><use href="/img/icons.svg#check"/></svg>' : i + 1) + '</i>';
    return h + '<i class="gift"><svg aria-hidden="true"><use href="/img/icons.svg#scissors"/></svg><small>Gratis</small></i>';
  }
  $('cc-stamps').innerHTML = stamps(4, 6);

  var hi = 'Hola! Vengo de la web de Kairo Studio Barbería y quería consultar…';
  function links(){
    document.querySelectorAll('.js-wa').forEach(function(a){ a.href = K.waLink(hi); });
    document.querySelectorAll('.js-wa-num').forEach(function(s){ s.textContent = K.waShow(); });
    $('maps-link').href = K.maps();
  }
  links();

  K.load().then(function(){
    links();
    var meta = (K.config.fidelidad && +K.config.fidelidad.cortes) || 6;
    $('club-n').textContent = meta;
    var fid = K.config.fidelidad || {}, prem = String(fid.premio || '').trim();
    if (prem && !/^corte gratis$/i.test(prem)) {
      $('club-premio').textContent = 'te llevás ' + prem.toLowerCase();
      $('club-h').innerHTML = 'Cada ' + meta + ' cortes, <span class="out">' + K.esc(prem.toLowerCase()) + '.</span>';
    } else $('club-h').innerHTML = 'Cada ' + meta + ' cortes, <span class="out">uno de regalo.</span>';
    var hs = (fid.hitos || []).filter(function(h){ return +h.sellos > 0 && +h.sellos < meta && h.premio; }).sort(function(a, b){ return a.sellos - b.sellos; });
    $('club-extra').textContent = (hs.length ? ' Y en el camino: ' + hs.map(function(h){ return 'a los ' + h.sellos + ', ' + String(h.premio).toLowerCase(); }).join(' · ') + '.' : '') +
      (+fid.vence_dias ? ' Cada sello dura ' + Math.round(fid.vence_dias / 30) + (Math.round(fid.vence_dias / 30) === 1 ? ' mes' : ' meses') + '.' : '');
    $('cc-stamps').innerHTML = stamps(Math.min(4, meta - 2), meta);
    document.querySelector('.cc-foot span:last-child b').textContent = (meta - Math.min(4, meta - 2)) + ' cortes';

    // Servicios
    if (K.servicios.length) {
      $('svc-grid').innerHTML = K.servicios.map(function(s, i){
        return '<a class="svc reveal' + (i % 3 ? ' d' + (i % 3) : '') + '" href="/reservar/?servicio=' + s.id + '">' +
          (s.foto_url ? '<img class="svc-img" src="' + K.esc(s.foto_url) + '" alt="" width="720" height="720" loading="lazy">' : '') +
          '<h3>' + K.esc(s.nombre) + '</h3><p>' + K.esc(s.descripcion || '') + '</p>' +
          '<div class="foot"><span class="price"><small>' + s.duracion + ' min</small>' + (K.efectivo(s) != null ? K.money(K.efectivo(s)) + '<em class="ef">efectivo · ' + K.money(s.precio) + ' transferencia</em>' : K.money(s.precio)) + '</span><span class="go" aria-hidden="true"><svg><use href="/img/icons.svg#arrow"/></svg></span></div></a>';
      }).join('');
      $('svc-grid').classList.toggle('n2', K.servicios.length === 2);
      $('svc-grid').classList.toggle('n4', K.servicios.length >= 4);
      if (window.KREVEAL) window.KREVEAL();
    }

    // Horarios agrupados por días con el mismo horario
    var order = [2, 3, 4, 5, 6, 0, 1], NAMES = ['Domingo','Lunes','Martes','Miércoles','Jueves','Viernes','Sábado'], today = K.parse(K.now().ds).getDay();
    var groups = [];
    order.forEach(function(d){
      var key = JSON.stringify(K.HOURS[d] || []), g = groups[groups.length - 1];
      if (g && g.key === key) g.days.push(d); else groups.push({ key: key, days: [d], h: K.HOURS[d] || [] });
    });
    $('hours').innerHTML = groups.map(function(g){
      var name = g.days.length === 1 ? NAMES[g.days[0]] : g.days.length === 2 ? NAMES[g.days[0]] + ' y ' + NAMES[g.days[1]].toLowerCase() : NAMES[g.days[0]] + ' a ' + NAMES[g.days[g.days.length - 1]].toLowerCase();
      return '<tr class="' + (g.days.indexOf(today) > -1 ? 'today' : '') + (g.h.length ? '' : ' off') + '"><td>' + name + '</td><td>' +
        (g.h.length ? g.h.map(function(b){ return '<span>' + K.hm(b[0]) + ' a ' + K.hm(b[1]) + '</span>'; }).join('') : 'Cerrado') + '</td></tr>';
    }).join('');

    // Fechas especiales de los próximos 40 días
    var lim = K.addDays(K.now().ds, 40), esp = Object.keys(K.especiales).filter(function(f){ return f <= lim; }).sort();
    if (esp.length) {
      $('esp-list').innerHTML = esp.map(function(f){
        var fe = K.especiales[f], b = K.blocks(f);
        return '<li><b>' + K.cap(K.nice(f)) + '</b><span>' + (fe.cerrado ? 'Cerrado' : b.map(function(x){ return K.hm(x[0]) + ' a ' + K.hm(x[1]); }).join(' y ')) +
          (fe.requiere_pago ? ' · con seña' : '') + '</span></li>';
      }).join('');
      $('esp').hidden = false;
    }

    // Estado abierto / cerrado
    var st = K.openStatus();
    $('status').classList.toggle('open', st.open);
    $('status').querySelector('span').innerHTML = '<b>' + st.text + '</b>' + (st.sub ? ' · ' + st.sub : '');
    $('status').hidden = false;

    // Próximo turno libre (servicio principal)
    var s0 = K.servicios[0]; if (!s0) return;
    var hoy = K.now().ds;
    return K.agenda(hoy, K.addDays(hoy, 14)).then(function(by){
      for (var i = 0; i <= 14; i++) {
        var ds = K.addDays(hoy, i), sl = K.slots(ds, s0.duracion, null, by[ds]);
        if (sl.length) {
          $('nf-text').textContent = K.cap(K.dayLabel(ds)) + ' a las ' + K.hm(sl[0].t) + ' h';
          $('nf-link').href = '/reservar/?servicio=' + s0.id + '&fecha=' + ds;
          $('next-free').hidden = false;
          break;
        }
      }
    });
  }).catch(function(e){ console.warn('Kairo: sin conexión con la base', e); });
})();
