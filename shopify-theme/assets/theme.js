/* Melty Desserts theme behaviour: mobile menu, hero slider, product options, add to cart, quantity steppers, scroll reveal.
   Everything works without JavaScript too (plain links and forms); this only makes it smoother. */
(function () {
  'use strict';
  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var strings = window.meltyStrings || {};

  /* Mobile menu */
  var menu = document.getElementById('mobile-menu');
  var openBtn = document.querySelector('[data-menu-open]');
  if (menu && openBtn) {
    var close = function () {
      menu.hidden = true; openBtn.setAttribute('aria-expanded', 'false'); document.body.style.overflow = ''; openBtn.focus();
    };
    openBtn.addEventListener('click', function () {
      menu.hidden = false; openBtn.setAttribute('aria-expanded', 'true'); document.body.style.overflow = 'hidden';
      var first = menu.querySelector('button, a'); if (first) first.focus();
    });
    menu.querySelectorAll('[data-menu-close]').forEach(function (b) { b.addEventListener('click', close); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !menu.hidden) close(); });
  }

  /* Hero slider: one product at a time, pauses on hover/focus, hidden tab and reduced motion */
  document.querySelectorAll('[data-slider]').forEach(function (root) {
    var slides = root.querySelectorAll('[data-slide]');
    var dots = root.querySelectorAll('[data-slider-dot]');
    var count = slides.length; if (count < 2) return;
    var index = 0, timer = null, paused = false;
    var interval = parseInt(root.getAttribute('data-interval'), 10) || 5000;
    function go(i) {
      index = ((i % count) + count) % count;
      slides.forEach(function (s, n) {
        var on = n === index;
        s.classList.toggle('is-active', on);
        s.setAttribute('aria-hidden', on ? 'false' : 'true');
        s.tabIndex = on ? 0 : -1;
      });
      dots.forEach(function (d, n) { d.setAttribute('aria-current', n === index ? 'true' : 'false'); });
      schedule();
    }
    function schedule() {
      clearTimeout(timer);
      if (reduced || paused || document.hidden) return;
      timer = setTimeout(function () { go(index + 1); }, interval);
    }
    var prev = root.querySelector('[data-slider-prev]'), next = root.querySelector('[data-slider-next]');
    if (prev) prev.addEventListener('click', function () { go(index - 1); });
    if (next) next.addEventListener('click', function () { go(index + 1); });
    dots.forEach(function (d) { d.addEventListener('click', function () { go(parseInt(d.getAttribute('data-slider-dot'), 10)); }); });
    root.addEventListener('mouseenter', function () { paused = true; schedule(); });
    root.addEventListener('mouseleave', function () { paused = false; schedule(); });
    root.addEventListener('focusin', function () { paused = true; schedule(); });
    root.addEventListener('focusout', function () { paused = false; schedule(); });
    document.addEventListener('visibilitychange', schedule);
    schedule();
  });

  /* Quantity steppers */
  document.querySelectorAll('[data-qty]').forEach(function (q) {
    var input = q.querySelector('input');
    function step(d) {
      var min = parseInt(input.min || '0', 10), max = parseInt(input.max || '99', 10);
      var v = Math.min(max, Math.max(min, (parseInt(input.value, 10) || 0) + d));
      input.value = v;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }
    q.querySelector('[data-qty-minus]').addEventListener('click', function () { step(-1); });
    q.querySelector('[data-qty-plus]').addEventListener('click', function () { step(1); });
  });
  /* Cart page: quantity changes save themselves */
  document.querySelectorAll('[data-auto-submit]').forEach(function (input) {
    var t;
    input.addEventListener('change', function () {
      clearTimeout(t);
      t = setTimeout(function () {
        var form = input.form; var u = document.createElement('input');
        u.type = 'hidden'; u.name = 'update'; u.value = '1'; form.appendChild(u); form.submit();
      }, 500);
    });
  });

  /* Product gallery thumbnails */
  document.querySelectorAll('[data-gallery]').forEach(function (g) {
    var main = g.querySelector('.gallery__img');
    g.querySelectorAll('[data-gallery-thumb]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (main) { main.removeAttribute('srcset'); main.src = b.getAttribute('data-gallery-thumb'); }
        g.querySelectorAll('[data-gallery-thumb]').forEach(function (o) { o.setAttribute('aria-current', o === b ? 'true' : 'false'); });
      });
    });
  });

  /* Product form: pick the variant from the chosen options, update price, add to cart without leaving the page */
  var toast = document.getElementById('cart-toast'), toastTimer;
  function showToast() {
    if (!toast) return;
    toast.classList.add('is-open'); clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toast.classList.remove('is-open'); }, 3500);
  }
  function setCount(n) {
    document.querySelectorAll('[data-cart-count]').forEach(function (el) {
      el.textContent = n; el.hidden = n === 0; el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop');
    });
  }

  document.querySelectorAll('form.product-form').forEach(function (form) {
    var dataEl = form.querySelector('[data-product-json]');
    var data = dataEl ? JSON.parse(dataEl.textContent) : { variants: [] };
    var idInput = form.querySelector('[data-variant-id]');
    var btn = form.querySelector('[data-add-button]');
    var err = form.querySelector('[data-form-error]');
    var priceBox = document.querySelector('[data-product-price]');

    function current() {
      var chosen = [];
      form.querySelectorAll('[data-option-input]:checked').forEach(function (i) { chosen[parseInt(i.getAttribute('data-option-input'), 10)] = i.value; });
      return data.variants.find(function (v) { return v.options.every(function (o, n) { return chosen[n] === undefined || chosen[n] === o; }); });
    }
    function sync() {
      var v = current(); if (!v) return;
      idInput.value = v.id;
      btn.disabled = !v.available;
      btn.textContent = v.available ? strings.addToCart : strings.soldOut;
      if (priceBox) {
        var now = priceBox.querySelector('[data-price-now]'), was = priceBox.querySelector('[data-price-was]'), off = priceBox.querySelector('[data-price-off]');
        if (now) now.textContent = v.price;
        if (was) { was.hidden = !v.compare; was.textContent = v.compare || ''; }
        if (off) { off.hidden = !v.off; off.textContent = v.off ? data.offLabel.replace('__P__', v.off) : ''; }
      }
      var url = new URL(window.location.href); url.searchParams.set('variant', v.id);
      window.history.replaceState({}, '', url.toString());
    }
    form.querySelectorAll('[data-option-input]').forEach(function (i) { i.addEventListener('change', sync); });

    form.addEventListener('submit', function (e) {
      if (!window.fetch || !window.FormData) return;
      e.preventDefault();
      if (err) err.hidden = true;
      btn.disabled = true;
      fetch((window.meltyRoutes || {}).cartAdd || '/cart/add.js', {
        method: 'POST', headers: { Accept: 'application/json' }, body: new FormData(form)
      }).then(function (r) {
        return r.json().then(function (j) { if (!r.ok) throw new Error(j.description || j.message || strings.error); return j; });
      }).then(function () {
        return fetch(((window.meltyRoutes || {}).cart || '/cart') + '.js', { headers: { Accept: 'application/json' } }).then(function (r) { return r.json(); });
      }).then(function (cart) {
        setCount(cart.item_count); showToast();
      }).catch(function (x) {
        if (err) { err.textContent = x.message || strings.error; err.hidden = false; }
      }).then(function () { var v = current(); btn.disabled = v ? !v.available : false; });
    });
  });

  /* Reveal sections as they scroll in */
  var els = document.querySelectorAll('.reveal');
  if (!('IntersectionObserver' in window) || reduced) {
    els.forEach(function (el) { el.classList.add('is-visible'); });
  } else {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) { if (en.isIntersecting) { en.target.classList.add('is-visible'); io.unobserve(en.target); } });
    }, { rootMargin: '0px 0px -10% 0px' });
    els.forEach(function (el) { io.observe(el); });
  }
})();
