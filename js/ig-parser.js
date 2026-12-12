/* ==========================================================================
   VeriNauta — Instagram Export Parser (ZIP, JSON, HTML & Plain Text)
   Handles classic and 2024–2026 Meta JSON schemas (including title-only
   following.json and /_u/ hrefs), Instagram HTML exports, multi-part
   followers_1..N files, and plain text / CSV lists.
   ========================================================================== */

(function (global) {
  'use strict';

  const RESERVED_PATHS = new Set([
    'explore',
    'accounts',
    'direct',
    'reels',
    'reel',
    'p',
    'stories',
    'about',
    'legal',
    'developer',
    'privacy',
    'terms',
    'session',
    'challenge',
    '_u',
    'www'
  ]);

  const USERNAME_RE = /^[a-z0-9._]{1,30}$/i;

  function cleanUsername(raw) {
    if (!raw || typeof raw !== 'string') return null;
    let s = raw.trim();
    if (!s) return null;

    // Extract from Instagram URL if a link was supplied
    if (s.includes('instagram.com/')) {
      s = extractUsernameFromHref(s) || '';
    }

    s = s.replace(/^@+/, '').replace(/\/+$/, '').trim();
    if (!s || s.length > 30 || /^\.+$/.test(s)) return null;
    if (RESERVED_PATHS.has(s.toLowerCase())) return null;
    if (!USERNAME_RE.test(s)) return null;
    return s;
  }

  function extractUsernameFromHref(href) {
    if (!href || typeof href !== 'string') return null;
    try {
      const url = new URL(href.startsWith('http') ? href : 'https://' + href);
      const host = url.hostname.toLowerCase();
      if (!host.endsWith('instagram.com')) return null;

      const segments = url.pathname
        .split('/')
        .map((seg) => seg.trim())
        .filter(Boolean);

      if (segments.length === 0) return null;

      // Newer Meta exports use https://www.instagram.com/_u/<username>
      let candidate = segments[0];
      if (candidate === '_u' && segments.length >= 2) {
        candidate = segments[1];
      }

      if (!candidate || RESERVED_PATHS.has(candidate.toLowerCase())) return null;
      return candidate;
    } catch {
      const match = href.match(/instagram\.com\/(?:_u\/)?([a-zA-Z0-9._]{1,30})/i);
      if (match && !RESERVED_PATHS.has(match[1].toLowerCase())) {
        return match[1];
      }
      return null;
    }
  }

  function buildProfileUrl(username) {
    return 'https://www.instagram.com/' + encodeURIComponent(username) + '/';
  }

  function mergeAccount(map, username, timestamp, dateText) {
    const clean = cleanUsername(username);
    if (!clean) return;
    const key = clean.toLowerCase();
    const existing = map.get(key);
    const ts = typeof timestamp === 'number' && Number.isFinite(timestamp) && timestamp > 0
      ? (timestamp > 1e12 ? Math.floor(timestamp / 1000) : Math.floor(timestamp))
      : null;

    if (!existing) {
      map.set(key, {
        key,
        username: clean,
        url: buildProfileUrl(clean),
        timestamp: ts,
        dateText: dateText || null
      });
    } else {
      if (!existing.timestamp && ts) existing.timestamp = ts;
      if (!existing.dateText && dateText) existing.dateText = dateText;
    }
  }

  /**
   * Classifies an Instagram export file path into a dataset bucket.
   * Returns:
   *  'following' | 'followers' | 'pending' | 'receivedPending' |
   *  'recentlyUnfollowed' | 'closeFriends' | 'blocked' | 'restricted' | 'hiddenStories' | null
   */
  function classifyFilePath(path) {
    const normalized = String(path || '').replace(/\\/g, '/').toLowerCase();
    const basename = normalized.split('/').pop() || '';

    if (!/\.(json|html?)$/.test(basename)) return null;
    if (basename.includes('hashtag')) return null;

    if (/^following(_accounts)?(_\d+)?\.(json|html?)$/.test(basename)) {
      return 'following';
    }
    if (/^followers(_\d+)?\.(json|html?)$/.test(basename)) {
      return 'followers';
    }
    if (/^(pending_follow_requests|follow_requests_you.*sent.*)(_\d+)?\.(json|html?)$/.test(basename)) {
      return 'pending';
    }
    if (/^(recent_follow_requests|follow_requests_you.*received.*|received_follow_requests)(_\d+)?\.(json|html?)$/.test(basename)) {
      return 'receivedPending';
    }
    if (/^recently_unfollowed_(profiles|accounts)(_\d+)?\.(json|html?)$/.test(basename)) {
      return 'recentlyUnfollowed';
    }
    if (/^close_friends(_\d+)?\.(json|html?)$/.test(basename)) {
      return 'closeFriends';
    }
    if (/^blocked_(profiles|accounts|users)(_\d+)?\.(json|html?)$/.test(basename)) {
      return 'blocked';
    }
    if (/^restricted_(profiles|accounts|users)(_\d+)?\.(json|html?)$/.test(basename)) {
      return 'restricted';
    }
    if (/^hide_story_from(_\d+)?\.(json|html?)$/.test(basename)) {
      return 'hiddenStories';
    }

    return null;
  }

  function isRelevantZipEntry(path) {
    return classifyFilePath(path) !== null;
  }

  function extractEntriesFromJsonObject(data) {
    if (Array.isArray(data)) return data;
    if (!data || typeof data !== 'object') return [];

    // Known Meta wrapper keys
    const preferredKeys = [
      'relationships_following',
      'relationships_followers',
      'relationships_follow_requests_sent',
      'relationships_permanent_follow_requests',
      'relationships_follow_requests_received',
      'relationships_unfollowed_users',
      'relationships_close_friends',
      'relationships_blocked_users',
      'relationships_restricted_users',
      'relationships_hide_stories_from'
    ];

    for (const k of preferredKeys) {
      if (Array.isArray(data[k])) return data[k];
    }

    // Fallback: collect from any top-level array property
    const combined = [];
    for (const val of Object.values(data)) {
      if (Array.isArray(val)) {
        combined.push(...val);
      }
    }
    return combined;
  }

  function parseJsonText(text) {
    const map = new Map();
    const parsed = JSON.parse(text);
    const items = extractEntriesFromJsonObject(parsed);

    for (const item of items) {
      if (typeof item === 'string') {
        mergeAccount(map, item, null, null);
        continue;
      }
      if (!item || typeof item !== 'object') continue;

      const sld = Array.isArray(item.string_list_data) ? item.string_list_data : [];
      if (sld.length > 0) {
        for (const s of sld) {
          if (!s || typeof s !== 'object') continue;
          const fromValue = cleanUsername(s.value);
          const fromTitle = cleanUsername(item.title);
          const fromHref = extractUsernameFromHref(s.href);
          const username = fromValue || fromTitle || fromHref;
          const ts = s.timestamp || item.timestamp || null;
          if (username) {
            mergeAccount(map, username, ts, null);
          }
        }
      } else {
        // Alternate simplified JSON objects (e.g., { username, href, timestamp } or { title })
        const username =
          cleanUsername(item.username) ||
          cleanUsername(item.value) ||
          cleanUsername(item.title) ||
          extractUsernameFromHref(item.href || item.url);
        if (username) {
          mergeAccount(map, username, item.timestamp || null, null);
        }
      }
    }

    return map;
  }

  function tryParseDateToUnix(text) {
    if (!text) return null;
    const trimmed = text.trim();
    if (!trimmed || trimmed.length > 60) return null;
    const ms = Date.parse(trimmed);
    if (!Number.isNaN(ms) && ms > 946684800000) {
      return Math.floor(ms / 1000);
    }
    return null;
  }

  function parseHtmlText(text) {
    const map = new Map();
    const doc = new DOMParser().parseFromString(text, 'text/html');
    const links = doc.querySelectorAll('a[href*="instagram.com/"]');

    for (const a of links) {
      const href = a.getAttribute('href') || '';
      const fromHref = extractUsernameFromHref(href);
      const fromText = cleanUsername(a.textContent);
      const username = fromHref || fromText;
      if (!username) continue;

      // Instagram HTML puts the date in the next sibling div or inside the parent card
      let dateText = null;
      let ts = null;

      const parent = a.parentElement;
      if (parent && parent.nextElementSibling) {
        const candidate = parent.nextElementSibling.textContent.trim();
        if (candidate && candidate.length <= 50 && /\d{4}/.test(candidate)) {
          dateText = candidate;
          ts = tryParseDateToUnix(candidate);
        }
      }

      mergeAccount(map, username, ts, dateText);
    }

    return map;
  }

  function parsePlainText(text) {
    const map = new Map();
    if (!text) return map;

    const tokens = text.split(/[\r\n,;\t]+/);
    for (const raw of tokens) {
      const trimmed = raw.trim();
      if (!trimmed) continue;
      // Ignore header lines like "username" or "usuario"
      if (/^(username|usuario|handle|account|cuenta|profile|perfil|url|link)$/i.test(trimmed)) {
        continue;
      }
      // If a line contains spaces (e.g. copied from IG UI "username\nFull Name"), inspect first token or URL
      if (trimmed.includes('instagram.com/')) {
        const u = extractUsernameFromHref(trimmed);
        if (u) mergeAccount(map, u, null, null);
        continue;
      }
      const firstPart = trimmed.split(/\s+/)[0];
      const u = cleanUsername(firstPart);
      if (u) mergeAccount(map, u, null, null);
    }

    return map;
  }

  function parseAnyFileText(filename, text) {
    const lower = String(filename || '').toLowerCase();
    const trimmed = String(text || '').trim();

    if (lower.endsWith('.json') || trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        return parseJsonText(trimmed);
      } catch {
        // Fall through if not valid JSON
      }
    }

    if (lower.endsWith('.html') || lower.endsWith('.htm') || trimmed.startsWith('<')) {
      const htmlMap = parseHtmlText(text);
      if (htmlMap.size > 0) return htmlMap;
    }

    return parsePlainText(text);
  }

  function mergeMaps(target, source) {
    for (const [key, acc] of source.entries()) {
      if (!target.has(key)) {
        target.set(key, { ...acc });
      } else {
        const existing = target.get(key);
        if (!existing.timestamp && acc.timestamp) existing.timestamp = acc.timestamp;
        if (!existing.dateText && acc.dateText) existing.dateText = acc.dateText;
      }
    }
    return target;
  }

  /**
   * Processes a full Instagram ZIP export via ZipReader.
   */
  async function parseInstagramZip(file) {
    const ZipReader = global.VeriNauta.ZipReader;
    const { entries, totalScanned } = await ZipReader.extractMatchingTextFiles(
      file,
      isRelevantZipEntry
    );

    const buckets = {
      following: new Map(),
      followers: new Map(),
      pending: new Map(),
      receivedPending: new Map(),
      recentlyUnfollowed: new Map(),
      closeFriends: new Map(),
      blocked: new Map(),
      restricted: new Map(),
      hiddenStories: new Map()
    };
    const detectedFiles = {
      following: [],
      followers: [],
      pending: [],
      receivedPending: [],
      recentlyUnfollowed: [],
      closeFriends: [],
      blocked: [],
      restricted: [],
      hiddenStories: []
    };

    for (const entry of entries) {
      const bucket = classifyFilePath(entry.path);
      if (!bucket) continue;
      const parsed = parseAnyFileText(entry.path, entry.text);
      if (parsed.size > 0) {
        mergeMaps(buckets[bucket], parsed);
        detectedFiles[bucket].push(entry.path.split('/').pop());
      }
    }

    return {
      buckets,
      detectedFiles,
      totalScanned,
      sourceName: file.name
    };
  }

  /**
   * Computes complete relationship analytics from following/followers maps.
   */
  function analyzeBuckets(buckets, previousSnapshot) {
    const following = buckets.following || new Map();
    const followers = buckets.followers || new Map();
    const pending = buckets.pending || new Map();
    const closeFriends = buckets.closeFriends || new Map();
    const recentlyUnfollowed = buckets.recentlyUnfollowed || new Map();
    const blocked = buckets.blocked || new Map();
    const restricted = buckets.restricted || new Map();
    const hiddenStories = buckets.hiddenStories || new Map();

    const prevFollowersSet = previousSnapshot && Array.isArray(previousSnapshot.followers)
      ? new Set(previousSnapshot.followers)
      : null;

    const notFollowingBack = [];
    const mutuals = [];
    const fans = [];
    const pendingList = [];
    const closeFriendsNotFollowing = [];
    const closeFriendsAll = [];
    const recentlyUnfollowedList = [];
    const blockedList = [];
    const restrictedList = [];
    const hiddenStoriesList = [];

    for (const [key, acc] of following.entries()) {
      const enriched = {
        ...acc,
        isCloseFriend: closeFriends.has(key),
        isNewUnfollower: Boolean(prevFollowersSet && prevFollowersSet.has(key) && !followers.has(key))
      };

      if (followers.has(key)) {
        mutuals.push(enriched);
      } else {
        notFollowingBack.push(enriched);
      }
    }

    for (const [key, acc] of followers.entries()) {
      if (!following.has(key)) {
        fans.push({
          ...acc,
          isCloseFriend: closeFriends.has(key),
          isNewFollower: Boolean(prevFollowersSet && !prevFollowersSet.has(key))
        });
      }
    }

    for (const [, acc] of pending.entries()) {
      pendingList.push({ ...acc });
    }

    for (const [key, acc] of closeFriends.entries()) {
      const followsYou = followers.has(key);
      const item = {
        ...acc,
        isCloseFriend: true,
        followsYou,
        hiddenCategory: followsYou ? 'closeFriendsAll' : 'closeFriendsAlert'
      };
      closeFriendsAll.push(item);
      if (!followsYou) {
        closeFriendsNotFollowing.push(item);
      }
    }

    for (const [, acc] of recentlyUnfollowed.entries()) {
      recentlyUnfollowedList.push({ ...acc, hiddenCategory: 'recentlyUnfollowed' });
    }
    for (const [, acc] of blocked.entries()) {
      blockedList.push({ ...acc, hiddenCategory: 'blocked' });
    }
    for (const [, acc] of restricted.entries()) {
      restrictedList.push({ ...acc, hiddenCategory: 'restricted' });
    }
    for (const [, acc] of hiddenStories.entries()) {
      hiddenStoriesList.push({ ...acc, hiddenCategory: 'hiddenStories' });
    }

    const hiddenTotal =
      closeFriendsAll.length +
      recentlyUnfollowedList.length +
      blockedList.length +
      restrictedList.length +
      hiddenStoriesList.length;

    // Snapshot diff (lost followers & gained followers since last upload)
    let diff = null;
    if (prevFollowersSet) {
      const lostFollowers = [];
      const gainedFollowers = [];

      for (const oldKey of prevFollowersSet) {
        if (!followers.has(oldKey)) {
          lostFollowers.push(oldKey);
        }
      }
      for (const newKey of followers.keys()) {
        if (!prevFollowersSet.has(newKey)) {
          gainedFollowers.push(newKey);
        }
      }

      diff = {
        previousDate: previousSnapshot.savedAt,
        lostFollowers,
        gainedFollowers
      };
    }

    const ratio = following.size > 0
      ? Number((followers.size / following.size).toFixed(2))
      : 0;

    return {
      counts: {
        following: following.size,
        followers: followers.size,
        notFollowingBack: notFollowingBack.length,
        mutuals: mutuals.length,
        fans: fans.length,
        pending: pendingList.length,
        closeFriendsAlert: closeFriendsNotFollowing.length,
        closeFriendsAll: closeFriendsAll.length,
        recentlyUnfollowed: recentlyUnfollowedList.length,
        blocked: blockedList.length,
        restricted: restrictedList.length,
        hiddenStories: hiddenStoriesList.length,
        hiddenTotal,
        ratio
      },
      lists: {
        notFollowingBack,
        mutuals,
        fans,
        pending: pendingList,
        closeFriendsAlert: closeFriendsNotFollowing,
        closeFriendsAll,
        recentlyUnfollowed: recentlyUnfollowedList,
        blocked: blockedList,
        restricted: restrictedList,
        hiddenStories: hiddenStoriesList
      },
      rawKeys: {
        following: Array.from(following.keys()),
        followers: Array.from(followers.keys())
      },
      diff
    };
  }

  /**
   * Compares two full Instagram exports (Old vs. New) 100% locally.
   * Detects lost followers, gained followers, possible deactivated/renamed accounts,
   * and accounts you unfollowed or newly followed.
   */
  function compareTwoExports(oldBuckets, newBuckets, oldName, newName) {
    const oldFwr = oldBuckets.followers || new Map();
    const newFwr = newBuckets.followers || new Map();
    const oldFwg = oldBuckets.following || new Map();
    const newFwg = newBuckets.following || new Map();

    const lostFollowers = [];
    const possibleRenamed = [];
    const gainedFollowers = [];
    const youUnfollowed = [];
    const youFollowed = [];

    for (const [key, acc] of oldFwr.entries()) {
      if (!newFwr.has(key)) {
        const wasFollowing = oldFwg.has(key);
        const stillFollowing = newFwg.has(key);
        // Heuristic: disappeared from BOTH followers and following simultaneously
        // often signals a deactivated account or username change.
        const maybeGone = wasFollowing && !stillFollowing;
        const enriched = {
          ...acc,
          stillFollowing,
          possibleRenamed: maybeGone
        };
        lostFollowers.push(enriched);
        if (maybeGone) {
          possibleRenamed.push(enriched);
        }
      }
    }

    for (const [key, acc] of newFwr.entries()) {
      if (!oldFwr.has(key)) {
        gainedFollowers.push({
          ...acc,
          youFollow: newFwg.has(key)
        });
      }
    }

    for (const [key, acc] of oldFwg.entries()) {
      if (!newFwg.has(key)) {
        youUnfollowed.push({
          ...acc,
          stillFollowsYou: newFwr.has(key)
        });
      }
    }

    for (const [key, acc] of newFwg.entries()) {
      if (!oldFwg.has(key)) {
        youFollowed.push({
          ...acc,
          followsBack: newFwr.has(key)
        });
      }
    }

    return {
      oldName: oldName || 'Exportación anterior',
      newName: newName || 'Exportación reciente',
      summary: {
        oldFollowers: oldFwr.size,
        newFollowers: newFwr.size,
        followersDelta: newFwr.size - oldFwr.size,
        oldFollowing: oldFwg.size,
        newFollowing: newFwg.size,
        followingDelta: newFwg.size - oldFwg.size,
        lostCount: lostFollowers.length,
        gainedCount: gainedFollowers.length,
        renamedCount: possibleRenamed.length,
        youUnfollowedCount: youUnfollowed.length,
        youFollowedCount: youFollowed.length
      },
      lists: {
        lostFollowers,
        gainedFollowers,
        possibleRenamed,
        youUnfollowed,
        youFollowed
      }
    };
  }

  /**
   * Generates a safe demo dataset using only the official @joapps.app account
   * (no third-party handles that could belong to real people).
   */
  function createDemoBuckets() {
    const now = Math.floor(Date.now() / 1000);
    const day = 86400;

    const buckets = {
      following: new Map(),
      followers: new Map(),
      pending: new Map(),
      receivedPending: new Map(),
      recentlyUnfollowed: new Map(),
      closeFriends: new Map(),
      blocked: new Map(),
      restricted: new Map(),
      hiddenStories: new Map()
    };

    mergeAccount(buckets.following, 'joapps.app', now - 365 * day, null);

    return buckets;
  }

  /**
   * Safe demo pair of exports (Older vs. Recent) using only @joapps.app.
   */
  function createDemoCompareBuckets() {
    const now = Math.floor(Date.now() / 1000);
    const day = 86400;

    const oldBuckets = {
      following: new Map(),
      followers: new Map()
    };
    const newBuckets = {
      following: new Map(),
      followers: new Map()
    };

    mergeAccount(oldBuckets.following, 'joapps.app', now - 400 * day, null);
    mergeAccount(oldBuckets.followers, 'joapps.app', now - 390 * day, null);
    mergeAccount(newBuckets.following, 'joapps.app', now - 400 * day, null);

    return {
      oldBuckets,
      newBuckets,
      oldName: 'export-anterior.zip (Demo)',
      newName: 'export-reciente.zip (Demo)'
    };
  }

  global.VeriNauta = global.VeriNauta || {};
  global.VeriNauta.Parser = {
    cleanUsername,
    classifyFilePath,
    isRelevantZipEntry,
    parseJsonText,
    parseHtmlText,
    parsePlainText,
    parseAnyFileText,
    mergeMaps,
    parseInstagramZip,
    analyzeBuckets,
    compareTwoExports,
    createDemoBuckets,
    createDemoCompareBuckets,
    buildProfileUrl
  };
})(window);
