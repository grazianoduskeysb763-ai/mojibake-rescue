/**
 * Encoding detection.
 *
 * Strategy:
 * 1. A byte-order mark is authoritative.
 * 2. Pure ASCII is valid UTF-8 and needs no guessing.
 * 3. Strict UTF-8 validation settles the most common case; anything that fails
 *    strict validation is definitely not UTF-8.
 * 4. Remaining candidates are decoded strictly (invalid sequences disqualify a
 *    candidate) and ranked by {@link scoreText}.
 */

import { scoreText, artifactCount } from './text.js';

const UTF8 = new TextDecoder('utf-8', { fatal: true });
const STRICT = {
  'utf-8': UTF8,
  gb18030: new TextDecoder('gb18030', { fatal: true }),
  big5: new TextDecoder('big5', { fatal: true }),
  shift_jis: new TextDecoder('shift_jis', { fatal: true }),
  'euc-kr': new TextDecoder('euc-kr', { fatal: true }),
};
const LENIENT = {
  'utf-8': new TextDecoder('utf-8'),
  gb18030: new TextDecoder('gb18030'),
  big5: new TextDecoder('big5'),
  shift_jis: new TextDecoder('shift_jis'),
  'euc-kr': new TextDecoder('euc-kr'),
  'windows-1252': new TextDecoder('windows-1252'),
  'utf-16le': new TextDecoder('utf-16le'),
  'utf-16be': new TextDecoder('utf-16be'),
};

export const LEGACY_CANDIDATES = ['gb18030', 'big5', 'shift_jis', 'euc-kr', 'windows-1252'];

/** @typedef {{encoding: string, confidence: number, bom: string, score: number, artifacts: number, alternatives: Array<{encoding: string, score: number}>}} Detection */

/**
 * Detect the BOM, if any.
 * @param {Buffer} buf - Raw bytes.
 * @returns {'utf-8'|'utf-16le'|'utf-16be'|'none'} bom kind
 */
export function detectBom(buf) {
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) return 'utf-8';
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) return 'utf-16le';
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) return 'utf-16be';
  return 'none';
}

/**
 * Strip the BOM bytes from a buffer.
 * @param {Buffer} buf - Raw bytes.
 * @returns {{body: Buffer, bom: string}} body without BOM, and the BOM kind
 */
export function stripBom(buf) {
  const bom = detectBom(buf);
  if (bom === 'utf-8') return { body: buf.subarray(3), bom };
  if (bom === 'utf-16le' || bom === 'utf-16be') return { body: buf.subarray(2), bom };
  return { body: buf, bom };
}

/**
 * Decode bytes, returning null instead of throwing on invalid input.
 * @param {Buffer} buf - Raw bytes.
 * @param {string} encoding - Encoding label.
 * @param {boolean} [fatal=true] - Reject invalid sequences.
 * @returns {string|null} decoded text, or null when the bytes are invalid
 */
export function tryDecode(buf, encoding, fatal = true) {
  try {
    const decoder = fatal ? STRICT[encoding] : LENIENT[encoding];
    if (!decoder) return null;
    return decoder.decode(buf);
  } catch {
    return null;
  }
}

/**
 * Length of the longest prefix that is itself completely valid UTF-8.
 *
 * Used to tell "the file is UTF-8 but the last character was cut off" from
 * "this is not UTF-8 at all": only a tail gap of a few bytes may be excused.
 *
 * @param {Buffer} buf - Raw bytes.
 * @returns {number} byte length of the valid prefix
 */
export function utf8PrefixLength(buf) {
  let i = 0;
  let complete = 0;
  while (i < buf.length) {
    const lead = buf[i];
    let need;
    if (lead < 0x80) need = 0;
    else if (lead >= 0xc2 && lead <= 0xdf) need = 1;
    else if (lead >= 0xe0 && lead <= 0xef) need = 2;
    else if (lead >= 0xf0 && lead <= 0xf4) need = 3;
    else return complete;
    if (i + need >= buf.length) return complete;
    for (let k = 1; k <= need; k += 1) {
      if ((buf[i + k] & 0xc0) !== 0x80) return complete;
    }
    i += need + 1;
    complete = i;
  }
  return complete;
}

