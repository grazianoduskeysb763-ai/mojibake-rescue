/**
 * Mojibake repair.
 *
 * Every repair is a lossless round trip: re-encode the visible characters with
 * the encoding that was used to read the bytes, then decode those bytes as the
 * encoding they were originally written in. A candidate is accepted only when it
 * measurably improves text quality, so clean text is never rewritten.
 *
 * Two details make this reliable on real files:
 * - CJK characters are re-encoded through a table built from the same decoder
 *   that read the bytes, because iconv and ICU disagree on a few code points.
 * - When corruption already destroyed bytes (U+FFFD), the intact runs between
 *   the damage markers are repaired independently and the markers are kept.
 */

import iconv from 'iconv-lite';
import { textQuality, charStats } from './text.js';
import { encodeViaTable } from './codec.js';

const REPLACEMENT = '\uFFFD';

/**
 * Ordered (re-encode as, then decode as) candidates.
 * The first two cover UTF-8 read as Latin-1/CP1252 ("cafÃ©"),
 * the next three cover UTF-8 read as a CJK encoding ("鏂囦欢"),
 * the last ones cover GBK/Big5 bytes read as Latin-1 ("ÄãºÃ").
 */
const CHAINS = [
  ['windows-1252', 'utf-8'],
  ['latin1', 'utf-8'],
  ['gb18030', 'utf-8'],
  ['big5', 'utf-8'],
  ['euc-kr', 'utf-8'],
  ['windows-1252', 'gb18030'],
  ['latin1', 'gb18030'],
  ['latin1', 'big5'],
];

const SINGLE_BYTE = new Set(['latin1', 'windows-1252']);

/** Characters a single-byte encoding cannot hold would be silently lost. */
function singleByteLossless(text, encoding) {
  try {
    return iconv.decode(iconv.encode(text, encoding), encoding) === text;
  } catch {
    return false;
  }
}

/**
 * Decode bytes, tolerating a damaged tail (a consumed byte can leave the stream
 * one or two bytes short of a complete sequence).
 * @param {Buffer} bytes - Re-encoded bytes.
 * @param {string} to - Target encoding.
 * @returns {string|null} decoded text, or null when nothing survives
 */
function decodeBest(bytes, to) {
  for (let drop = 0; drop <= 3 && drop < bytes.length; drop += 1) {
    try {
      return new TextDecoder(to, { fatal: true }).decode(bytes.subarray(0, bytes.length - drop));
    } catch {
      // try a shorter tail
    }
  }
  return null;
}

/**
 * Re-encode text with `from`, decode with `to`.
 * @param {string} text - Current text.
 * @param {string} from - Encoding used to re-encode the visible characters.
 * @param {string} to - Encoding the bytes were originally written in.
 * @returns {string|null} candidate repair, or null when impossible
 */
function attempt(text, from, to) {
  let bytes;
  if (SINGLE_BYTE.has(from)) {
    if (!singleByteLossless(text, from)) return null;
    bytes = iconv.encode(text, from);
  } else {
    const encoded = encodeViaTable(text, from);
    if (encoded === null) return null;
    // A character the table cannot hold would silently vanish from the output.
    // Real repairs never need to drop characters, so refuse rather than lose data.
    if (encoded.skipped > 0) return null;
    bytes = encoded.bytes;
  }
  if (bytes.length === 0) return null;
  const decoded = decodeBest(bytes, to);
  return decoded === null || decoded === text ? null : decoded;
}

/**
 * Repair one damage-free run of text.
 * @param {string} input - Text without replacement characters.
 * @param {number} maxRounds - Maximum chained repairs.
 * @returns {{text: string, repairs: Array<{from: string, to: string, score: number}>}} result
 */
function repairRun(input, maxRounds) {
  let current = input;
  let quality = textQuality(current);
  const repairs = [];

  for (let round = 0; round < maxRounds; round += 1) {
    const inStats = charStats(current);
    const inCjkRatio = inStats.n > 0 ? inStats.cjk / inStats.n : 0;
    const cjkDominant = inCjkRatio > 0.8;

    let best = null;
    for (const [from, to] of CHAINS) {
      const candidate = attempt(current, from, to);
      if (candidate === null) continue;
      const next = textQuality(candidate);
      const scoreGain = next.score - quality.score;
      const artifactGain = quality.artifacts - next.artifacts;

      // A relative gain alone is not enough. Rare-but-legitimate Chinese scores
      // close to zero (none of its characters are in the common set), so almost
      // any re-interpretation "improves" it: 茅盾 -> é, 篮球 -> Ϲ. When the input
      // is clearly Chinese, the result must still be Chinese and must actually
      // look like readable text.
      if (cjkDominant) {
        const outStats = charStats(candidate);
        const outCjkRatio = outStats.n > 0 ? outStats.cjk / outStats.n : 0;
        if (outCjkRatio < 0.5) continue;
        if (next.score < 0.5) continue;
      }

      const better = scoreGain > 0.04 || (artifactGain >= 1 && scoreGain > -0.02);
      if (!better) continue;
      if (best === null || next.score > best.quality.score) {
        best = { text: candidate, quality: next, from, to };
      }
    }
    if (best === null) break;
    current = best.text;
    quality = best.quality;
    repairs.push({ from: best.from, to: best.to, score: Number(best.quality.score.toFixed(3)) });
  }

  return { text: current, repairs };
}

/**
 * Repair mojibake by repeatedly applying the chain that improves quality most.
 * @param {string} input - Possibly corrupted text.
 * @param {{maxRounds?: number}} [options] - Repair options.
 * @returns {{text: string, repairs: Array<{from: string, to: string, score: number}>, changed: boolean, lostBytes: number}} repair result
 */
export function repairText(input, { maxRounds = 3 } = {}) {
  if (!input) return { text: input, repairs: [], changed: false, lostBytes: 0 };

  // Fast path: nothing that looks like corruption AND already plausible text
  // means there is nothing to fix. The score condition matters: rare-but-valid
  // Chinese (茅盾, 篮球) also has zero artifacts but scores near zero, and must
  // still be examined — and then rejected by the language check in repairRun.
  const initial = textQuality(input);
  if (!/[^\x00-\x7f]/.test(input)) return { text: input, repairs: [], changed: false, lostBytes: 0 };
  if (initial.artifacts === 0 && initial.score >= 0.55) {
    return { text: input, repairs: [], changed: false, lostBytes: 0 };
  }

  if (!input.includes(REPLACEMENT)) {
    const { text, repairs } = repairRun(input, maxRounds);
    return { text, repairs, changed: text !== input, lostBytes: 0 };
  }

  // Repair the intact runs separately; keep one marker per lost byte.
  const parts = input.split(REPLACEMENT);
  const repairs = [];
  const repaired = parts.map((part) => {
    if (!part) return part;
    const result = repairRun(part, maxRounds);
    repairs.push(...result.repairs);
    return result.text === part ? part : result.text;
  });
  const text = repaired.join(REPLACEMENT);
  return { text, repairs, changed: text !== input, lostBytes: parts.length - 1 };
}

/**
 * One-pass check: would repair change this text?
 * @param {string} text - Text to test.
 * @returns {boolean} whether repair would improve the text
 */
export function isRepairable(text) {
  return repairText(text, { maxRounds: 1 }).changed;
}
