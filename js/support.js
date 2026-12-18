(function () {
  var CAFECITO_URL = 'https://cafecito.app/joapps';
  var PAYPAL_URL = 'https://www.paypal.com/paypalme/Appsjoapps/1USD';
  var STORAGE_KEY = 'joapps_support_prompt_v1';
  var DAY_MS = 24 * 60 * 60 * 1000;
  var DISMISS_DAYS = 7;
  var CLICK_DAYS = 60;
  var AR_TZ_RE =
    /^America\/(Argentina\/|Buenos_Aires|Catamarca|Cordoba|Jujuy|Mendoza|Rosario|Salta|San_Juan|San_Luis|Tucuman|Ushuaia|La_Rioja|Rio_Gallegos)/i;

  var shownThisSession = false;
  var pendingTimer = null;

  function isArgentinaUser() {
    try {
      var tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
      if (AR_TZ_RE.test(tz)) return true;
    } catch (e) {}
    try {
      var langs = Array.isArray(navigator.languages)
        ? navigator.languages
        : [navigator.language];
      for (var i = 0; i < langs.length; i++) {
        if (typeof langs[i] === 'string' && /^es-AR\b/i.test(langs[i])) return true;
      }
    } catch (e) {}
    return false;
  }

  function getLang() {
    return document.documentElement.lang === 'en' ? 'en' : 'es';
  }

  function getOrderedOptions(isAR, lang) {
    var cafecito = {
      id: 'cafecito',
      name: 'Cafecito',
      sub: 'Argentina',
      href: CAFECITO_URL
    };
    var paypal = {
      id: 'paypal',
      name: 'PayPal',
      sub: lang === 'en' ? 'International · $1 USD' : 'Exterior · $1 USD',
      href: PAYPAL_URL
    };
    return isAR ? [cafecito, paypal] : [paypal, cafecito];
  }

  function track(eventName, placement, provider) {
    try {
      if (typeof window.gtag === 'function') {
        window.gtag('event', eventName, {
          app_name: 'VeriNauta',
          placement: placement,
          provider: provider
        });
      }
    } catch (e) {}
  }

  function isInCooldown() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return false;
      var data = JSON.parse(raw);
      var now = Date.now();
      if (data.clickedAt && now - data.clickedAt < CLICK_DAYS * DAY_MS) return true;
      if (data.dismissedAt && now - data.dismissedAt < DISMISS_DAYS * DAY_MS) return true;
    } catch (e) {}
    return false;
  }

  function saveCooldown(field) {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      var data = raw ? JSON.parse(raw) : {};
      data[field] = Date.now();
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch (e) {}
  }

  function renderMenuItems(menuEl, placement, closeFn) {
    if (!menuEl) return;
    var options = getOrderedOptions(isArgentinaUser(), getLang());
    menuEl.innerHTML = '';
    for (var i = 0; i < options.length; i++) {
      (function (opt) {
        var a = document.createElement('a');
        a.className = 'support-menu-item';
        a.setAttribute('role', 'menuitem');
        a.href = opt.href;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.innerHTML =
          '<span class="support-menu-item-text">' +
          '<span class="support-menu-item-name">' + opt.name + '</span>' +
          '<span class="support-menu-item-sub">' + opt.sub + '</span>' +
          '</span>' +
          '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/></svg>';
        a.addEventListener('click', function () {
          saveCooldown('clickedAt');
          track('support_prompt_click', placement, opt.id);
          closeFn();
        });
        menuEl.appendChild(a);
      })(options[i]);
    }
  }

  function setMenuOpen(btn, menu, open) {
    if (!btn || !menu) return;
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    btn.classList.toggle('is-open', open);
    menu.classList.toggle('is-open', open);
  }

  function closeAllMenus() {
    setMenuOpen(document.getElementById('supportPillDesktop'), document.getElementById('supportMenuDesktop'), false);
    setMenuOpen(document.getElementById('supportPillBar'), document.getElementById('supportMenuBar'), false);
    setMenuOpen(document.getElementById('supportPillMobile'), document.getElementById('supportMenuMobile'), false);
  }

  function syncPills() {
    var lang = getLang();
    var label = lang === 'en' ? 'Donate' : 'Donar';
    var aria = lang === 'en' ? 'Donate to JoApps' : 'Donar a JoApps';

    var tagline = document.getElementById('supportBarTagline');
    if (tagline) {
      tagline.textContent = lang === 'en' ? '100% free · No passwords' : '100% gratis · Sin contraseñas';
    }

    ['supportPillDesktop', 'supportPillBar', 'supportPillMobile'].forEach(function (id) {
      var btn = document.getElementById(id);
      if (btn) {
        btn.setAttribute('aria-label', aria);
        var span = btn.querySelector('.support-pill-label');
        if (span) span.textContent = label;
      }
    });

    renderMenuItems(document.getElementById('supportMenuDesktop'), 'header_pill', closeAllMenus);
    renderMenuItems(document.getElementById('supportMenuBar'), 'mobile_header_pill', closeAllMenus);
    renderMenuItems(document.getElementById('supportMenuMobile'), 'mobile_menu_pill', closeAllMenus);

    var toast = document.getElementById('supportToast');
    if (toast && toast.classList.contains('is-visible')) {
      renderToastContent(toast, isArgentinaUser(), lang);
    }
  }

  function renderToastContent(el, isAR, lang) {
    var options = getOrderedOptions(isAR, lang);
    var title = lang === 'en' ? 'Analysis ready! Did it help?' : '¡Análisis listo! ¿Te sirvió?';
    var body =
      lang === 'en'
        ? 'VeriNauta runs 100% locally with no passwords or subscriptions. Support us with a donation.'
        : 'VeriNauta funciona 100% local, gratis y sin contraseñas. Si te sirvió, podés donar.';

    el.setAttribute('aria-label', title);
    el.querySelector('.support-toast-title').textContent = title;
    el.querySelector('.support-toast-body').textContent = body;

    var actions = el.querySelector('.support-toast-actions');
    actions.innerHTML = '';
    for (var i = 0; i < options.length; i++) {
      (function (opt, idx) {
        var a = document.createElement('a');
        a.className = idx === 0 ? 'support-toast-cta' : 'support-toast-cta-secondary';
        a.href = opt.href;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.innerHTML =
          '<span>' + opt.name + ' · ' + opt.sub + '</span>' +
          '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/></svg>';
        a.addEventListener('click', function () {
          saveCooldown('clickedAt');
          track('support_prompt_click', 'post_action', opt.id);
          el.classList.remove('is-visible');
        });
        actions.appendChild(a);
      })(options[i], i);
    }
  }

  function ensureToast() {
    var existing = document.getElementById('supportToast');
    if (existing) return existing;

    var el = document.createElement('aside');
    el.id = 'supportToast';
    el.className = 'support-toast';
    el.setAttribute('role', 'dialog');
    el.innerHTML =
      '<button type="button" class="support-toast-close" aria-label="Cerrar">' +
      '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>' +
      '</button>' +
      '<div class="support-toast-head">' +
      '<span class="support-toast-icon" aria-hidden="true">' +
      '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M10 2v2"/><path d="M14 2v2"/><path d="M16 8a1 1 0 0 1 1 1v8a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V9a1 1 0 0 1 1-1h14a4 4 0 1 1 0 8h-1"/><path d="M6 2v2"/></svg>' +
      '</span>' +
      '<div><p class="support-toast-title"></p><p class="support-toast-body"></p></div>' +
      '</div>' +
      '<div class="support-toast-actions"></div>';

    el.querySelector('.support-toast-close').addEventListener('click', function () {
      saveCooldown('dismissedAt');
      el.classList.remove('is-visible');
    });

    document.body.appendChild(el);
    return el;
  }

  function trigger(delayMs) {
    if (shownThisSession || isInCooldown()) return;
    if (pendingTimer) clearTimeout(pendingTimer);
    pendingTimer = setTimeout(function () {
      if (shownThisSession || isInCooldown()) return;
      shownThisSession = true;
      var isAR = isArgentinaUser();
      var el = ensureToast();
      renderToastContent(el, isAR, getLang());
      el.classList.add('is-visible');
      track('support_prompt_shown', 'post_action', isAR ? 'cafecito' : 'paypal');
    }, typeof delayMs === 'number' ? delayMs : 2000);
  }

  function init() {
    syncPills();
    var btnD = document.getElementById('supportPillDesktop');
    var menuD = document.getElementById('supportMenuDesktop');
    if (btnD && menuD) {
      btnD.addEventListener('click', function (ev) {
        ev.stopPropagation();
        var next = btnD.getAttribute('aria-expanded') !== 'true';
        closeAllMenus();
        setMenuOpen(btnD, menuD, next);
      });
    }
    var btnM = document.getElementById('supportPillMobile');
    var menuM = document.getElementById('supportMenuMobile');
    if (btnM && menuM) {
      btnM.addEventListener('click', function (ev) {
        ev.stopPropagation();
        var next = btnM.getAttribute('aria-expanded') !== 'true';
        setMenuOpen(btnM, menuM, next);
      });
    }
    var btnB = document.getElementById('supportPillBar');
    var menuB = document.getElementById('supportMenuBar');
    if (btnB && menuB) {
      btnB.addEventListener('click', function (ev) {
        ev.stopPropagation();
        var next = btnB.getAttribute('aria-expanded') !== 'true';
        closeAllMenus();
        setMenuOpen(btnB, menuB, next);
      });
    }
    document.addEventListener('pointerdown', function (ev) {
      var wrapD = document.getElementById('supportWrapDesktop');
      var wrapB = document.getElementById('supportWrapBar');
      var wrapM = document.getElementById('supportWrapMobile');
      if (wrapD && wrapD.contains(ev.target)) return;
      if (wrapB && wrapB.contains(ev.target)) return;
      if (wrapM && wrapM.contains(ev.target)) return;
      closeAllMenus();
    });
    window.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape') closeAllMenus();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  window.VeriNautaSupport = {
    trigger: trigger,
    syncLang: syncPills
  };
})();