/**
 * Detect the most likely encoding of a byte buffer.
 * @param {Buffer} buf - Raw bytes.
 * @returns {Detection} detection result with ranked alternatives
 */
export function detectEncoding(buf) {
  if (buf.length === 0) {
    return { encoding: 'utf-8', confidence: 1, bom: 'none', score: 0, artifacts: 0, alternatives: [] };
  }

  const bom = detectBom(buf);
  if (bom !== 'none') {
    const body = stripBom(buf).body;
    const encoding = bom === 'utf-8' ? 'utf-8' : bom;
    const text = tryDecode(body, encoding, false) ?? '';
    return {
      encoding,
      confidence: 1,
      bom,
      score: scoreText(text),
      artifacts: artifactCount(text),
      alternatives: [],
    };
  }

  let asciiOnly = true;
  for (const byte of buf) {
    if (byte > 0x7f) {
      asciiOnly = false;
      break;
    }
  }
  if (asciiOnly) {
    const text = tryDecode(buf, 'utf-8', true) ?? '';
    return {
      encoding: 'utf-8',
      confidence: 1,
      bom: 'none',
      score: scoreText(text),
      artifacts: 0,
      alternatives: [],
    };
  }

  const utf8 = tryDecode(buf, 'utf-8', true);
  if (utf8 !== null) {
    return {
      encoding: 'utf-8',
      confidence: 1,
      bom: 'none',
      score: scoreText(utf8),
      artifacts: artifactCount(utf8),
      alternatives: [],
    };
  }

  // Nearly-valid UTF-8: a download that stopped mid-character, or a log cut off
  // in the middle of a multi-byte sequence. Treating these as a legacy encoding
  // would "repair" perfectly good Chinese into mojibake, so recognise them as
  // UTF-8 with a damaged tail instead.
  //
  // The damage must actually be at the *tail*. A GBK CSV such as
  // `id,name,note\n7,文件,ok\n` is mostly ASCII with a few invalid bytes in the
  // middle; without this check it was classified as truncated UTF-8 and every
  // Chinese character was destroyed into U+FFFD.
  const lenientUtf8 = tryDecode(buf, 'utf-8', false);
  if (lenientUtf8 !== null) {
    const bad = (lenientUtf8.match(/\uFFFD/g) ?? []).length;
    const ratio = bad / Math.max(1, lenientUtf8.length);
    const gap = buf.length - utf8PrefixLength(buf);
    const survivors = lenientUtf8.replace(/\uFFFD/g, '');
    const survivorsScore = scoreText(survivors);
    const hasCjk = /[\u4e00-\u9fff]/.test(survivors);
    if (bad > 0 && bad <= 3 && ratio < 0.2 && gap > 0 && gap <= 3 && (hasCjk || survivorsScore >= 0.25)) {
      return {
        encoding: 'utf-8',
        confidence: 0.7,
        bom: 'none',
        score: Number(survivorsScore.toFixed(3)),
        artifacts: bad,
        truncated: true,
        alternatives: [],
      };
    }
  }

  /** @type {Array<{encoding: string, score: number}>} */
  const ranked = [];
  for (const encoding of LEGACY_CANDIDATES) {
    const fatal = encoding !== 'windows-1252';
    const text = tryDecode(buf, encoding, fatal);
    if (text === null) continue;
    ranked.push({ encoding, score: scoreText(text) });
  }
  ranked.sort((a, b) => b.score - a.score);

  const best = ranked[0];
  if (!best) {
    return {
      encoding: 'windows-1252',
      confidence: 0.1,
      bom: 'none',
      score: 0,
      artifacts: 0,
      alternatives: [],
    };
  }
  const second = ranked[1]?.score ?? 0;
  const confidence = Math.max(0.05, Math.min(1, 0.5 + (best.score - second) / 0.25));
  const text = tryDecode(buf, best.encoding, false) ?? '';
  return {
    encoding: best.encoding,
    confidence: Number(confidence.toFixed(2)),
    bom: 'none',
    score: Number(best.score.toFixed(3)),
    artifacts: artifactCount(text),
    alternatives: ranked.slice(1, 4).map((r) => ({ ...r, score: Number(r.score.toFixed(3)) })),
  };
}
