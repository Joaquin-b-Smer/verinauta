/* ==========================================================================
   VeriNauta — Application Controller
   Connects ZIP/JSON/HTML/Text ingestion, analytics dashboard, whitelist,
   safe unfollow pace coaching, batch profile opening, and CSV export.
   ========================================================================== */

(function (global) {
  'use strict';

  const SAFE_HOURLY_LIMIT = 25;
  const PAGE_SIZE = 60;

  const GUIDE_VIDEOS = {
    mobile: {
      sources: [
        { src: 'videos/guia-celular.mp4', type: 'video/mp4' },
        { src: 'videos/guia-celular.webm', type: 'video/webm' }
      ],
      captionKey: 'guideVideoCaptionMobile',
      displayPath: 'videos/guia-celular.mp4'
    },
    desktop: {
      sources: [
        { src: 'videos/guia-pc.mp4', type: 'video/mp4' },
        { src: 'videos/guia-pc.webm', type: 'video/webm' }
      ],
      captionKey: 'guideVideoCaptionDesktop',
      displayPath: 'videos/guia-pc.mp4'
    }
  };

  const { Parser, Giveaway, Storage, I18n } = global.VeriNauta;

  function detectInitialLang() {
    try {
      const params = new URLSearchParams(global.location.search || '');
      const qLang = (params.get('lang') || '').toLowerCase();
      if (qLang === 'en' || qLang === 'es') {
        Storage.setLang(qLang);
        return qLang;
      }
      if (/^\/en(\/|$)/i.test(global.location.pathname || '')) {
        Storage.setLang('en');
        return 'en';
      }
    } catch {
      // ignore on file:// or restricted environments
    }
    return Storage.getLang();
  }

  const state = {
    lang: detectInitialLang(),
    theme: Storage.getTheme(),
    uploadMode: 'zip',
    guidePlatform: 'mobile',
    guideVideoLoadedPlatform: null,
    splitFiles: {
      following: new Map(),
      followers: new Map(),
      followingNames: [],
      followersNames: []
    },
    dataset: null,      // Result of Parser.analyzeBuckets
    sourceName: '',
    detectedFiles: [],
    isDemo: false,
    activeTab: 'notFollowingBack',
    hiddenSubTab: 'closeFriendsAlert',
    searchQuery: '',
    sortBy: 'oldest',
    ageFilter: 'all',    // all | 6m | 1y | 2y
    statusFilter: 'all', // all | todo | visited | done
    hideProtected: true,
    visibleLimit: PAGE_SIZE,
    compareSlots: {
      old: null,
      new: null
    },
    compareResult: null,
    compareTab: 'lostFollowers',
    compareSearch: '',
    giveawayFollowersSet: null,
    giveawayLastResult: null
  };

  let toastTimer = null;
  let guideVideoRequestId = 0;

  function t(key, vars) {
    return I18n.t(state.lang, key, vars);
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatNumber(n) {
    return new Intl.NumberFormat(state.lang === 'en' ? 'en-US' : 'es-AR').format(n || 0);
  }

  function formatUnixDate(ts, fallbackText) {
    if (ts) {
      const date = new Date(ts * 1000);
      return date.toLocaleDateString(state.lang === 'en' ? 'en-US' : 'es-AR', {
        year: 'numeric',
        month: 'short',
        day: 'numeric'
      });
    }
    return fallbackText || null;
  }

  function formatMsDate(ms) {
    if (!ms) return '';
    return new Date(ms).toLocaleDateString(state.lang === 'en' ? 'en-US' : 'es-AR', {
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    });
  }

  function showToast(message) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = message;
    el.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.classList.remove('is-visible');
    }, 3000);
  }

  function showUploadAlert(message, type) {
    const box = document.getElementById('uploadAlert');
    const txt = document.getElementById('uploadAlertText');
    if (!box || !txt) return;
    if (!message) {
      box.classList.remove('is-visible');
      return;
    }
    box.className = 'alert-banner is-visible ' + (type === 'warning' ? 'alert-warning' : 'alert-error');
    txt.textContent = message;
  }

  /* ========================================================================
     Theme, Mobile Drawer & Internationalization DOM Sync
     ======================================================================== */

  function applyTheme() {
    const isLight = state.theme === 'light';
    document.documentElement.classList.toggle('dark', !isLight);

    const label = isLight ? t('themeToDark') : t('themeToLight');
    const desktopBtn = document.getElementById('themeToggleBtn');
    if (desktopBtn) {
      desktopBtn.setAttribute('aria-label', label);
      desktopBtn.setAttribute('title', label);
    }
    const mobileText = document.getElementById('mobileThemeText');
    if (mobileText) {
      mobileText.textContent = label;
    }
  }

  function toggleTheme() {
    state.theme = state.theme === 'light' ? 'dark' : 'light';
    Storage.setTheme(state.theme);
    applyTheme();
  }

  function setMobileDrawer(open) {
    const drawer = document.getElementById('mobileDrawer');
    const btn = document.getElementById('mobileMenuBtn');
    if (!drawer || !btn) return;
    drawer.classList.toggle('is-open', open);
    btn.classList.toggle('is-open', open);
    btn.setAttribute('aria-expanded', String(open));
  }

  function applyTranslations() {
    document.documentElement.lang = state.lang;
    document.title = t('seoTitle');

    const descMeta = document.querySelector('meta[name="description"]');
    if (descMeta) descMeta.setAttribute('content', t('seoDescription'));

    document.querySelectorAll('.lang-btn').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.lang === state.lang);
    });

    document.querySelectorAll('[data-i18n]').forEach((el) => {
      const key = el.getAttribute('data-i18n');
      if (key) el.textContent = t(key);
    });

    document.querySelectorAll('[data-i18n-html]').forEach((el) => {
      const key = el.getAttribute('data-i18n-html');
      if (key) el.innerHTML = t(key);
    });

    document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
      const key = el.getAttribute('data-i18n-placeholder');
      if (key) el.setAttribute('placeholder', t(key));
    });

    document.querySelectorAll('[data-i18n-aria-label]').forEach((el) => {
      const key = el.getAttribute('data-i18n-aria-label');
      if (key) el.setAttribute('aria-label', t(key));
    });

    document.querySelectorAll('[data-i18n-title]').forEach((el) => {
      const key = el.getAttribute('data-i18n-title');
      if (key) el.setAttribute('title', t(key));
    });

    applyTheme();
    updateSplitSlotsUI();
    updateCompareSlotsUI();
    updateBatchButtonText();
    updateGuideVideoTexts();
    syncGiveawayFollowerUI();
    updateGiveawayLiveStats();

    if (state.dataset) {
      renderDashboard();
    }
    if (state.compareResult) {
      renderCompareDashboard();
    }
    if (state.giveawayLastResult) {
      renderGiveawayResultView();
    }
  }

  /* ========================================================================
     Upload Modes & Ingestion Handlers
     ======================================================================== */

  function setUploadMode(mode) {
    state.uploadMode = mode;
    showUploadAlert('');

    document.querySelectorAll('.mode-tab').forEach((btn) => {
      const active = btn.dataset.mode === mode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });

    document.getElementById('panelZip').classList.toggle('is-active', mode === 'zip');
    document.getElementById('panelFiles').classList.toggle('is-active', mode === 'files');
    document.getElementById('panelPaste').classList.toggle('is-active', mode === 'paste');
    document.getElementById('panelCompare').classList.toggle('is-active', mode === 'compare');
    document.getElementById('panelGiveaway').classList.toggle('is-active', mode === 'giveaway');
  }

  async function handleZipOrSmartFiles(fileList) {
    showUploadAlert('');
    const files = Array.from(fileList || []);
    if (!files.length) return;

    const zipFile = files.find((f) => f.name.toLowerCase().endsWith('.zip'));
    if (zipFile) {
      try {
        const res = await Parser.parseInstagramZip(zipFile);
        const { buckets, detectedFiles, sourceName } = res;

        if (buckets.following.size === 0 && buckets.followers.size === 0) {
          showUploadAlert(t('errNoZipMatch'), 'error');
          return;
        }
        if (buckets.following.size === 0) {
          showUploadAlert(t('errMissingFollowing'), 'error');
          return;
        }
        if (buckets.followers.size === 0) {
          showUploadAlert(t('errMissingFollowers', { n: formatNumber(buckets.following.size) }), 'warning');
          // Pre-populate following in split tab so user only needs to drop followers
          state.splitFiles.following = buckets.following;
          state.splitFiles.followingNames = detectedFiles.following;
          setUploadMode('files');
          updateSplitSlotsUI();
          return;
        }

        const allDetected = [
          ...detectedFiles.following,
          ...detectedFiles.followers,
          ...detectedFiles.pending,
          ...detectedFiles.closeFriends,
          ...detectedFiles.recentlyUnfollowed,
          ...detectedFiles.blocked,
          ...detectedFiles.restricted,
          ...detectedFiles.hiddenStories
        ];
        loadAnalyzedBuckets(buckets, sourceName, allDetected, false);
      } catch (err) {
        console.error(err);
        showUploadAlert(t('errZipGeneric'), 'error');
      }
      return;
    }

    // User dropped individual JSON/HTML files on the main dropzone — auto-classify!
    const followingMap = new Map();
    const followersMap = new Map();
    const pendingMap = new Map();
    const closeFriendsMap = new Map();
    const detected = [];

    for (const file of files) {
      const text = await file.text();
      const bucket = Parser.classifyFilePath(file.name);
      const parsed = Parser.parseAnyFileText(file.name, text);
      if (parsed.size === 0) continue;

      if (bucket === 'following') {
        Parser.mergeMaps(followingMap, parsed);
        detected.push(file.name);
      } else if (bucket === 'followers') {
        Parser.mergeMaps(followersMap, parsed);
        detected.push(file.name);
      } else if (bucket === 'pending') {
        Parser.mergeMaps(pendingMap, parsed);
        detected.push(file.name);
      } else if (bucket === 'closeFriends') {
        Parser.mergeMaps(closeFriendsMap, parsed);
      }
    }

    if (followingMap.size > 0 && followersMap.size > 0) {
      loadAnalyzedBuckets(
        {
          following: followingMap,
          followers: followersMap,
          pending: pendingMap,
          recentlyUnfollowed: new Map(),
          closeFriends: closeFriendsMap
        },
        t('filesSourceName'),
        detected,
        false
      );
    } else {
      // Move whatever we matched into the Split Files tab for completion
      if (followingMap.size > 0) {
        Parser.mergeMaps(state.splitFiles.following, followingMap);
      }
      if (followersMap.size > 0) {
        Parser.mergeMaps(state.splitFiles.followers, followersMap);
      }
      setUploadMode('files');
      updateSplitSlotsUI();
      showUploadAlert(t('errNeedBothFiles'), 'warning');
    }
  }

  async function handleSplitSlotFiles(kind, fileList) {
    showUploadAlert('');
    const files = Array.from(fileList || []);
    if (!files.length) return;

    const targetMap = kind === 'following' ? new Map() : new Map();
    const names = [];

    for (const file of files) {
      const text = await file.text();
      const parsed = Parser.parseAnyFileText(file.name, text);
      if (parsed.size > 0) {
        Parser.mergeMaps(targetMap, parsed);
        names.push(file.name);
      }
    }

    if (kind === 'following') {
      state.splitFiles.following = targetMap;
      state.splitFiles.followingNames = names;
    } else {
      state.splitFiles.followers = targetMap;
      state.splitFiles.followersNames = names;
    }

    updateSplitSlotsUI();
  }

  function updateSplitSlotsUI() {
    const fwgSlot = document.getElementById('followingSlot');
    const fwrSlot = document.getElementById('followersSlot');
    const fwgStatus = document.getElementById('followingSlotStatus');
    const fwrStatus = document.getElementById('followersSlotStatus');
    const analyzeBtn = document.getElementById('analyzeFilesBtn');

    if (!fwgSlot || !fwrSlot) return;

    const fwgCount = state.splitFiles.following.size;
    const fwrCount = state.splitFiles.followers.size;

    fwgSlot.classList.toggle('is-loaded', fwgCount > 0);
    fwrSlot.classList.toggle('is-loaded', fwrCount > 0);

    fwgStatus.textContent = fwgCount > 0
      ? t('slotLoaded', { n: formatNumber(fwgCount) })
      : t('slotPending');

    fwrStatus.textContent = fwrCount > 0
      ? t('slotLoaded', { n: formatNumber(fwrCount) })
      : t('slotPending');

    if (analyzeBtn) {
      analyzeBtn.disabled = !(fwgCount > 0 && fwrCount > 0);
    }
  }

  function handleAnalyzeSplitFiles() {
    if (state.splitFiles.following.size === 0 || state.splitFiles.followers.size === 0) {
      showUploadAlert(t('errNeedBothFiles'), 'error');
      return;
    }
    const detected = [...state.splitFiles.followingNames, ...state.splitFiles.followersNames];
    loadAnalyzedBuckets(
      {
        following: state.splitFiles.following,
        followers: state.splitFiles.followers,
        pending: new Map(),
        recentlyUnfollowed: new Map(),
        closeFriends: new Map()
      },
      t('filesSourceName'),
      detected,
      false
    );
  }

  function handleAnalyzePaste() {
    showUploadAlert('');
    const fwgText = document.getElementById('pasteFollowing').value;
    const fwrText = document.getElementById('pasteFollowers').value;

    const following = Parser.parsePlainText(fwgText);
    const followers = Parser.parsePlainText(fwrText);

    if (following.size === 0 || followers.size === 0) {
      showUploadAlert(t('errNeedBothLists'), 'error');
      return;
    }

    loadAnalyzedBuckets(
      {
        following,
        followers,
        pending: new Map(),
        recentlyUnfollowed: new Map(),
        closeFriends: new Map()
      },
      t('pasteSourceName'),
      [],
      false
    );
  }

  function loadDemoData() {
    showUploadAlert('');
    const buckets = Parser.createDemoBuckets();
    loadAnalyzedBuckets(
      buckets,
      t('demoSourceName'),
      ['following.json', 'followers_1.json', 'close_friends.json', 'pending_follow_requests.json', 'blocked_profiles.json'],
      true
    );
    showToast(t('toastDemoLoaded'));
  }

  function pickDefaultHiddenSubTab(counts) {
    const order = [
      'closeFriendsAlert',
      'closeFriendsAll',
      'recentlyUnfollowed',
      'blocked',
      'restricted',
      'hiddenStories'
    ];
    for (const k of order) {
      if (counts[k] > 0) return k;
    }
    return 'closeFriendsAlert';
  }

  function loadAnalyzedBuckets(buckets, sourceName, detectedFiles, isDemo) {
    const previousSnapshot = isDemo ? null : Storage.getLatestSnapshot();
    const dataset = Parser.analyzeBuckets(buckets, previousSnapshot);

    if (!isDemo && dataset.counts.followers > 0 && dataset.counts.following > 0) {
      Storage.saveSnapshot({
        sourceName,
        followingCount: dataset.counts.following,
        followersCount: dataset.counts.followers,
        followers: dataset.rawKeys.followers
      });
    }

    state.dataset = dataset;
    state.sourceName = sourceName;
    state.detectedFiles = detectedFiles || [];
    state.isDemo = Boolean(isDemo);
    state.activeTab = 'notFollowingBack';
    state.hiddenSubTab = pickDefaultHiddenSubTab(dataset.counts);
    state.searchQuery = '';
    state.ageFilter = 'all';
    state.statusFilter = 'all';
    state.visibleLimit = PAGE_SIZE;

    // Auto-link loaded followers with the Giveaway follower validator
    if (dataset.rawKeys.followers.length > 0) {
      state.giveawayFollowersSet = new Set(dataset.rawKeys.followers);
      syncGiveawayFollowerUI();
    }

    const searchEl = document.getElementById('searchInput');
    if (searchEl) searchEl.value = '';
    const ageEl = document.getElementById('ageFilterSelect');
    if (ageEl) ageEl.value = 'all';

    // Collapse intro + upload + compare so user focuses cleanly on the dashboard
    document.getElementById('introSection').classList.add('hidden');
    document.getElementById('uploadSection').classList.add('hidden');
    document.getElementById('compareSection').classList.remove('is-visible');
    document.getElementById('dashboardSection').classList.add('is-visible');

    renderDashboard();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function showUploadScreen(targetMode) {
    document.getElementById('introSection').classList.remove('hidden');
    document.getElementById('uploadSection').classList.remove('hidden');
    document.getElementById('dashboardSection').classList.remove('is-visible');
    document.getElementById('compareSection').classList.remove('is-visible');
    showUploadAlert('');
    if (targetMode) setUploadMode(targetMode);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /* ========================================================================
     Dashboard Rendering
     ======================================================================== */

  function getActiveTabRawList() {
    if (!state.dataset) return [];
    const protectedSet = Storage.getProtectedSet();

    if (state.activeTab === 'protected') {
      // Gather all known accounts that are currently in the protected list
      const allMap = new Map();
      for (const list of [
        state.dataset.lists.notFollowingBack,
        state.dataset.lists.mutuals,
        state.dataset.lists.fans,
        state.dataset.lists.pending
      ]) {
        for (const acc of list) {
          if (protectedSet.has(acc.key) && !allMap.has(acc.key)) {
            allMap.set(acc.key, acc);
          }
        }
      }
      // Also include protected keys saved from previous sessions even if not in current upload
      for (const key of protectedSet) {
        if (!allMap.has(key)) {
          allMap.set(key, {
            key,
            username: key,
            url: Parser.buildProfileUrl(key),
            timestamp: null,
            dateText: null
          });
        }
      }
      return Array.from(allMap.values());
    }

    if (state.activeTab === 'hiddenConnections') {
      return state.dataset.lists[state.hiddenSubTab] || [];
    }

    return state.dataset.lists[state.activeTab] || [];
  }

  function getAgeCutoffUnix(ageFilter) {
    const nowSec = Math.floor(Date.now() / 1000);
    const day = 86400;
    if (ageFilter === '6m') return nowSec - 180 * day;
    if (ageFilter === '1y') return nowSec - 365 * day;
    if (ageFilter === '2y') return nowSec - 730 * day;
    return null;
  }

  function getFilteredAndSortedAccounts() {
    const raw = getActiveTabRawList();
    const protectedSet = Storage.getProtectedSet();
    const unfollowedSet = Storage.getUnfollowedSet();
    const visitedSet = Storage.getVisitedSet();
    const q = state.searchQuery.trim().toLowerCase().replace(/^@/, '');
    const ageCutoff = getAgeCutoffUnix(state.ageFilter);

    let list = raw.filter((acc) => {
      if (q && !acc.key.includes(q)) return false;

      if (ageCutoff !== null) {
        if (!acc.timestamp || acc.timestamp > ageCutoff) return false;
      }

      if (state.activeTab !== 'protected' && state.activeTab !== 'hiddenConnections' && state.hideProtected && protectedSet.has(acc.key)) {
        return false;
      }

      if (state.activeTab === 'notFollowingBack' || state.activeTab === 'pending') {
        const isDone = unfollowedSet.has(acc.key);
        const isVisited = visitedSet.has(acc.key);
        if (state.statusFilter === 'todo' && isDone) return false;
        if (state.statusFilter === 'visited' && !isVisited) return false;
        if (state.statusFilter === 'done' && !isDone) return false;
      }

      return true;
    });

    list = list.slice().sort((a, b) => {
      if (state.sortBy === 'az') return a.key.localeCompare(b.key);
      if (state.sortBy === 'za') return b.key.localeCompare(a.key);

      const tsA = a.timestamp || 0;
      const tsB = b.timestamp || 0;
      if (tsA !== tsB) {
        if (state.sortBy === 'oldest') {
          if (!tsA) return 1;
          if (!tsB) return -1;
          return tsA - tsB;
        }
        if (state.sortBy === 'newest') {
          return tsB - tsA;
        }
      }
      return a.key.localeCompare(b.key);
    });

    return list;
  }

  function renderDashboard() {
    if (!state.dataset) return;
    const { counts, lists, diff } = state.dataset;
    const protectedSet = Storage.getProtectedSet();
    const unfollowedSet = Storage.getUnfollowedSet();

    // Source Header & Chips
    document.getElementById('sourceTitle').textContent = state.isDemo
      ? t('demoSourceName')
      : state.sourceName;

    const chipsEl = document.getElementById('detectedChips');
    chipsEl.innerHTML = state.detectedFiles
      .slice(0, 5)
      .map((name) => '<span class="chip">' + escapeHtml(name) + '</span>')
      .join('') + (state.detectedFiles.length > 5
        ? '<span class="chip">+' + (state.detectedFiles.length - 5) + '</span>'
        : '');

    // KPI Stats
    document.getElementById('statFollowing').textContent = formatNumber(counts.following);
    document.getElementById('statRatioSub').textContent = t('statRatio', { r: counts.ratio });

    document.getElementById('statFollowers').textContent = formatNumber(counts.followers);
    document.getElementById('statFollowersSub').textContent = state.isDemo ? 'Demo' : 'Instagram';

    const remainingNotBack = lists.notFollowingBack.filter(
      (a) => !unfollowedSet.has(a.key) && !protectedSet.has(a.key)
    ).length;

    document.getElementById('statNotBack').textContent = formatNumber(counts.notFollowingBack);
    document.getElementById('statRemainingSub').textContent = t('statRemaining', {
      n: formatNumber(remainingNotBack)
    });

    const mutualPct = counts.following > 0
      ? Math.round((counts.mutuals / counts.following) * 100)
      : 0;
    document.getElementById('statMutuals').textContent = formatNumber(counts.mutuals);
    document.getElementById('statMutualPctSub').textContent = t('statMutualPct', { p: mutualPct });

    document.getElementById('statFans').textContent = formatNumber(counts.fans);

    // Close Friends Alert Strip (Close Friends who don't follow back)
    const cfStrip = document.getElementById('closeFriendsAlertStrip');
    if (cfStrip) {
      if (counts.closeFriendsAlert > 0) {
        cfStrip.classList.add('is-visible');
        document.getElementById('closeFriendsAlertTitle').textContent =
          counts.closeFriendsAlert === 1
            ? t('cfAlertTitleSingle')
            : t('cfAlertTitle', { n: formatNumber(counts.closeFriendsAlert) });
      } else {
        cfStrip.classList.remove('is-visible');
      }
    }

    // Historical Diff Strip
    const diffStrip = document.getElementById('diffStrip');
    if (diff && (diff.lostFollowers.length > 0 || diff.gainedFollowers.length > 0)) {
      diffStrip.classList.add('is-visible');
      document.getElementById('diffTitleText').textContent = t('diffTitle', {
        date: formatMsDate(diff.previousDate)
      });
      document.getElementById('diffLostBadge').textContent = t('diffLost', {
        n: formatNumber(diff.lostFollowers.length)
      });
      document.getElementById('diffGainedBadge').textContent = t('diffGained', {
        n: formatNumber(diff.gainedFollowers.length)
      });
    } else {
      diffStrip.classList.remove('is-visible');
    }

    // Tab counts & visibility
    document.getElementById('tabCountNotBack').textContent = formatNumber(counts.notFollowingBack);
    document.getElementById('tabCountMutuals').textContent = formatNumber(counts.mutuals);
    document.getElementById('tabCountFans').textContent = formatNumber(counts.fans);
    document.getElementById('tabCountPending').textContent = formatNumber(counts.pending);
    document.getElementById('tabCountHidden').textContent = formatNumber(counts.hiddenTotal);
    document.getElementById('tabCountProtected').textContent = formatNumber(protectedSet.size);

    const pendingBtn = document.getElementById('tabPendingBtn');
    pendingBtn.classList.toggle('hidden', counts.pending === 0);

    const hiddenBtn = document.getElementById('tabHiddenBtn');
    hiddenBtn.classList.toggle('hidden', counts.hiddenTotal === 0);

    document.querySelectorAll('#dashboardSection .tab-btn[data-tab]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.tab === state.activeTab);
    });

    // Show status filters primarily for actionable tabs; show hidden sub-category pills for hiddenConnections
    const isHiddenTab = state.activeTab === 'hiddenConnections';
    const isActionableTab = state.activeTab === 'notFollowingBack' || state.activeTab === 'pending';

    document.getElementById('statusFilterGroup').classList.toggle('hidden', isHiddenTab);
    document.querySelectorAll('#statusFilterGroup [data-status]').forEach((btn) => {
      btn.classList.toggle('hidden', !isActionableTab);
      btn.classList.toggle('is-active', btn.dataset.status === state.statusFilter);
    });

    const hideProtBtn = document.getElementById('hideProtectedToggle');
    hideProtBtn.classList.toggle('hidden', state.activeTab === 'protected' || isHiddenTab);
    hideProtBtn.classList.toggle('is-active', state.hideProtected);

    const hiddenGroup = document.getElementById('hiddenFilterGroup');
    hiddenGroup.classList.toggle('hidden', !isHiddenTab);
    if (isHiddenTab) {
      const catMeta = [
        ['closeFriendsAlert', 'hiddenCatCfAlert'],
        ['closeFriendsAll', 'hiddenCatCfAll'],
        ['recentlyUnfollowed', 'hiddenCatRecentUnf'],
        ['blocked', 'hiddenCatBlocked'],
        ['restricted', 'hiddenCatRestricted'],
        ['hiddenStories', 'hiddenCatStories']
      ];
      catMeta.forEach(([catKey, labelKey]) => {
        const pill = hiddenGroup.querySelector('[data-hidden-cat="' + catKey + '"]');
        if (!pill) return;
        const c = counts[catKey] || 0;
        pill.classList.toggle('hidden', c === 0);
        pill.classList.toggle('is-active', state.hiddenSubTab === catKey);
        pill.textContent = t(labelKey) + ' (' + formatNumber(c) + ')';
      });
    }

    renderSessionMeter();
    renderAccountsList();
  }

  function renderSessionMeter() {
    const count = Storage.getSessionCount();
    const pct = Math.min(100, Math.round((count / SAFE_HOURLY_LIMIT) * 100));

    document.getElementById('sessionCountText').textContent = count + ' / ' + SAFE_HOURLY_LIMIT;

    const fill = document.getElementById('sessionProgressFill');
    fill.style.width = pct + '%';
    fill.classList.remove('is-warn', 'is-danger');

    const statusEl = document.getElementById('sessionStatusLabel');
    if (count >= SAFE_HOURLY_LIMIT) {
      fill.classList.add('is-danger');
      statusEl.textContent = t('sessionDanger');
      statusEl.style.color = 'var(--status-danger)';
    } else if (count >= Math.floor(SAFE_HOURLY_LIMIT * 0.72)) {
      fill.classList.add('is-warn');
      statusEl.textContent = t('sessionWarn');
      statusEl.style.color = 'var(--accent-yellow)';
    } else {
      statusEl.textContent = t('sessionSafe');
      statusEl.style.color = 'var(--status-success)';
    }
  }

  function renderAccountsList() {
    const container = document.getElementById('accountsList');
    const filtered = getFilteredAndSortedAccounts();
    const total = filtered.length;
    const shownList = filtered.slice(0, state.visibleLimit);

    const protectedSet = Storage.getProtectedSet();
    const unfollowedSet = Storage.getUnfollowedSet();
    const visitedSet = Storage.getVisitedSet();

    if (total === 0) {
      container.innerHTML =
        '<div class="empty-state">' +
        '<h4>' + escapeHtml(t('emptyTitle')) + '</h4>' +
        '<p>' + escapeHtml(t('emptyDesc')) + '</p>' +
        '</div>';
    } else {
      const htmlParts = shownList.map((acc) => {
        const isProtected = protectedSet.has(acc.key);
        const isDone = unfollowedSet.has(acc.key);
        const isVisited = visitedSet.has(acc.key);

        const cardClasses = ['account-card'];
        if (isDone) cardClasses.push('is-unfollowed');
        else if (isProtected) cardClasses.push('is-protected');
        else if (isVisited) cardClasses.push('is-visited');

        const initials = acc.username.slice(0, 2);
        const formattedDate = formatUnixDate(acc.timestamp, acc.dateText);

        const tags = [];
        if (acc.isNewUnfollower) {
          tags.push('<span class="status-tag tag-new-unfollower">' + escapeHtml(t('newUnfollowerTag')) + '</span>');
        }
        if (isDone) {
          tags.push('<span class="status-tag tag-done">' + escapeHtml(t('doneTag')) + '</span>');
        } else if (isVisited) {
          tags.push('<span class="status-tag tag-visited">' + escapeHtml(t('visitedTag')) + '</span>');
        }
        if (isProtected) {
          tags.push('<span class="status-tag tag-protected">' + escapeHtml(t('protectedTag')) + '</span>');
        }
        if (acc.hiddenCategory === 'closeFriendsAlert') {
          tags.push('<span class="status-tag tag-new-unfollower">' + escapeHtml(t('tagCfNotFollowing')) + '</span>');
        } else if (acc.hiddenCategory === 'recentlyUnfollowed') {
          tags.push('<span class="status-tag tag-visited">' + escapeHtml(t('tagRecentlyUnfollowed')) + '</span>');
        } else if (acc.hiddenCategory === 'blocked') {
          tags.push('<span class="status-tag tag-new-unfollower">' + escapeHtml(t('tagBlocked')) + '</span>');
        } else if (acc.hiddenCategory === 'restricted') {
          tags.push('<span class="status-tag tag-protected">' + escapeHtml(t('tagRestricted')) + '</span>');
        } else if (acc.hiddenCategory === 'hiddenStories') {
          tags.push('<span class="status-tag tag-visited">' + escapeHtml(t('tagHiddenStory')) + '</span>');
        } else if (acc.isCloseFriend) {
          tags.push('<span class="status-tag tag-done">' + escapeHtml(t('closeFriendTag')) + '</span>');
        }

        const safeHandle = escapeHtml(acc.username);
        const safeKey = escapeHtml(acc.key);
        const safeUrl = escapeHtml(acc.url);

        return (
          '<article class="' + cardClasses.join(' ') + '" data-key="' + safeKey + '">' +
            '<div class="account-main">' +
              '<div class="account-avatar" aria-hidden="true">' + escapeHtml(initials) + '</div>' +
              '<div class="account-info">' +
                '<div class="account-handle-row">' +
                  '<a href="' + safeUrl + '" target="_blank" rel="noopener noreferrer" class="account-handle" data-action="visit" data-key="' + safeKey + '">@' + safeHandle + '</a>' +
                '</div>' +
                '<div class="account-meta">' +
                  (formattedDate ? '<span>' + escapeHtml(t('followedSince', { date: formattedDate })) + '</span>' : '') +
                  tags.join('') +
                '</div>' +
              '</div>' +
            '</div>' +

            '<div class="account-actions">' +
              '<button type="button" class="icon-btn" data-action="copy" data-url="' + safeUrl + '" title="' + escapeHtml(t('tooltipCopyLink')) + '" aria-label="' + escapeHtml(t('tooltipCopyLink')) + '">' +
                '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>' +
              '</button>' +

              '<button type="button" class="icon-btn ' + (isProtected ? 'is-active-protect' : '') + '" data-action="protect" data-key="' + safeKey + '" data-username="' + safeHandle + '" title="' + escapeHtml(isProtected ? t('tooltipUnprotect') : t('tooltipProtect')) + '" aria-label="' + escapeHtml(t('tooltipProtect')) + '">' +
                '<svg viewBox="0 0 24 24" fill="' + (isProtected ? 'currentColor' : 'none') + '" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path></svg>' +
              '</button>' +

              '<button type="button" class="icon-btn ' + (isDone ? 'is-active-done' : '') + '" data-action="done" data-key="' + safeKey + '" title="' + escapeHtml(isDone ? t('tooltipUndoDone') : t('tooltipMarkDone')) + '" aria-label="' + escapeHtml(t('tooltipMarkDone')) + '">' +
                '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>' +
              '</button>' +

              '<a href="' + safeUrl + '" target="_blank" rel="noopener noreferrer" class="open-ig-btn" data-action="visit" data-key="' + safeKey + '">' +
                '<span>' + escapeHtml(t('openProfile')) + '</span>' +
                '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path><polyline points="15 3 21 3 21 9"></polyline><line x1="10" y1="14" x2="21" y2="3"></line></svg>' +
              '</a>' +
            '</div>' +
          '</article>'
        );
      });

      container.innerHTML = htmlParts.join('');
    }

    // Pagination footer
    document.getElementById('listMetaText').textContent = t('showingCount', {
      shown: formatNumber(shownList.length),
      total: formatNumber(total)
    });

    const paginationEl = document.getElementById('paginationActions');
    if (total > shownList.length) {
      const remaining = total - shownList.length;
      const nextStep = Math.min(PAGE_SIZE, remaining);
      paginationEl.innerHTML =
        '<button type="button" class="btn btn-secondary btn-sm" id="loadMoreBtn">' +
          escapeHtml(t('loadMore', { n: formatNumber(nextStep) })) +
        '</button>' +
        (remaining > PAGE_SIZE
          ? '<button type="button" class="btn btn-ghost btn-sm" id="showAllBtn">' +
              escapeHtml(t('showAll', { n: formatNumber(total) })) +
            '</button>'
          : '');
    } else {
      paginationEl.innerHTML = '';
    }
  }

  /* ========================================================================
     Actions: Batch Open, Copy, Export CSV, Backup
     ======================================================================== */

  function updateBatchButtonText() {
    const sel = document.getElementById('batchSizeSelect');
    const txt = document.getElementById('batchOpenBtnText');
    if (sel && txt) {
      txt.textContent = t('batchBtn', { n: sel.value });
    }
  }

  function handleBatchOpen() {
    const count = parseInt(document.getElementById('batchSizeSelect').value, 10) || 5;
    const unfollowedSet = Storage.getUnfollowedSet();
    const visitedSet = Storage.getVisitedSet();
    const protectedSet = Storage.getProtectedSet();

    const filtered = getFilteredAndSortedAccounts();
    // Prefer accounts not yet visited and not yet marked done
    let candidates = filtered.filter(
      (a) => !unfollowedSet.has(a.key) && !visitedSet.has(a.key) && !protectedSet.has(a.key)
    );
    if (candidates.length === 0) {
      candidates = filtered.filter((a) => !unfollowedSet.has(a.key) && !protectedSet.has(a.key));
    }

    const batch = candidates.slice(0, count);
    if (batch.length === 0) {
      showToast(t('toastBatchEmpty'));
      return;
    }

    let opened = 0;
    for (const acc of batch) {
      const win = window.open(acc.url, '_blank', 'noopener,noreferrer');
      Storage.markVisited(acc.key);
      Storage.recordSessionAction(acc.key);
      if (win) opened++;
    }

    renderDashboard();

    if (opened < batch.length) {
      showToast(t('batchPopupTip'));
    } else {
      showToast(t('toastBatchOpened', { n: batch.length }));
    }
  }

  async function copyToClipboard(text) {
    try {
      await navigator.clipboard.writeText(text);
      showToast(t('toastCopied'));
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      showToast(t('toastCopied'));
    }
  }

  function handleCopyAllLinks() {
    const filtered = getFilteredAndSortedAccounts();
    if (!filtered.length) return;
    const text = filtered.map((a) => a.url).join('\n');
    copyToClipboard(text);
  }

  function downloadFile(filename, content, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function handleExportCsv() {
    const filtered = getFilteredAndSortedAccounts();
    if (!filtered.length) return;

    const protectedSet = Storage.getProtectedSet();
    const unfollowedSet = Storage.getUnfollowedSet();
    const visitedSet = Storage.getVisitedSet();

    const csvEscape = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    const header = ['username', 'profile_url', 'followed_since', 'visited', 'unfollowed', 'protected'];
    const rows = [header.join(',')];

    for (const acc of filtered) {
      rows.push([
        csvEscape(acc.username),
        csvEscape(acc.url),
        csvEscape(formatUnixDate(acc.timestamp, acc.dateText) || ''),
        visitedSet.has(acc.key) ? 'yes' : 'no',
        unfollowedSet.has(acc.key) ? 'yes' : 'no',
        protectedSet.has(acc.key) ? 'yes' : 'no'
      ].join(','));
    }

    // UTF-8 BOM so Excel opens Spanish characters cleanly
    const csvContent = '\uFEFF' + rows.join('\r\n');
    const dateStamp = new Date().toISOString().slice(0, 10);
    downloadFile('verinauta_' + state.activeTab + '_' + dateStamp + '.csv', csvContent, 'text/csv;charset=utf-8');
    showToast(t('toastCsvExported', { n: formatNumber(filtered.length) }));
  }

  /* ========================================================================
     Feature 2: 2-ZIP Comparator (Old Export vs. Recent Export)
     ======================================================================== */

  async function extractBucketsFromFileList(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return null;

    const zipFile = files.find((f) => f.name.toLowerCase().endsWith('.zip'));
    if (zipFile) {
      const res = await Parser.parseInstagramZip(zipFile);
      return { buckets: res.buckets, name: res.sourceName };
    }

    const following = new Map();
    const followers = new Map();
    for (const file of files) {
      const text = await file.text();
      const bucket = Parser.classifyFilePath(file.name);
      const parsed = Parser.parseAnyFileText(file.name, text);
      if (parsed.size === 0) continue;
      if (bucket === 'following') Parser.mergeMaps(following, parsed);
      else if (bucket === 'followers') Parser.mergeMaps(followers, parsed);
      else Parser.mergeMaps(followers, parsed);
    }
    return {
      buckets: { following, followers },
      name: files.length === 1 ? files[0].name : t('filesSourceName')
    };
  }

  async function handleCompareSlotFiles(which, fileList) {
    showUploadAlert('');
    try {
      const parsed = await extractBucketsFromFileList(fileList);
      if (!parsed || parsed.buckets.followers.size === 0) {
        showUploadAlert(t('errCompareNeedFollowers'), 'error');
        return;
      }
      state.compareSlots[which] = parsed;
      updateCompareSlotsUI();
    } catch (err) {
      console.error(err);
      showUploadAlert(t('errZipGeneric'), 'error');
    }
  }

  function updateCompareSlotsUI() {
    const oldSlot = document.getElementById('compareOldSlot');
    const newSlot = document.getElementById('compareNewSlot');
    const oldStatus = document.getElementById('compareOldStatus');
    const newStatus = document.getElementById('compareNewStatus');
    const runBtn = document.getElementById('runCompareBtn');
    if (!oldSlot || !newSlot) return;

    const oldData = state.compareSlots.old;
    const newData = state.compareSlots.new;

    oldSlot.classList.toggle('is-loaded', Boolean(oldData));
    newSlot.classList.toggle('is-loaded', Boolean(newData));

    oldStatus.textContent = oldData
      ? t('compareSlotLoaded', {
          fwr: formatNumber(oldData.buckets.followers.size),
          fwg: formatNumber(oldData.buckets.following.size)
        })
      : t('slotPending');

    newStatus.textContent = newData
      ? t('compareSlotLoaded', {
          fwr: formatNumber(newData.buckets.followers.size),
          fwg: formatNumber(newData.buckets.following.size)
        })
      : t('slotPending');

    if (runBtn) {
      runBtn.disabled = !(oldData && newData);
    }
  }

  function openCompareResult(oldBuckets, newBuckets, oldName, newName) {
    state.compareResult = Parser.compareTwoExports(oldBuckets, newBuckets, oldName, newName);
    state.compareTab = 'lostFollowers';
    state.compareSearch = '';

    const cmpSearch = document.getElementById('compareSearchInput');
    if (cmpSearch) cmpSearch.value = '';

    document.getElementById('introSection').classList.add('hidden');
    document.getElementById('uploadSection').classList.add('hidden');
    document.getElementById('dashboardSection').classList.remove('is-visible');
    document.getElementById('compareSection').classList.add('is-visible');

    renderCompareDashboard();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function handleRunCompare() {
    if (!state.compareSlots.old || !state.compareSlots.new) return;
    openCompareResult(
      state.compareSlots.old.buckets,
      state.compareSlots.new.buckets,
      state.compareSlots.old.name,
      state.compareSlots.new.name
    );
  }

  function handleDemoCompare() {
    showUploadAlert('');
    const demo = Parser.createDemoCompareBuckets();
    openCompareResult(demo.oldBuckets, demo.newBuckets, demo.oldName, demo.newName);
    showToast(t('toastCompareDemoLoaded'));
  }

  function getFilteredCompareList() {
    if (!state.compareResult) return [];
    const raw = state.compareResult.lists[state.compareTab] || [];
    const q = state.compareSearch.trim().toLowerCase().replace(/^@/, '');
    if (!q) return raw;
    return raw.filter((acc) => acc.key.includes(q));
  }

  function renderCompareDashboard() {
    if (!state.compareResult) return;
    const { oldName, newName, summary } = state.compareResult;

    const chipsEl = document.getElementById('compareHeaderChips');
    if (chipsEl) {
      chipsEl.innerHTML =
        '<span class="chip">' + escapeHtml(oldName) + '</span>' +
        '<span class="chip chip-accent">→</span>' +
        '<span class="chip">' + escapeHtml(newName) + '</span>';
    }

    document.getElementById('cmpStatLost').textContent = formatNumber(summary.lostCount);
    document.getElementById('cmpStatGained').textContent = formatNumber(summary.gainedCount);
    document.getElementById('cmpStatRenamed').textContent = formatNumber(summary.renamedCount);
    document.getElementById('cmpStatYouUnf').textContent = formatNumber(summary.youUnfollowedCount);

    const deltaSub = document.getElementById('cmpDeltaSub');
    if (deltaSub) {
      if (summary.followersDelta > 0) deltaSub.textContent = t('cmpDeltaPos', { n: formatNumber(summary.followersDelta) });
      else if (summary.followersDelta < 0) deltaSub.textContent = t('cmpDeltaNeg', { n: formatNumber(summary.followersDelta) });
      else deltaSub.textContent = t('cmpDeltaZero');
    }

    const rangeSub = document.getElementById('cmpFollowersRangeSub');
    if (rangeSub) {
      rangeSub.textContent = t('cmpFollowersRange', {
        old: formatNumber(summary.oldFollowers),
        new: formatNumber(summary.newFollowers)
      });
    }

    document.getElementById('cmpTabCountLost').textContent = formatNumber(summary.lostCount);
    document.getElementById('cmpTabCountGained').textContent = formatNumber(summary.gainedCount);
    document.getElementById('cmpTabCountRenamed').textContent = formatNumber(summary.renamedCount);
    document.getElementById('cmpTabCountYouUnf').textContent = formatNumber(summary.youUnfollowedCount);

    document.querySelectorAll('#compareSection .tab-btn[data-cmp-tab]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.cmpTab === state.compareTab);
    });

    renderCompareList();
  }

  function renderCompareList() {
    const container = document.getElementById('compareList');
    const filtered = getFilteredCompareList();
    document.getElementById('compareMetaText').textContent = t('cmpMetaCount', {
      n: formatNumber(filtered.length)
    });

    if (!filtered.length) {
      container.innerHTML =
        '<div class="empty-state">' +
        '<h4>' + escapeHtml(t('emptyTitle')) + '</h4>' +
        '<p>' + escapeHtml(t('emptyDesc')) + '</p>' +
        '</div>';
      return;
    }

    container.innerHTML = filtered.map((acc) => {
      const safeHandle = escapeHtml(acc.username);
      const safeUrl = escapeHtml(acc.url);
      const initials = escapeHtml(acc.username.slice(0, 2));
      const tags = [];

      if (state.compareTab === 'lostFollowers' || state.compareTab === 'possibleRenamed') {
        if (acc.possibleRenamed) {
          tags.push('<span class="status-tag tag-protected">' + escapeHtml(t('cmpTagPossibleRenamed')) + '</span>');
        } else if (acc.stillFollowing) {
          tags.push('<span class="status-tag tag-new-unfollower">' + escapeHtml(t('cmpTagStillFollowing')) + '</span>');
        }
      } else if (state.compareTab === 'gainedFollowers' && acc.youFollow) {
        tags.push('<span class="status-tag tag-done">' + escapeHtml(t('cmpTagYouFollow')) + '</span>');
      } else if (state.compareTab === 'youUnfollowed' && acc.stillFollowsYou) {
        tags.push('<span class="status-tag tag-visited">' + escapeHtml(t('cmpTagStillFollowsYou')) + '</span>');
      }

      return (
        '<article class="account-card">' +
          '<div class="account-main">' +
            '<div class="account-avatar" aria-hidden="true">' + initials + '</div>' +
            '<div class="account-info">' +
              '<div class="account-handle-row">' +
                '<a href="' + safeUrl + '" target="_blank" rel="noopener noreferrer" class="account-handle">@' + safeHandle + '</a>' +
              '</div>' +
              '<div class="account-meta">' + tags.join('') + '</div>' +
            '</div>' +
          '</div>' +
          '<div class="account-actions">' +
            '<button type="button" class="icon-btn" data-cmp-copy="' + safeUrl + '" title="' + escapeHtml(t('tooltipCopyLink')) + '" aria-label="' + escapeHtml(t('tooltipCopyLink')) + '">' +
              '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>' +
            '</button>' +
            '<a href="' + safeUrl + '" target="_blank" rel="noopener noreferrer" class="open-ig-btn">' +
              '<span>' + escapeHtml(t('openProfile')) + '</span>' +
              '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path><polyline points="15 3 21 3 21 9"></polyline><line x1="10" y1="14" x2="21" y2="3"></line></svg>' +
            '</a>' +
          '</div>' +
        '</article>'
      );
    }).join('');
  }

  function handleExportCompareCsv() {
    const filtered = getFilteredCompareList();
    if (!filtered.length) return;
    const csvEscape = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    const rows = ['username,profile_url,category'];
    for (const acc of filtered) {
      rows.push([csvEscape(acc.username), csvEscape(acc.url), csvEscape(state.compareTab)].join(','));
    }
    const dateStamp = new Date().toISOString().slice(0, 10);
    downloadFile('verinauta_compare_' + state.compareTab + '_' + dateStamp + '.csv', '\uFEFF' + rows.join('\r\n'), 'text/csv;charset=utf-8');
    showToast(t('toastCsvExported', { n: formatNumber(filtered.length) }));
  }

  /* ========================================================================
     Feature 3: Transparent Instagram Giveaway Picker & 9:16 Story PNG
     ======================================================================== */

  function getGiveawayParsedState() {
    const raw = (document.getElementById('giveawayParticipants') || {}).value || '';
    const dedupe = Boolean((document.getElementById('giveawayDedupe') || {}).checked);
    const requireFollower = Boolean((document.getElementById('giveawayRequireFollower') || {}).checked);
    const excludeRaw = (document.getElementById('giveawayExclude') || {}).value || '';

    return Giveaway.parseParticipants(raw, {
      dedupe,
      requireFollower,
      followersSet: state.giveawayFollowersSet,
      excludeRaw
    });
  }

  function syncGiveawayFollowerUI() {
    const statusEl = document.getElementById('giveawayFollowerStatus');
    const checkEl = document.getElementById('giveawayRequireFollower');
    if (!statusEl) return;

    const count = state.giveawayFollowersSet ? state.giveawayFollowersSet.size : 0;
    if (count > 0) {
      statusEl.textContent = t('giveawayFollowersLinked', { n: formatNumber(count) });
      statusEl.className = 'chip chip-success';
    } else {
      statusEl.textContent = t('giveawayNoFollowers');
      statusEl.className = 'chip';
      if (checkEl && checkEl.checked) {
        checkEl.checked = false;
      }
    }
  }

  function updateGiveawayLiveStats() {
    const el = document.getElementById('giveawayLiveStats');
    if (!el) return;
    const parsed = getGiveawayParsedState();
    let msg = t('giveawayStatsSummary', {
      valid: formatNumber(parsed.entries.length),
      unique: formatNumber(parsed.uniqueCount)
    });
    if (parsed.followerCheckActive && parsed.nonFollowerCount > 0) {
      msg += t('giveawayStatsFiltered', { nf: formatNumber(parsed.nonFollowerCount) });
    }
    el.textContent = msg;
  }

  async function handleLoadGiveawayFollowers(fileList) {
    showUploadAlert('');
    try {
      const res = await extractBucketsFromFileList(fileList);
      if (!res || res.buckets.followers.size === 0) {
        showUploadAlert(t('errCompareNeedFollowers'), 'error');
        return;
      }
      state.giveawayFollowersSet = new Set(res.buckets.followers.keys());
      const chk = document.getElementById('giveawayRequireFollower');
      if (chk) chk.checked = true;
      syncGiveawayFollowerUI();
      updateGiveawayLiveStats();
      showToast(t('toastGiveawayFollowersLoaded', { n: formatNumber(state.giveawayFollowersSet.size) }));
    } catch (err) {
      console.error(err);
      showUploadAlert(t('errZipGeneric'), 'error');
    }
  }

  function handleGiveawayDemo() {
    showUploadAlert('');
    const demoBuckets = Parser.createDemoBuckets();
    if (!state.giveawayFollowersSet || state.giveawayFollowersSet.size === 0) {
      state.giveawayFollowersSet = new Set(demoBuckets.followers.keys());
      syncGiveawayFollowerUI();
    }
    const chk = document.getElementById('giveawayRequireFollower');
    if (chk && state.giveawayFollowersSet && state.giveawayFollowersSet.size > 0) {
      chk.checked = true;
    }

    const ta = document.getElementById('giveawayParticipants');
    const titleEl = document.getElementById('giveawayTitle');
    const hostEl = document.getElementById('giveawayHost');

    if (ta) {
      ta.value = [
        '@martu.fotografia ¡Participo! 🎉',
        '@lucas.dev.ar Yo quiero participar',
        '@sofia.arquitectura @gaston.musica',
        '@camila.ilustra Participando ✨',
        '@nico.filmmaker',
        '@valen.ceramica',
        '@tomas.ux',
        '@agus.creativa',
        '@fede.product',
        '@juli.diseno',
        '@cuenta_que_no_me_sigue_ejemplo',
        '@martu.fotografia (comentario duplicado)'
      ].join('\n');
    }
    if (titleEl && !titleEl.value.trim()) {
      titleEl.value = state.lang === 'en' ? 'VeriNauta Anniversary Giveaway' : 'Sorteo Aniversario VeriNauta';
    }
    if (hostEl && !hostEl.value.trim()) {
      hostEl.value = '@joapps.ok';
    }

    updateGiveawayLiveStats();
  }

  function renderGiveawayResultView() {
    const res = state.giveawayLastResult;
    if (!res) return;

    document.getElementById('giveawayEmptyState').classList.add('hidden');
    document.getElementById('giveawayDrawingState').classList.add('hidden');
    document.getElementById('giveawayResultsState').classList.remove('hidden');

    document.getElementById('giveawayResultCode').textContent = 'ID: ' + res.code;

    const winnersEl = document.getElementById('giveawayWinnersList');
    winnersEl.innerHTML = res.winners.map((w, idx) => (
      '<div class="giveaway-winner-card">' +
        '<div class="giveaway-winner-left">' +
          '<span class="giveaway-rank">#' + (idx + 1) + '</span>' +
          '<div style="min-width:0;">' +
            '<a href="' + escapeHtml(w.url) + '" target="_blank" rel="noopener noreferrer" class="account-handle">@' + escapeHtml(w.username) + '</a>' +
            (w.verifiedFollower
              ? '<div style="margin-top:2px;"><span class="status-tag tag-done">✓ ' + escapeHtml(t('giveawayVerifiedBadge')) + '</span></div>'
              : '') +
          '</div>' +
        '</div>' +
        '<a href="' + escapeHtml(w.url) + '" target="_blank" rel="noopener noreferrer" class="open-ig-btn">' +
          '<span>' + escapeHtml(t('openProfile')) + '</span>' +
        '</a>' +
      '</div>'
    )).join('');

    const altWrap = document.getElementById('giveawayAlternatesWrap');
    const altList = document.getElementById('giveawayAlternatesList');
    if (res.alternates.length > 0) {
      altWrap.classList.remove('hidden');
      altList.innerHTML = res.alternates.map((a, i) => (
        '<a href="' + escapeHtml(a.url) + '" target="_blank" rel="noopener noreferrer" class="chip">' +
          (i + 1) + '. @' + escapeHtml(a.username) +
        '</a>'
      )).join('');
    } else {
      altWrap.classList.add('hidden');
    }

    const canvas = document.getElementById('giveawayStoryCanvas');
    Giveaway.renderStoryCertificate(canvas, {
      ...res,
      lang: state.lang
    });
  }

  let giveawayAnimTimer = null;

  function handleRunGiveaway() {
    showUploadAlert('');
    const requireChk = document.getElementById('giveawayRequireFollower');
    if (requireChk && requireChk.checked && (!state.giveawayFollowersSet || state.giveawayFollowersSet.size === 0)) {
      showUploadAlert(t('errGiveawayNoFollowersLoaded'), 'warning');
      return;
    }

    const parsed = getGiveawayParsedState();
    if (parsed.rawCount === 0) {
      showUploadAlert(t('errGiveawayEmpty'), 'error');
      return;
    }
    if (parsed.entries.length === 0) {
      showUploadAlert(t('errGiveawayNoneLeft'), 'warning');
      return;
    }

    const winnerCount = document.getElementById('giveawayWinnersCount').value;
    const altCount = document.getElementById('giveawayAlternatesCount').value;
    const title = (document.getElementById('giveawayTitle').value || '').trim();
    const host = (document.getElementById('giveawayHost').value || '').trim();

    const draw = Giveaway.pickWinners(parsed.entries, winnerCount, altCount);
    state.giveawayLastResult = {
      ...draw,
      title,
      host,
      validCount: parsed.entries.length,
      uniqueCount: parsed.uniqueCount,
      followerCheckActive: parsed.followerCheckActive
    };

    // Short suspense shuffle animation
    clearInterval(giveawayAnimTimer);
    document.getElementById('giveawayEmptyState').classList.add('hidden');
    document.getElementById('giveawayResultsState').classList.add('hidden');
    document.getElementById('giveawayDrawingState').classList.remove('hidden');

    const shuffleEl = document.getElementById('giveawayShuffleHandle');
    let ticks = 0;
    giveawayAnimTimer = setInterval(() => {
      const sample = parsed.entries[Math.floor(Math.random() * parsed.entries.length)];
      if (shuffleEl && sample) shuffleEl.textContent = '@' + sample.username;
      ticks++;
      if (ticks >= 12) {
        clearInterval(giveawayAnimTimer);
        renderGiveawayResultView();
        showToast(t('toastGiveawayDone'));
      }
    }, 75);
  }

  function handleDownloadStoryPng() {
    if (!state.giveawayLastResult) return;
    const canvas = document.getElementById('giveawayStoryCanvas');
    if (!canvas) return;
    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = 'verinauta_sorteo_' + state.giveawayLastResult.code.toLowerCase() + '.png';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    showToast(t('toastGiveawayStorySaved'));
  }

  function handleCopyGiveawayWinners() {
    const res = state.giveawayLastResult;
    if (!res) return;
    const lines = res.winners.map((w, i) => '#' + (i + 1) + ' @' + w.username);
    if (res.alternates.length > 0) {
      lines.push('');
      lines.push(t('giveawayAlternatesHeading') + ':');
      res.alternates.forEach((a, i) => lines.push((i + 1) + '. @' + a.username));
    }
    lines.push('ID: ' + res.code + ' — verinauta.joapps.com.ar');
    copyToClipboard(lines.join('\n'));
  }

  /* ========================================================================
     Modals, Guide Video & Drag-and-Drop Helpers
     ======================================================================== */

  function updateGuideVideoTexts() {
    const cfg = GUIDE_VIDEOS[state.guidePlatform] || GUIDE_VIDEOS.mobile;
    const captionEl = document.getElementById('guideVideoCaption');
    const descEl = document.getElementById('guideVideoFallbackDesc');
    const pathEl = document.getElementById('guideVideoPathChip');

    if (captionEl) captionEl.textContent = t(cfg.captionKey);
    if (descEl) descEl.textContent = t('guideVideoMissingDesc');
    if (pathEl) pathEl.textContent = cfg.displayPath;
  }

  function pauseGuideVideo() {
    const video = document.getElementById('guideVideoPlayer');
    if (video && !video.paused) {
      video.pause();
    }
  }

  function setGuidePlatform(platform, forceReload) {
    const normalized = platform === 'desktop' ? 'desktop' : 'mobile';
    state.guidePlatform = normalized;

    document.querySelectorAll('.guide-platform-tab').forEach((btn) => {
      const active = btn.dataset.guidePlatform === normalized;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });

    updateGuideVideoTexts();

    const stage = document.getElementById('guideVideoStage');
    const video = document.getElementById('guideVideoPlayer');
    if (!stage || !video) return;

    if (!forceReload && state.guideVideoLoadedPlatform === normalized) {
      return;
    }

    pauseGuideVideo();
    state.guideVideoLoadedPlatform = normalized;
    const requestId = ++guideVideoRequestId;
    const cfg = GUIDE_VIDEOS[normalized];

    stage.classList.remove('is-unavailable');
    video.innerHTML = '';

    cfg.sources.forEach((srcCfg, idx) => {
      const sourceEl = document.createElement('source');
      sourceEl.src = srcCfg.src;
      sourceEl.type = srcCfg.type;

      if (idx === cfg.sources.length - 1) {
        sourceEl.addEventListener('error', () => {
          if (requestId === guideVideoRequestId) {
            stage.classList.add('is-unavailable');
          }
        });
      }

      video.appendChild(sourceEl);
    });

    video.load();
  }

  function openModal(id) {
    const el = document.getElementById(id);
    if (el) el.classList.add('is-open');
    if (id === 'guideModal') {
      setGuidePlatform(state.guidePlatform, false);
    }
  }

  function closeModal(id) {
    const el = document.getElementById(id);
    if (el) el.classList.remove('is-open');
    if (id === 'guideModal') {
      pauseGuideVideo();
    }
  }

  function bindDropzone(zoneEl, inputEl, onFiles) {
    if (!zoneEl || !inputEl) return;

    zoneEl.addEventListener('click', (e) => {
      if (e.target === inputEl) return;
      inputEl.click();
    });

    zoneEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        inputEl.click();
      }
    });

    inputEl.addEventListener('change', () => {
      if (inputEl.files && inputEl.files.length) {
        onFiles(inputEl.files);
        inputEl.value = '';
      }
    });

    ['dragenter', 'dragover'].forEach((evt) => {
      zoneEl.addEventListener(evt, (e) => {
        e.preventDefault();
        e.stopPropagation();
        zoneEl.classList.add('is-dragover');
      });
    });

    ['dragleave', 'drop'].forEach((evt) => {
      zoneEl.addEventListener(evt, (e) => {
        e.preventDefault();
        e.stopPropagation();
        zoneEl.classList.remove('is-dragover');
      });
    });

    zoneEl.addEventListener('drop', (e) => {
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
        onFiles(e.dataTransfer.files);
      }
    });
  }

  /* ========================================================================
     Event Wiring & Initialization
     ======================================================================== */

  function init() {
    // Language switcher
    document.querySelectorAll('.lang-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.lang = btn.dataset.lang === 'en' ? 'en' : 'es';
        Storage.setLang(state.lang);
        applyTranslations();
      });
    });

    // Brand click resets to upload view if dashboard or compare is open
    document.getElementById('brandResetLink').addEventListener('click', (e) => {
      e.preventDefault();
      if (state.dataset || state.compareResult) showUploadScreen();
    });

    // Mode tabs
    document.querySelectorAll('.mode-tab').forEach((btn) => {
      btn.addEventListener('click', () => setUploadMode(btn.dataset.mode));
    });

    // Dropzones
    bindDropzone(
      document.getElementById('zipDropzone'),
      document.getElementById('zipFileInput'),
      handleZipOrSmartFiles
    );
    bindDropzone(
      document.getElementById('followingSlot'),
      document.getElementById('followingFileInput'),
      (files) => handleSplitSlotFiles('following', files)
    );
    bindDropzone(
      document.getElementById('followersSlot'),
      document.getElementById('followersFileInput'),
      (files) => handleSplitSlotFiles('followers', files)
    );
    bindDropzone(
      document.getElementById('compareOldSlot'),
      document.getElementById('compareOldInput'),
      (files) => handleCompareSlotFiles('old', files)
    );
    bindDropzone(
      document.getElementById('compareNewSlot'),
      document.getElementById('compareNewInput'),
      (files) => handleCompareSlotFiles('new', files)
    );

    // Analyze buttons, Compare, Giveaway & Demo
    document.getElementById('analyzeFilesBtn').addEventListener('click', handleAnalyzeSplitFiles);
    document.getElementById('analyzePasteBtn').addEventListener('click', handleAnalyzePaste);
    document.getElementById('loadDemoBtn').addEventListener('click', loadDemoData);
    document.getElementById('uploadNewBtn').addEventListener('click', () => showUploadScreen('zip'));
    document.getElementById('runCompareBtn').addEventListener('click', handleRunCompare);
    document.getElementById('demoCompareBtn').addEventListener('click', handleDemoCompare);
    document.getElementById('compareBackBtn').addEventListener('click', () => showUploadScreen('compare'));
    document.getElementById('exportCompareCsvBtn').addEventListener('click', handleExportCompareCsv);

    const openGiveawayFromDash = document.getElementById('openGiveawayFromDashboardBtn');
    if (openGiveawayFromDash) {
      openGiveawayFromDash.addEventListener('click', () => showUploadScreen('giveaway'));
    }

    const jumpCfAlertBtn = document.getElementById('jumpCloseFriendsAlertBtn');
    if (jumpCfAlertBtn) {
      jumpCfAlertBtn.addEventListener('click', () => {
        state.activeTab = 'hiddenConnections';
        state.hiddenSubTab = 'closeFriendsAlert';
        state.visibleLimit = PAGE_SIZE;
        renderDashboard();
      });
    }

    // Giveaway inputs & controls
    ['giveawayParticipants', 'giveawayExclude'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('input', updateGiveawayLiveStats);
    });
    ['giveawayDedupe', 'giveawayRequireFollower'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('change', updateGiveawayLiveStats);
    });
    document.getElementById('giveawayDemoBtn').addEventListener('click', handleGiveawayDemo);
    document.getElementById('runGiveawayBtn').addEventListener('click', handleRunGiveaway);
    document.getElementById('downloadStoryBtn').addEventListener('click', handleDownloadStoryPng);
    document.getElementById('copyGiveawayWinnersBtn').addEventListener('click', handleCopyGiveawayWinners);

    const giveawayFollowersInput = document.getElementById('giveawayFollowersInput');
    document.getElementById('giveawayLoadFollowersBtn').addEventListener('click', () => giveawayFollowersInput.click());
    giveawayFollowersInput.addEventListener('change', () => {
      if (giveawayFollowersInput.files && giveawayFollowersInput.files.length) {
        handleLoadGiveawayFollowers(giveawayFollowersInput.files);
        giveawayFollowersInput.value = '';
      }
    });

    // Theme switcher (desktop + mobile)
    const themeBtn = document.getElementById('themeToggleBtn');
    const mobileThemeBtn = document.getElementById('mobileThemeBtn');
    if (themeBtn) themeBtn.addEventListener('click', toggleTheme);
    if (mobileThemeBtn) mobileThemeBtn.addEventListener('click', toggleTheme);

    // Mobile drawer
    const mobileMenuBtn = document.getElementById('mobileMenuBtn');
    if (mobileMenuBtn) {
      mobileMenuBtn.addEventListener('click', () => {
        const isOpen = mobileMenuBtn.classList.contains('is-open');
        setMobileDrawer(!isOpen);
      });
    }
    const openGuideMobileBtn = document.getElementById('openGuideMobileBtn');
    if (openGuideMobileBtn) {
      openGuideMobileBtn.addEventListener('click', () => {
        setMobileDrawer(false);
        openModal('guideModal');
      });
    }
    window.addEventListener('resize', () => {
      if (window.innerWidth >= 768) setMobileDrawer(false);
    });

    // Dismissible notice banner
    const noticeBanner = document.getElementById('noticeBanner');
    const dismissNoticeBtn = document.getElementById('dismissNoticeBtn');
    if (noticeBanner && Storage.isNoticeDismissed()) {
      noticeBanner.classList.add('hidden');
    }
    if (dismissNoticeBtn && noticeBanner) {
      dismissNoticeBtn.addEventListener('click', () => {
        noticeBanner.classList.add('hidden');
        Storage.setNoticeDismissed(true);
      });
    }

    // FAQ accordion
    document.querySelectorAll('.faq-trigger').forEach((trigger) => {
      trigger.addEventListener('click', () => {
        const item = trigger.closest('.faq-item');
        if (!item) return;
        const willOpen = !item.classList.contains('is-open');
        item.classList.toggle('is-open', willOpen);
        trigger.setAttribute('aria-expanded', String(willOpen));
      });
    });

    // Guide & Backup Modals
    const openGuideFooterBtn = document.getElementById('openGuideFooterBtn');
    if (openGuideFooterBtn) openGuideFooterBtn.addEventListener('click', () => openModal('guideModal'));
    document.getElementById('heroGuideBtn').addEventListener('click', () => openModal('guideModal'));
    document.getElementById('openBackupBtn').addEventListener('click', () => openModal('backupModal'));
    document.getElementById('openBackupFromUploadBtn').addEventListener('click', () => openModal('backupModal'));

    // Guide video platform tabs & player state sync
    document.querySelectorAll('.guide-platform-tab').forEach((btn) => {
      btn.addEventListener('click', () => setGuidePlatform(btn.dataset.guidePlatform, false));
    });

    const guideVideoEl = document.getElementById('guideVideoPlayer');
    const guideStageEl = document.getElementById('guideVideoStage');
    if (guideVideoEl && guideStageEl) {
      guideVideoEl.addEventListener('loadedmetadata', () => {
        guideStageEl.classList.remove('is-unavailable');
      });
      guideVideoEl.addEventListener('error', () => {
        guideStageEl.classList.add('is-unavailable');
      });
    }

    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => closeModal(btn.getAttribute('data-close-modal')));
    });

    document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) closeModal(backdrop.id);
      });
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        setMobileDrawer(false);
        document.querySelectorAll('.modal-backdrop.is-open').forEach((m) => closeModal(m.id));
      }
    });

    // Backup modal actions
    document.getElementById('exportBackupBtn').addEventListener('click', () => {
      const json = Storage.exportBackupJson();
      const dateStamp = new Date().toISOString().slice(0, 10);
      downloadFile('verinauta_backup_' + dateStamp + '.json', json, 'application/json');
      showToast(t('toastBackupExported'));
    });

    const importBackupInput = document.getElementById('importBackupInput');
    document.getElementById('importBackupBtn').addEventListener('click', () => importBackupInput.click());
    importBackupInput.addEventListener('change', async () => {
      const file = importBackupInput.files && importBackupInput.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        const res = Storage.importBackupJson(text);
        showToast(t('toastBackupImported', { p: res.protectedCount, u: res.unfollowedCount }));
        if (state.dataset) renderDashboard();
        closeModal('backupModal');
      } catch {
        showToast(t('errBackupInvalid'));
      } finally {
        importBackupInput.value = '';
      }
    });

    document.getElementById('clearProgressBtn').addEventListener('click', () => {
      Storage.clearProgressOnly();
      showToast(t('toastProgressCleared'));
      if (state.dataset) renderDashboard();
      closeModal('backupModal');
    });

    // Dashboard KPI jump cards
    document.querySelectorAll('[data-jump-tab]').forEach((card) => {
      card.addEventListener('click', () => {
        state.activeTab = card.getAttribute('data-jump-tab');
        state.visibleLimit = PAGE_SIZE;
        renderDashboard();
      });
    });

    // Dashboard Tabs (scoped to #dashboardSection)
    document.querySelectorAll('#dashboardSection .tab-btn[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.activeTab = btn.dataset.tab;
        state.visibleLimit = PAGE_SIZE;
        renderDashboard();
      });
    });

    // Hidden Connections sub-category pills
    document.querySelectorAll('#hiddenFilterGroup [data-hidden-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.hiddenSubTab = btn.getAttribute('data-hidden-cat');
        state.visibleLimit = PAGE_SIZE;
        renderDashboard();
      });
    });

    // Compare Dashboard tabs, KPI cards, search & copy
    document.querySelectorAll('#compareSection [data-cmp-tab]').forEach((el) => {
      el.addEventListener('click', () => {
        state.compareTab = el.getAttribute('data-cmp-tab');
        renderCompareDashboard();
      });
    });

    document.getElementById('compareSearchInput').addEventListener('input', (e) => {
      state.compareSearch = e.target.value;
      renderCompareList();
    });

    document.getElementById('compareList').addEventListener('click', (e) => {
      const copyBtn = e.target.closest('[data-cmp-copy]');
      if (copyBtn) {
        copyToClipboard(copyBtn.getAttribute('data-cmp-copy'));
      }
    });

    // Search, Sort & Age Filter
    document.getElementById('searchInput').addEventListener('input', (e) => {
      state.searchQuery = e.target.value;
      state.visibleLimit = PAGE_SIZE;
      renderAccountsList();
    });

    document.getElementById('sortSelect').addEventListener('change', (e) => {
      state.sortBy = e.target.value;
      renderAccountsList();
    });

    document.getElementById('ageFilterSelect').addEventListener('change', (e) => {
      state.ageFilter = e.target.value;
      state.visibleLimit = PAGE_SIZE;
      renderAccountsList();
    });

    // Status filter pills
    document.querySelectorAll('#statusFilterGroup [data-status]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.statusFilter = btn.dataset.status;
        state.visibleLimit = PAGE_SIZE;
        renderDashboard();
      });
    });

    document.getElementById('hideProtectedToggle').addEventListener('click', () => {
      state.hideProtected = !state.hideProtected;
      state.visibleLimit = PAGE_SIZE;
      renderDashboard();
    });

    // Session & Batch
    document.getElementById('resetSessionBtn').addEventListener('click', () => {
      Storage.resetSessionCounter();
      renderSessionMeter();
    });

    document.getElementById('batchSizeSelect').addEventListener('change', updateBatchButtonText);
    document.getElementById('batchOpenBtn').addEventListener('click', handleBatchOpen);

    // Export CSV & Copy Links
    document.getElementById('exportCsvBtn').addEventListener('click', handleExportCsv);
    document.getElementById('copyLinksBtn').addEventListener('click', handleCopyAllLinks);

    // Delegated clicks inside accounts list
    document.getElementById('accountsList').addEventListener('click', (e) => {
      const actionEl = e.target.closest('[data-action]');
      if (!actionEl) return;

      const action = actionEl.dataset.action;
      const key = actionEl.dataset.key;

      if (action === 'visit') {
        Storage.markVisited(key);
        Storage.recordSessionAction(key);
        // Defer re-render slightly so native anchor navigation fires smoothly
        setTimeout(() => renderDashboard(), 60);
      } else if (action === 'copy') {
        copyToClipboard(actionEl.dataset.url);
      } else if (action === 'protect') {
        const added = Storage.toggleProtected(key);
        const username = actionEl.dataset.username || key;
        showToast(added ? t('toastProtected', { u: username }) : t('toastUnprotected', { u: username }));
        renderDashboard();
      } else if (action === 'done') {
        Storage.toggleUnfollowed(key);
        renderDashboard();
      }
    });

    // Delegated clicks inside pagination footer
    document.getElementById('paginationActions').addEventListener('click', (e) => {
      if (e.target.closest('#loadMoreBtn')) {
        state.visibleLimit += PAGE_SIZE;
        renderAccountsList();
      } else if (e.target.closest('#showAllBtn')) {
        state.visibleLimit = Number.MAX_SAFE_INTEGER;
        renderAccountsList();
      }
    });

    applyTranslations();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(window);
