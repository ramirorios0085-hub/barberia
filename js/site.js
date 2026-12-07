/* Comportamiento común: header, menú, animaciones de entrada y reels */
(function(){
  var h = document.getElementById('header');
  if (h) {
    var on = function(){ h.classList.toggle('scrolled', window.scrollY > 10); };
    on(); window.addEventListener('scroll', on, { passive: true });
  }
  var b = document.querySelector('.burger'), nav = document.getElementById('nav');
  if (b && nav) {
    b.addEventListener('click', function(){
      var o = nav.classList.toggle('open'); b.setAttribute('aria-expanded', String(o));
      b.setAttribute('aria-label', o ? 'Cerrar menú' : 'Abrir menú');
    });
    nav.addEventListener('click', function(e){ if (e.target.closest('a')) { nav.classList.remove('open'); b.setAttribute('aria-expanded', 'false'); } });
  }
  var y = document.getElementById('y'); if (y) y.textContent = new Date().getFullYear();

  function reveal(){
    var els = document.querySelectorAll('.reveal:not(.in)');
    if (!('IntersectionObserver' in window)) { els.forEach(function(e){ e.classList.add('in'); }); return; }
    var io = new IntersectionObserver(function(es){ es.forEach(function(e){ if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }); }, { rootMargin: '0px 0px -8% 0px' });
    els.forEach(function(e){ io.observe(e); });
  }
  window.KREVEAL = reveal;
  // los servicios se inyectan por JS al final del body: se espera a que termine de cargar el HTML
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', reveal); else reveal();

  // Reels: se cargan y reproducen solo cuando están en pantalla
  var vids = document.querySelectorAll('.reel video');
  if (vids.length && 'IntersectionObserver' in window) {
    var vo = new IntersectionObserver(function(es){
      es.forEach(function(e){
        var v = e.target;
        if (e.isIntersecting) { if (!v.src) v.src = v.dataset.src; var p = v.play(); if (p && p.catch) p.catch(function(){}); }
        else if (v.src) v.pause();
      });
    }, { threshold: .35 });
    vids.forEach(function(v){ vo.observe(v); });
  }
  vids.forEach(function(v){
    v.parentNode.addEventListener('click', function(){
      if (!v.src) v.src = v.dataset.src;
      var fs = v.requestFullscreen || v.webkitEnterFullscreen || v.webkitRequestFullscreen;
      if (fs) { try { fs.call(v); } catch(e){} }
      v.play();
    });
    v.parentNode.style.cursor = 'pointer';
  });

  // Carrusel de trabajos: flechas
  var tr = document.getElementById('gal-track'), pv = document.getElementById('gal-prev'), nx = document.getElementById('gal-next');
  if (tr && pv && nx) {
    var step = function(){ var r = tr.querySelector('.reel'); return r ? (r.getBoundingClientRect().width + 16) * Math.max(1, Math.floor(tr.clientWidth / (r.getBoundingClientRect().width + 16)) - 1 || 1) : 300; };
    var upd = function(){ pv.disabled = tr.scrollLeft < 8; nx.disabled = tr.scrollLeft + tr.clientWidth >= tr.scrollWidth - 8; };
    pv.addEventListener('click', function(){ tr.scrollBy({ left: -step(), behavior: 'smooth' }); });
    nx.addEventListener('click', function(){ tr.scrollBy({ left: step(), behavior: 'smooth' }); });
    tr.addEventListener('scroll', upd, { passive: true }); window.addEventListener('resize', upd); upd();
  }
})();
