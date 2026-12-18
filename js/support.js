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

  function syncPills() {
    var isAR = isArgentinaUser();
    var lang = getLang();
    var provider = isAR ? 'cafecito' : 'paypal';
    var href = isAR ? CAFECITO_URL : PAYPAL_URL;
    var label = isAR ? 'Cafecito' : lang === 'en' ? 'Support $1' : 'Apoyar $1';
    var title = isAR
      ? lang === 'en'
        ? 'Support JoApps on Cafecito (Argentina)'
        : 'Invitanos un cafecito para mantener JoApps gratis'
      : lang === 'en'
        ? 'Support JoApps with $1 USD on PayPal'
        : 'Apoyá a JoApps con $1 USD por PayPal';

    var desktop = document.getElementById('supportPillDesktop');
    if (desktop) {
      desktop.href = href;
      desktop.title = title;
      desktop.setAttribute('aria-label', title);
      desktop.setAttribute('data-provider', provider);
      var spanD = desktop.querySelector('.support-pill-label');
      if (spanD) spanD.textContent = label;
    }

    var mobile = document.getElementById('supportPillMobile');
    if (mobile) {
      mobile.href = href;
      mobile.title = title;
      mobile.setAttribute('aria-label', title);
      mobile.setAttribute('data-provider', provider);
      var spanM = mobile.querySelector('.support-pill-label');
      if (spanM) spanM.textContent = label;
    }

    var toast = document.getElementById('supportToast');
    if (toast && toast.classList.contains('is-visible')) {
      renderToastContent(toast, isAR, lang);
    }
  }

  function renderToastContent(el, isAR, lang) {
    var primaryProvider = isAR ? 'cafecito' : 'paypal';
    var altProvider = isAR ? 'paypal' : 'cafecito';
    var primaryHref = isAR ? CAFECITO_URL : PAYPAL_URL;
    var altHref = isAR ? PAYPAL_URL : CAFECITO_URL;

    var title = lang === 'en' ? 'Analysis ready! Did it help?' : '¡Análisis listo! ¿Te sirvió?';
    var body =
      lang === 'en'
        ? 'VeriNauta runs 100% locally with no passwords or subscriptions. Support us to keep it free.'
        : 'VeriNauta funciona 100% local, gratis y sin contraseñas. Si te sirvió, podés apoyarnos.';
    var cta = isAR
      ? lang === 'en'
        ? 'Buy us a Cafecito'
        : 'Invitanos un cafecito'
      : lang === 'en'
        ? 'Support with $1 USD'
        : 'Apoyar con $1 USD (PayPal)';
    var alt = isAR
      ? lang === 'en'
        ? 'Outside Argentina? PayPal ($1 USD)'
        : '¿Desde el exterior? PayPal ($1 USD)'
      : lang === 'en'
        ? 'From Argentina? Cafecito'
        : '¿Desde Argentina? Cafecito';

    el.setAttribute('aria-label', title);
    el.querySelector('.support-toast-title').textContent = title;
    el.querySelector('.support-toast-body').textContent = body;

    var ctaEl = el.querySelector('.support-toast-cta');
    ctaEl.href = primaryHref;
    ctaEl.setAttribute('data-provider', primaryProvider);
    ctaEl.querySelector('span').textContent = cta;

    var altEl = el.querySelector('.support-toast-alt');
    altEl.href = altHref;
    altEl.setAttribute('data-provider', altProvider);
    altEl.textContent = alt;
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
      '<div class="support-toast-actions">' +
      '<a class="support-toast-cta" target="_blank" rel="noopener noreferrer"><span></span>' +
      '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/></svg>' +
      '</a>' +
      '<a class="support-toast-alt" target="_blank" rel="noopener noreferrer"></a>' +
      '</div>';

    el.querySelector('.support-toast-close').addEventListener('click', function () {
      saveCooldown('dismissedAt');
      el.classList.remove('is-visible');
    });

    function onSupportLinkClick(ev) {
      var provider = ev.currentTarget.getAttribute('data-provider') || 'cafecito';
      saveCooldown('clickedAt');
      track('support_prompt_click', 'post_action', provider);
      el.classList.remove('is-visible');
    }

    el.querySelector('.support-toast-cta').addEventListener('click', onSupportLinkClick);
    el.querySelector('.support-toast-alt').addEventListener('click', onSupportLinkClick);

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
    var desktop = document.getElementById('supportPillDesktop');
    if (desktop) {
      desktop.addEventListener('click', function () {
        saveCooldown('clickedAt');
        track('support_prompt_click', 'header_pill', desktop.getAttribute('data-provider') || 'cafecito');
      });
    }
    var mobile = document.getElementById('supportPillMobile');
    if (mobile) {
      mobile.addEventListener('click', function () {
        saveCooldown('clickedAt');
        track('support_prompt_click', 'mobile_menu_pill', mobile.getAttribute('data-provider') || 'cafecito');
      });
    }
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
