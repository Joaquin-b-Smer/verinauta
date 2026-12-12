/* ==========================================================================
   VeriNauta — Local Persistence (Whitelist, Progress, Safe Session & Snapshots)
   Everything stays 100% in the user's browser localStorage.
   ========================================================================== */

(function (global) {
  'use strict';

  const STORAGE_KEY = 'verinauta_state_v1';
  const ONE_HOUR_MS = 60 * 60 * 1000;
  const MAX_SNAPSHOTS = 8;

  const DEFAULT_STATE = {
    lang: 'es',
    theme: 'dark',
    noticeDismissed: false,
    protectedKeys: [],
    unfollowedKeys: [],
    visitedKeys: [],
    sessionActions: [], // Unix ms timestamps within the rolling 1h window
    snapshots: []       // [{ id, savedAt, sourceName, followingCount, followersCount, followers: [] }]
  };

  function safeRead() {
    try {
      const raw = global.localStorage.getItem(STORAGE_KEY);
      if (!raw) return cloneDefault();
      const parsed = JSON.parse(raw);
      return {
        lang: parsed.lang === 'en' ? 'en' : 'es',
        theme: parsed.theme === 'light' ? 'light' : 'dark',
        noticeDismissed: Boolean(parsed.noticeDismissed),
        protectedKeys: Array.isArray(parsed.protectedKeys) ? parsed.protectedKeys : [],
        unfollowedKeys: Array.isArray(parsed.unfollowedKeys) ? parsed.unfollowedKeys : [],
        visitedKeys: Array.isArray(parsed.visitedKeys) ? parsed.visitedKeys : [],
        sessionActions: Array.isArray(parsed.sessionActions) ? parsed.sessionActions : [],
        snapshots: Array.isArray(parsed.snapshots) ? parsed.snapshots : []
      };
    } catch {
      return cloneDefault();
    }
  }

  function safeWrite(state) {
    try {
      global.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // If quota exceeded (e.g., huge follower list in snapshots), trim snapshots and retry
      try {
        const trimmed = { ...state, snapshots: state.snapshots.slice(-1) };
        global.localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
      } catch {
        // Ignore if storage is disabled
      }
    }
  }

  function cloneDefault() {
    return {
      lang: DEFAULT_STATE.lang,
      theme: DEFAULT_STATE.theme,
      noticeDismissed: false,
      protectedKeys: [],
      unfollowedKeys: [],
      visitedKeys: [],
      sessionActions: [],
      snapshots: []
    };
  }

  let cache = safeRead();

  function pruneSessionActions() {
    const cutoff = Date.now() - ONE_HOUR_MS;
    const pruned = cache.sessionActions.filter((entry) => {
      if (typeof entry === 'number') return entry >= cutoff;
      return entry && typeof entry.ts === 'number' && entry.ts >= cutoff;
    });
    if (pruned.length !== cache.sessionActions.length) {
      cache.sessionActions = pruned;
      safeWrite(cache);
    }
    return cache.sessionActions;
  }

  function getLang() {
    return cache.lang;
  }

  function setLang(lang) {
    cache.lang = lang === 'en' ? 'en' : 'es';
    safeWrite(cache);
  }

  function getTheme() {
    return cache.theme;
  }

  function setTheme(theme) {
    cache.theme = theme === 'light' ? 'light' : 'dark';
    safeWrite(cache);
  }

  function isNoticeDismissed() {
    return Boolean(cache.noticeDismissed);
  }

  function setNoticeDismissed(val) {
    cache.noticeDismissed = Boolean(val);
    safeWrite(cache);
  }

  function getProtectedSet() {
    return new Set(cache.protectedKeys);
  }

  function toggleProtected(key) {
    const set = new Set(cache.protectedKeys);
    let added = false;
    if (set.has(key)) {
      set.delete(key);
    } else {
      set.add(key);
      added = true;
    }
    cache.protectedKeys = Array.from(set);
    safeWrite(cache);
    return added;
  }

  function getUnfollowedSet() {
    return new Set(cache.unfollowedKeys);
  }

  function toggleUnfollowed(key) {
    const set = new Set(cache.unfollowedKeys);
    let added = false;
    if (set.has(key)) {
      set.delete(key);
    } else {
      set.add(key);
      added = true;
      recordSessionAction(key);
    }
    cache.unfollowedKeys = Array.from(set);
    safeWrite(cache);
    return added;
  }

  function markUnfollowed(key) {
    const set = new Set(cache.unfollowedKeys);
    if (!set.has(key)) {
      set.add(key);
      cache.unfollowedKeys = Array.from(set);
      recordSessionAction(key);
      safeWrite(cache);
    }
  }

  function getVisitedSet() {
    return new Set(cache.visitedKeys);
  }

  function markVisited(key) {
    const set = new Set(cache.visitedKeys);
    if (!set.has(key)) {
      set.add(key);
      cache.visitedKeys = Array.from(set);
      safeWrite(cache);
    }
  }

  function recordSessionAction(keyOrCount) {
    pruneSessionActions();
    const now = Date.now();
    if (typeof keyOrCount === 'string' && keyOrCount) {
      // Avoid double-counting the same account within the same 1-hour window
      const alreadyCounted = cache.sessionActions.some(
        (entry) => entry && typeof entry === 'object' && entry.key === keyOrCount
      );
      if (!alreadyCounted) {
        cache.sessionActions.push({ key: keyOrCount, ts: now });
        safeWrite(cache);
      }
      return;
    }
    const n = typeof keyOrCount === 'number' && keyOrCount > 0 ? keyOrCount : 1;
    for (let i = 0; i < n; i++) {
      cache.sessionActions.push({ key: null, ts: now });
    }
    safeWrite(cache);
  }

  function getSessionCount() {
    return pruneSessionActions().length;
  }

  function resetSessionCounter() {
    cache.sessionActions = [];
    safeWrite(cache);
  }

  function clearProgressOnly() {
    cache.unfollowedKeys = [];
    cache.visitedKeys = [];
    cache.sessionActions = [];
    safeWrite(cache);
  }

  function getLatestSnapshot() {
    if (!cache.snapshots.length) return null;
    return cache.snapshots[cache.snapshots.length - 1];
  }

  function saveSnapshot(summary) {
    // Avoid duplicating an identical snapshot taken less than 5 minutes ago
    const latest = getLatestSnapshot();
    const now = Date.now();
    if (
      latest &&
      now - latest.savedAt < 5 * 60 * 1000 &&
      latest.followersCount === summary.followersCount &&
      latest.followingCount === summary.followingCount
    ) {
      return latest;
    }

    const snap = {
      id: 'snap_' + now,
      savedAt: now,
      sourceName: summary.sourceName || 'Instagram Export',
      followingCount: summary.followingCount,
      followersCount: summary.followersCount,
      followers: summary.followers || []
    };

    cache.snapshots.push(snap);
    if (cache.snapshots.length > MAX_SNAPSHOTS) {
      cache.snapshots = cache.snapshots.slice(-MAX_SNAPSHOTS);
    }
    safeWrite(cache);
    return snap;
  }

  function getSnapshots() {
    return cache.snapshots.slice();
  }

  function exportBackupJson() {
    return JSON.stringify(
      {
        app: 'VeriNauta',
        version: 1,
        exportedAt: new Date().toISOString(),
        protectedKeys: cache.protectedKeys,
        unfollowedKeys: cache.unfollowedKeys,
        visitedKeys: cache.visitedKeys
      },
      null,
      2
    );
  }

  function importBackupJson(jsonText) {
    const parsed = JSON.parse(jsonText);
    if (!parsed || typeof parsed !== 'object') {
      throw new Error('INVALID_BACKUP');
    }
    const mergeUnique = (a, b) => Array.from(new Set([...a, ...(Array.isArray(b) ? b : [])]));
    cache.protectedKeys = mergeUnique(cache.protectedKeys, parsed.protectedKeys);
    cache.unfollowedKeys = mergeUnique(cache.unfollowedKeys, parsed.unfollowedKeys);
    cache.visitedKeys = mergeUnique(cache.visitedKeys, parsed.visitedKeys);
    safeWrite(cache);
    return {
      protectedCount: cache.protectedKeys.length,
      unfollowedCount: cache.unfollowedKeys.length
    };
  }

  global.VeriNauta = global.VeriNauta || {};
  global.VeriNauta.Storage = {
    getLang,
    setLang,
    getTheme,
    setTheme,
    isNoticeDismissed,
    setNoticeDismissed,
    getProtectedSet,
    toggleProtected,
    getUnfollowedSet,
    toggleUnfollowed,
    markUnfollowed,
    getVisitedSet,
    markVisited,
    recordSessionAction,
    getSessionCount,
    resetSessionCounter,
    clearProgressOnly,
    getLatestSnapshot,
    saveSnapshot,
    getSnapshots,
    exportBackupJson,
    importBackupJson
  };
})(window);
