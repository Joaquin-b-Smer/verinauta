/* ==========================================================================
   VeriNauta — Transparent Instagram Giveaway Picker & 9:16 Story Generator
   Uses crypto.getRandomValues for unbiased random selection and HTML5 Canvas
   (1080x1920, CORS-safe even on file://) for Instagram Story certificates.
   ========================================================================== */

(function (global) {
  'use strict';

  const NOISE_LINES = new Set([
    'responder',
    'reply',
    'ver traduccion',
    'ver traducción',
    'see translation',
    'me gusta',
    'like',
    'likes',
    'ocultar respuestas',
    'hide replies',
    'ver respuestas',
    'view replies',
    'editado',
    'edited',
    'autor',
    'author'
  ]);

  const RELATIVE_TIME_RE = /^\d+\s*(s|m|min|h|d|sem|w|mes|y|a)\.?$/i;
  const LIKES_COUNT_RE = /^\d+\s*(me gusta|likes?)$/i;

  function cryptoRandomInt(maxExclusive) {
    if (maxExclusive <= 1) return 0;
    const cryptoObj = global.crypto || global.msCrypto;
    if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
      const limit = Math.floor(0xffffffff / maxExclusive) * maxExclusive;
      const arr = new Uint32Array(1);
      let val = 0;
      do {
        cryptoObj.getRandomValues(arr);
        val = arr[0];
      } while (val >= limit);
      return val % maxExclusive;
    }
    return Math.floor(Math.random() * maxExclusive);
  }

  function generateVerificationCode() {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let partA = '';
    let partB = '';
    for (let i = 0; i < 4; i++) {
      partA += alphabet[cryptoRandomInt(alphabet.length)];
      partB += alphabet[cryptoRandomInt(alphabet.length)];
    }
    return 'VN-' + partA + '-' + partB;
  }

  function parseExcludeSet(rawText) {
    const Parser = global.VeriNauta.Parser;
    const set = new Set();
    if (!rawText) return set;
    const tokens = String(rawText).split(/[\r\n,;\s]+/);
    for (const tok of tokens) {
      const clean = Parser.cleanUsername(tok);
      if (clean) set.add(clean.toLowerCase());
    }
    return set;
  }

  /**
   * Parses pasted participants (usernames, URLs, CSV, or raw IG comment dumps).
   * Returns { entries, uniqueCount, rawCount, excludedCount, nonFollowerCount }.
   */
  function parseParticipants(rawText, options) {
    const Parser = global.VeriNauta.Parser;
    const opts = options || {};
    const dedupe = opts.dedupe !== false;
    const requireFollower = Boolean(opts.requireFollower && opts.followersSet && opts.followersSet.size > 0);
    const followersSet = opts.followersSet || null;
    const excludeSet = parseExcludeSet(opts.excludeRaw || '');

    const rawLines = String(rawText || '').split(/[\r\n]+/);
    const extracted = [];

    for (const line of rawLines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const lower = trimmed.toLowerCase();
      if (NOISE_LINES.has(lower) || RELATIVE_TIME_RE.test(lower) || LIKES_COUNT_RE.test(lower)) {
        continue;
      }

      // If comma/semicolon-separated handles on a single line (e.g. @a, @b, @c)
      if (/[,;]/.test(trimmed) && !trimmed.includes(' ')) {
        const parts = trimmed.split(/[,;]+/);
        for (const p of parts) {
          const u = Parser.cleanUsername(p);
          if (u) extracted.push(u);
        }
        continue;
      }

      // Check for Instagram URL in line
      if (trimmed.includes('instagram.com/')) {
        const u = Parser.cleanUsername(trimmed);
        if (u) extracted.push(u);
        continue;
      }

      // If line contains explicit @mentions (e.g. "@maria ¡Participo!"), prefer the leading @handle
      if (trimmed.startsWith('@')) {
        const firstToken = trimmed.split(/[\s,;]+/)[0];
        const u = Parser.cleanUsername(firstToken);
        if (u) extracted.push(u);
        continue;
      }

      // Otherwise treat the first token on the line as username if valid and not a pure number
      const firstToken = trimmed.split(/[\s,;:\t]+/)[0];
      if (/^\d+$/.test(firstToken)) continue;
      // Skip common Spanish/English sentence starters when someone pasted full comments
      if (/^(participo|quiero|hola|yo|me|que|qué|si|sí|con|por|para|the|and|want|love|wow)$/i.test(firstToken)) {
        // Fallback: check if there's an @mention inside the comment
        const mention = trimmed.match(/@([a-zA-Z0-9._]{1,30})/);
        if (mention) {
          const u = Parser.cleanUsername(mention[1]);
          if (u) extracted.push(u);
        }
        continue;
      }

      const u = Parser.cleanUsername(firstToken);
      if (u) extracted.push(u);
    }

    const seen = new Set();
    const entries = [];
    let excludedCount = 0;
    let nonFollowerCount = 0;

    for (const username of extracted) {
      const key = username.toLowerCase();
      if (excludeSet.has(key)) {
        excludedCount++;
        continue;
      }
      if (requireFollower && !followersSet.has(key)) {
        nonFollowerCount++;
        continue;
      }
      if (dedupe) {
        if (seen.has(key)) continue;
        seen.add(key);
      } else {
        seen.add(key);
      }
      entries.push({
        key,
        username,
        url: Parser.buildProfileUrl(username),
        verifiedFollower: Boolean(followersSet && followersSet.has(key))
      });
    }

    return {
      entries,
      rawCount: extracted.length,
      uniqueCount: seen.size,
      excludedCount,
      nonFollowerCount,
      followerCheckActive: requireFollower
    };
  }

  /**
   * Cryptographically fair draw without duplicate winners across winners + alternates.
   */
  function pickWinners(entries, winnerCount, alternateCount) {
    const pool = entries.slice();
    const wCount = Math.max(1, Math.min(20, parseInt(winnerCount, 10) || 1));
    const aCount = Math.max(0, Math.min(10, parseInt(alternateCount, 10) || 0));

    const winners = [];
    const alternates = [];

    function drawOne() {
      if (!pool.length) return null;
      const idx = cryptoRandomInt(pool.length);
      const picked = pool[idx];
      // Remove all tickets belonging to the picked user so they can't win twice
      for (let i = pool.length - 1; i >= 0; i--) {
        if (pool[i].key === picked.key) {
          pool.splice(i, 1);
        }
      }
      return picked;
    }

    for (let i = 0; i < wCount; i++) {
      const p = drawOne();
      if (!p) break;
      winners.push(p);
    }
    for (let i = 0; i < aCount; i++) {
      const p = drawOne();
      if (!p) break;
      alternates.push(p);
    }

    return {
      winners,
      alternates,
      code: generateVerificationCode(),
      timestamp: new Date()
    };
  }

  /* ========================================================================
     9:16 Instagram Story Certificate Renderer (1080 x 1920 PNG)
     ======================================================================== */

  function drawRoundedRect(ctx, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }

  function wrapLines(ctx, text, maxWidth, maxLines) {
    const words = String(text || '').trim().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    const lines = [];
    let current = words[0];

    for (let i = 1; i < words.length; i++) {
      const next = current + ' ' + words[i];
      if (ctx.measureText(next).width <= maxWidth) {
        current = next;
      } else {
        lines.push(current);
        current = words[i];
        if (lines.length === maxLines - 1) {
          // Append remaining words and ellipsis if needed
          const rest = words.slice(i).join(' ');
          let trimmed = rest;
          while (trimmed.length > 3 && ctx.measureText(trimmed + '…').width > maxWidth) {
            trimmed = trimmed.slice(0, -1);
          }
          lines.push(trimmed === rest ? rest : trimmed + '…');
          return lines;
        }
      }
    }
    lines.push(current);
    return lines;
  }

  function renderStoryCertificate(canvas, payload) {
    if (!canvas) return;
    const W = 1080;
    const H = 1920;
    canvas.width = W;
    canvas.height = H;

    const ctx = canvas.getContext('2d');
    const lang = payload.lang === 'en' ? 'en' : 'es';

    // Background base
    ctx.fillStyle = '#0A0A0A';
    ctx.fillRect(0, 0, W, H);

    // Subtle background grid
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.032)';
    ctx.lineWidth = 1;
    for (let x = 0; x <= W; x += 54) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();
    }
    for (let y = 0; y <= H; y += 54) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }

    // Top warm yellow radial glow
    const topGlow = ctx.createRadialGradient(W * 0.5, 180, 40, W * 0.5, 180, 620);
    topGlow.addColorStop(0, 'rgba(250, 204, 21, 0.18)');
    topGlow.addColorStop(1, 'rgba(250, 204, 21, 0)');
    ctx.fillStyle = topGlow;
    ctx.fillRect(0, 0, W, 900);

    // Bottom emerald accent glow
    const botGlow = ctx.createRadialGradient(W * 0.5, H - 220, 40, W * 0.5, H - 220, 560);
    botGlow.addColorStop(0, 'rgba(16, 185, 129, 0.14)');
    botGlow.addColorStop(1, 'rgba(16, 185, 129, 0)');
    ctx.fillStyle = botGlow;
    ctx.fillRect(0, H - 900, W, 900);

    // Top Brand Header: Yellow Compass box + VeriNauta by JoApps
    const boxSize = 76;
    const brandX = 110;
    const brandY = 128;
    drawRoundedRect(ctx, brandX, brandY, boxSize, boxSize, 20);
    ctx.fillStyle = '#FACC15';
    ctx.fill();

    // Compass icon inside yellow box
    const cx = brandX + boxSize / 2;
    const cy = brandY + boxSize / 2;
    ctx.strokeStyle = '#0A0A0A';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(cx, cy, 22, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx + 10, cy - 10);
    ctx.lineTo(cx + 4, cy + 4);
    ctx.lineTo(cx - 10, cy + 10);
    ctx.lineTo(cx - 4, cy - 4);
    ctx.closePath();
    ctx.fillStyle = '#0A0A0A';
    ctx.fill();

    ctx.textBaseline = 'middle';
    ctx.font = '800 44px "Plus Jakarta Sans", "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText('Veri', brandX + boxSize + 22, cy - 8);
    const veriW = ctx.measureText('Veri').width;
    ctx.fillStyle = '#FACC15';
    ctx.fillText('Nauta', brandX + boxSize + 22 + veriW, cy - 8);

    ctx.font = '600 22px "Inter", "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = '#A1A1AA';
    ctx.fillText('by JoApps', brandX + boxSize + 24, cy + 28);

    // Verified Giveaway Pill
    const badgeText = lang === 'en' ? '✓  VERIFIED GIVEAWAY' : '✓  SORTEO VERIFICADO';
    ctx.font = '800 24px "Plus Jakarta Sans", "Segoe UI", system-ui, sans-serif';
    const badgeW = ctx.measureText(badgeText).width + 54;
    const badgeX = (W - badgeW) / 2;
    const badgeY = 270;
    drawRoundedRect(ctx, badgeX, badgeY, badgeW, 56, 28);
    ctx.fillStyle = 'rgba(16, 185, 129, 0.14)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(16, 185, 129, 0.48)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#34D399';
    ctx.textAlign = 'center';
    ctx.fillText(badgeText, W / 2, badgeY + 29);

    // Giveaway Title
    const title = (payload.title || '').trim() || (lang === 'en' ? 'Instagram Giveaway' : 'Sorteo de Instagram');
    ctx.font = '800 62px "Plus Jakarta Sans", "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = '#FFFFFF';
    const titleLines = wrapLines(ctx, title, W - 180, 2);
    let cursorY = 398;
    for (const line of titleLines) {
      ctx.fillText(line, W / 2, cursorY);
      cursorY += 74;
    }

    // Optional Host Handle
    const hostClean = (payload.host || '').trim().replace(/^@+/, '');
    if (hostClean) {
      ctx.font = '600 30px "Inter", "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = '#FACC15';
      const hostPrefix = lang === 'en' ? 'Hosted by @' : 'Organizado por @';
      ctx.fillText(hostPrefix + hostClean, W / 2, cursorY + 14);
      cursorY += 68;
    } else {
      cursorY += 22;
    }

    // Winners Header
    const winners = payload.winners || [];
    const winnersLabel = winners.length === 1
      ? (lang === 'en' ? 'WINNER' : 'GANADOR/A')
      : (lang === 'en' ? 'WINNERS' : 'GANADORES');
    ctx.font = '800 24px "Plus Jakarta Sans", "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = '#FACC15';
    ctx.fillText(winnersLabel, W / 2, cursorY + 26);
    cursorY += 68;

    // Render Winner Cards (up to 5 on canvas, rest summarized cleanly)
    const shownWinners = winners.slice(0, 5);
    const cardW = W - 160;
    const cardX = 80;
    const cardH = shownWinners.length <= 2 ? 156 : (shownWinners.length === 3 ? 132 : 112);
    const cardGap = 20;

    shownWinners.forEach((w, idx) => {
      drawRoundedRect(ctx, cardX, cursorY, cardW, cardH, 28);
      const grad = ctx.createLinearGradient(cardX, cursorY, cardX + cardW, cursorY + cardH);
      grad.addColorStop(0, 'rgba(250, 204, 21, 0.16)');
      grad.addColorStop(1, 'rgba(24, 24, 27, 0.96)');
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.55)';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      // Rank Circle
      const rCx = cardX + 68;
      const rCy = cursorY + cardH / 2;
      ctx.beginPath();
      ctx.arc(rCx, rCy, 32, 0, Math.PI * 2);
      ctx.fillStyle = '#FACC15';
      ctx.fill();
      ctx.textAlign = 'center';
      ctx.fillStyle = '#0A0A0A';
      ctx.font = '800 28px "Plus Jakarta Sans", "Segoe UI", system-ui, sans-serif';
      ctx.fillText('#' + (idx + 1), rCx, rCy + 2);

      // Winner @handle
      ctx.textAlign = 'left';
      ctx.fillStyle = '#FFFFFF';
      const handleFontSize = shownWinners.length <= 2 ? 44 : 36;
      ctx.font = '800 ' + handleFontSize + 'px "Plus Jakarta Sans", "Segoe UI", system-ui, sans-serif';
      let displayHandle = '@' + w.username;
      const maxHandleW = cardW - 160;
      while (displayHandle.length > 6 && ctx.measureText(displayHandle).width > maxHandleW) {
        displayHandle = displayHandle.slice(0, -2) + '…';
      }
      ctx.fillText(displayHandle, cardX + 124, w.verifiedFollower ? rCy - 14 : rCy + 2);

      if (w.verifiedFollower) {
        ctx.font = '700 22px "Inter", "Segoe UI", system-ui, sans-serif';
        ctx.fillStyle = '#34D399';
        ctx.fillText(
          lang === 'en' ? '✓ Verified follower' : '✓ Seguidor verificado',
          cardX + 124,
          rCy + 28
        );
      }

      cursorY += cardH + cardGap;
    });

    if (winners.length > 5) {
      ctx.textAlign = 'center';
      ctx.font = '700 26px "Inter", "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = '#A1A1AA';
      ctx.fillText('+' + (winners.length - 5) + (lang === 'en' ? ' more winners' : ' ganadores más'), W / 2, cursorY + 14);
      cursorY += 46;
    }

    // Optional Alternates Box
    const alternates = payload.alternates || [];
    if (alternates.length > 0 && cursorY < 1380) {
      cursorY += 20;
      ctx.textAlign = 'center';
      ctx.font = '700 22px "Plus Jakarta Sans", "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = '#A1A1AA';
      ctx.fillText(lang === 'en' ? 'ALTERNATES' : 'SUPLENTES', W / 2, cursorY);
      cursorY += 38;

      const altText = alternates.slice(0, 4).map((a, i) => (i + 1) + '. @' + a.username).join('   ·   ');
      ctx.font = '600 24px "Inter", "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = '#E4E4E7';
      const altLines = wrapLines(ctx, altText, W - 180, 2);
      for (const al of altLines) {
        ctx.fillText(al, W / 2, cursorY);
        cursorY += 36;
      }
    }

    // Verification Footer Metadata Card
    const metaY = 1490;
    const metaH = 210;
    drawRoundedRect(ctx, 80, metaY, W - 160, metaH, 24);
    ctx.fillStyle = '#141418';
    ctx.fill();
    ctx.strokeStyle = '#27272A';
    ctx.lineWidth = 2;
    ctx.stroke();

    const dateStr = (payload.timestamp || new Date()).toLocaleString(lang === 'en' ? 'en-US' : 'es-AR', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });

    ctx.textAlign = 'center';
    ctx.font = '700 26px "Inter", "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = '#FAFAFA';
    const partLabel = lang === 'en'
      ? (payload.validCount + ' valid entries  ·  ' + payload.uniqueCount + ' unique accounts')
      : (payload.validCount + ' participaciones válidas  ·  ' + payload.uniqueCount + ' cuentas únicas');
    ctx.fillText(partLabel, W / 2, metaY + 56);

    ctx.font = '600 23px "Inter", "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = payload.followerCheckActive ? '#34D399' : '#A1A1AA';
    const checkLine = payload.followerCheckActive
      ? (lang === 'en' ? '✓ Follower requirement verified locally' : '✓ Requisito de seguidor verificado localmente')
      : (lang === 'en' ? 'Cryptographic random selection (100% local)' : 'Selección aleatoria criptográfica (100% local)');
    ctx.fillText(checkLine, W / 2, metaY + 106);

    ctx.font = '700 24px ui-monospace, SFMono-Regular, Consolas, monospace';
    ctx.fillStyle = '#FACC15';
    ctx.fillText('ID: ' + (payload.code || 'VN-0000-0000') + '   •   ' + dateStr, W / 2, metaY + 160);

    // Bottom VeriNauta Watermark Footer
    ctx.font = '600 24px "Inter", "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = '#71717A';
    ctx.fillText(
      lang === 'en'
        ? 'Verified 100% free & private at'
        : 'Verificado 100% gratis y sin contraseñas en',
      W / 2,
      1772
    );
    ctx.font = '800 32px "Plus Jakarta Sans", "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = '#FACC15';
    ctx.fillText('verinauta.joapps.com.ar', W / 2, 1820);
  }

  global.VeriNauta = global.VeriNauta || {};
  global.VeriNauta.Giveaway = {
    parseParticipants,
    pickWinners,
    renderStoryCertificate
  };
})(window);
