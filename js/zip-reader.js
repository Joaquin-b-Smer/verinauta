/* ==========================================================================
   VeriNauta — Pure-JS Streaming ZIP Reader
   Reads Central Directory via File.slice() so even multi-GB Instagram full
   exports extract only the tiny followers/following files in milliseconds,
   100% locally in the browser with zero external dependencies.
   ========================================================================== */

(function (global) {
  'use strict';

  const EOCD_SIG = 0x06054b50;
  const ZIP64_LOCATOR_SIG = 0x07064b50;
  const ZIP64_EOCD_SIG = 0x06064b50;
  const CD_HEADER_SIG = 0x02014b50;
  const LOCAL_HEADER_SIG = 0x04034b50;

  const textDecoder = new TextDecoder('utf-8');

  function readUint64LE(view, offset) {
    const low = view.getUint32(offset, true);
    const high = view.getUint32(offset + 4, true);
    return high * 4294967296 + low;
  }

  function findEOCD(view) {
    const minOffset = Math.max(0, view.byteLength - 65557);
    for (let i = view.byteLength - 22; i >= minOffset; i--) {
      if (view.getUint32(i, true) === EOCD_SIG) {
        const commentLen = view.getUint16(i + 20, true);
        if (i + 22 + commentLen === view.byteLength) {
          return i;
        }
      }
    }
    return -1;
  }

  async function inflateRawToText(compressedBytes) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('UNSUPPORTED_DECOMPRESSION_STREAM');
    }
    const stream = new Blob([compressedBytes])
      .stream()
      .pipeThrough(new DecompressionStream('deflate-raw'));
    return await new Response(stream).text();
  }

  function parseZip64Extra(view, start, length, entry) {
    let pos = start;
    const end = start + length;
    while (pos + 4 <= end) {
      const headerId = view.getUint16(pos, true);
      const dataSize = view.getUint16(pos + 2, true);
      pos += 4;
      if (headerId === 0x0001) {
        let fieldPos = pos;
        if (entry.uncompressedSize === 0xffffffff && fieldPos + 8 <= pos + dataSize) {
          entry.uncompressedSize = readUint64LE(view, fieldPos);
          fieldPos += 8;
        }
        if (entry.compressedSize === 0xffffffff && fieldPos + 8 <= pos + dataSize) {
          entry.compressedSize = readUint64LE(view, fieldPos);
          fieldPos += 8;
        }
        if (entry.localHeaderOffset === 0xffffffff && fieldPos + 8 <= pos + dataSize) {
          entry.localHeaderOffset = readUint64LE(view, fieldPos);
        }
        break;
      }
      pos += dataSize;
    }
  }

  /**
   * Lists entries in a ZIP File and extracts text for entries matching filterFn(path).
   * @param {File|Blob} file
   * @param {(path: string) => boolean} filterFn
   * @returns {Promise<{ entries: Array<{ path: string, text: string }>, totalScanned: number }>}
   */
  async function extractMatchingTextFiles(file, filterFn) {
    if (!file || file.size < 22) {
      throw new Error('INVALID_ZIP');
    }

    const tailSize = Math.min(file.size, 65557);
    const tailStart = file.size - tailSize;
    const tailBuf = await file.slice(tailStart, file.size).arrayBuffer();
    const tailView = new DataView(tailBuf);

    const eocdRel = findEOCD(tailView);
    if (eocdRel === -1) {
      throw new Error('INVALID_ZIP');
    }

    let totalEntries = tailView.getUint16(eocdRel + 10, true);
    let cdSize = tailView.getUint32(eocdRel + 12, true);
    let cdOffset = tailView.getUint32(eocdRel + 16, true);

    // Handle ZIP64 archives (e.g., very large Instagram exports)
    if (
      totalEntries === 0xffff ||
      cdSize === 0xffffffff ||
      cdOffset === 0xffffffff
    ) {
      const locatorRel = eocdRel - 20;
      if (locatorRel >= 0 && tailView.getUint32(locatorRel, true) === ZIP64_LOCATOR_SIG) {
        const zip64EocdOffset = readUint64LE(tailView, locatorRel + 8);
        const z64Buf = await file.slice(zip64EocdOffset, zip64EocdOffset + 56).arrayBuffer();
        const z64View = new DataView(z64Buf);
        if (z64View.byteLength >= 56 && z64View.getUint32(0, true) === ZIP64_EOCD_SIG) {
          totalEntries = readUint64LE(z64View, 32);
          cdSize = readUint64LE(z64View, 40);
          cdOffset = readUint64LE(z64View, 48);
        }
      }
    }

    if (cdOffset + cdSize > file.size) {
      throw new Error('CORRUPT_ZIP');
    }

    const cdBuf = await file.slice(cdOffset, cdOffset + cdSize).arrayBuffer();
    const cdView = new DataView(cdBuf);
    const cdBytes = new Uint8Array(cdBuf);

    const matched = [];
    let ptr = 0;
    let scanned = 0;

    while (ptr + 46 <= cdView.byteLength && scanned < totalEntries) {
      if (cdView.getUint32(ptr, true) !== CD_HEADER_SIG) {
        break;
      }

      const method = cdView.getUint16(ptr + 10, true);
      const compressedSize = cdView.getUint32(ptr + 20, true);
      const uncompressedSize = cdView.getUint32(ptr + 24, true);
      const nameLen = cdView.getUint16(ptr + 28, true);
      const extraLen = cdView.getUint16(ptr + 30, true);
      const commentLen = cdView.getUint16(ptr + 32, true);
      const localHeaderOffset = cdView.getUint32(ptr + 42, true);

      const rawName = cdBytes.subarray(ptr + 46, ptr + 46 + nameLen);
      const path = textDecoder.decode(rawName).replace(/\\/g, '/');

      const entry = {
        path,
        method,
        compressedSize,
        uncompressedSize,
        localHeaderOffset
      };

      if (extraLen > 0) {
        parseZip64Extra(cdView, ptr + 46 + nameLen, extraLen, entry);
      }

      const isDirectory = path.endsWith('/');
      const isMacMetadata = path.startsWith('__MACOSX/') || path.includes('/._');

      if (!isDirectory && !isMacMetadata && (!filterFn || filterFn(path))) {
        matched.push(entry);
      }

      ptr += 46 + nameLen + extraLen + commentLen;
      scanned++;
    }

    const results = [];
    for (const entry of matched) {
      const lhBuf = await file
        .slice(entry.localHeaderOffset, entry.localHeaderOffset + 30)
        .arrayBuffer();
      const lhView = new DataView(lhBuf);
      if (lhView.byteLength < 30 || lhView.getUint32(0, true) !== LOCAL_HEADER_SIG) {
        continue;
      }
      const localNameLen = lhView.getUint16(26, true);
      const localExtraLen = lhView.getUint16(28, true);
      const dataStart = entry.localHeaderOffset + 30 + localNameLen + localExtraLen;
      const dataEnd = dataStart + entry.compressedSize;

      const dataBuf = await file.slice(dataStart, dataEnd).arrayBuffer();
      const dataBytes = new Uint8Array(dataBuf);

      let text = '';
      if (entry.method === 0) {
        text = textDecoder.decode(dataBytes);
      } else if (entry.method === 8) {
        text = await inflateRawToText(dataBytes);
      } else {
        continue;
      }

      results.push({ path: entry.path, text });
    }

    return { entries: results, totalScanned: scanned };
  }

  global.VeriNauta = global.VeriNauta || {};
  global.VeriNauta.ZipReader = {
    extractMatchingTextFiles
  };
})(window);
