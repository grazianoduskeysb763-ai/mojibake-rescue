/**
 * Text quality heuristics.
 *
 * The core idea: real Chinese prose is dominated by a small set of very frequent
 * characters, while text produced by decoding the wrong encoding is dominated by
 * rare CJK ideographs. That difference is a much stronger signal than byte
 * statistics alone, and it also works for UTF-8 text that was mistakenly decoded
 * as GBK ("鏂囦欢" instead of "文件").
 */

/** High-frequency characters in real simplified (and common traditional) prose. */
const COMMON_CHARS =
  '的一是不了人我在有他这为之大来以个中上们到说国和地也子时道出而要于就下得可你年生自会那后能对着事其里所去行过家十用发天如然作方成者多日都三小军二无同么经法当起与好看学进种将还分此心前面又定见只主没公从' +
  '现么但把被让给对从与她它向自己些什么知道因为所以但是如果虽然然后然后已经正在可以应该需要可能觉得问题时候东西地方工作生活学习开始结束结果原因情况' +
  '我们你们他们她们它们这个那个哪些什么怎么怎样多少几个第次每种样条件数据文件表格内容信息时间地点名称号码地址电话手机电脑网络系统软件程序代码功能设置' +
  '請謝對這個們時會說國為來個中上到說和地也子道出而要於就得可你年生自那後能著事其裡所去行過家十用發天如然作方成者多日都三小軍二無同麼經法當起與好看學進種將還分此心前面又定見只主沒公從';

const COMMON = new Set([...COMMON_CHARS]);

/** Characters that should essentially never appear in valid user-facing text. */
const C1_CONTROLS = /[\u0080-\u009F]/g;
const REPLACEMENT = /\uFFFD/g;

/** Classic artifacts of UTF-8 bytes decoded as a single-byte encoding ("cafÃ©", "ÄãºÃ"). */
const LATIN_MOJIBAKE = /[\u00c2-\u00f4][\u0080-\u00bf]/g;

/** Classic artifact of GBK bytes decoded as UTF-8: the three characters below. */
const LOST_CJK = /锟斤拷/g;

const CJK = (cp) => cp >= 0x4e00 && cp <= 0x9fff;
const CJK_EXT = (cp) => cp >= 0x3400 && cp <= 0x4dbf;
const FULLWIDTH = (cp) => cp >= 0xff00 && cp <= 0xffef;
const CJK_PUNCT = (cp) =>
  (cp >= 0x3000 && cp <= 0x303f) || (cp >= 0x2018 && cp <= 0x201d);

const MAX_SCORED_CHARS = 200_000;

/**
 * Character-class statistics for a decoded string.
 * @param {string} text - Decoded text.
 * @returns {{n: number, cjk: number, common: number, latin: number, bad: number}} counts
 */
export function charStats(text) {
  const sample = text.length > MAX_SCORED_CHARS ? text.slice(0, MAX_SCORED_CHARS) : text;
  let n = 0;
  let cjk = 0;
  let common = 0;
  let latin = 0;
  let bad = 0;
  for (const ch of sample) {
    const cp = ch.codePointAt(0);
    if (cp === 9 || cp === 10 || cp === 13 || cp === 32) continue;
    n += 1;
    if (CJK(cp)) {
      cjk += 1;
      if (COMMON.has(ch)) common += 1;
    } else if (CJK_EXT(cp)) {
      cjk += 0.6;
      bad += 1;
    } else if (FULLWIDTH(cp) || CJK_PUNCT(cp)) {
      // neutral: fullwidth ASCII and CJK punctuation are normal in Chinese text
    } else if (cp < 0x20 || cp === 0x7f || cp === 0xfffd) {
      bad += 2;
    } else if (cp < 0x80) {
      latin += 1;
    } else if (cp >= 0xe000 && cp <= 0xf8ff) {
      bad += 2;
    } else {
      // accented letters and other BMP symbols: plausible in latin text
      latin += 0.8;
    }
  }
  return { n, cjk, common, latin, bad };
}

/**
 * Plausibility of a decoded string, 0 (garbage) to ~1 (clean text).
 * Heavily rewards frequent Chinese characters and penalizes control/replacement characters.
 * @param {string} text - Decoded text.
 * @returns {number} plausibility score
 */
export function scoreText(text) {
  const s = charStats(text);
  if (s.n === 0) return 0;
  const cjkRatio = s.cjk / s.n;
  const commonRatio = s.cjk > 0 ? s.common / s.cjk : 0;
  const latinRatio = s.latin / s.n;
  const badRatio = s.bad / s.n;
  // A CJK ratio only counts as evidence when the ideographs are ones people
  // actually use. Garbage CJK (the "鏂囦欢" pattern) is dense but never frequent.
  const cjkPlausibility = Math.min(1, commonRatio / 0.12);
  const cjkTerm = 0.45 * cjkRatio * cjkPlausibility;
  const commonTerm = 0.45 * Math.min(1, commonRatio / 0.35);
  const latinTerm = 0.3 * latinRatio;
  return Math.max(0, Math.min(1, cjkTerm + commonTerm + latinTerm - badRatio));
}

/**
 * Count of visible corruption artifacts. Used both by detection and repair.
 * @param {string} text - Decoded text.
 * @returns {number} artifact count
 */
export function artifactCount(text) {
  const s = charStats(text);
  const cjkRatio = s.n > 0 ? s.cjk / s.n : 0;
  const commonRatio = s.cjk > 0 ? s.common / s.cjk : 0;
  let count = 0;
  // "鏂囦欢": perfectly valid CJK ideographs, but almost none of them are frequent.
  if (cjkRatio > 0.5 && commonRatio < 0.08) count += 2;
  count += (text.match(LATIN_MOJIBAKE) ?? []).length;
  count += (text.match(C1_CONTROLS) ?? []).length;
  count += (text.match(REPLACEMENT) ?? []).length;
  count += (text.match(LOST_CJK) ?? []).length * 3;
  return count;
}

/**
 * Combined quality used to decide whether a repair actually helped.
 * @param {string} text - Decoded text.
 * @returns {{score: number, artifacts: number}} quality
 */
export function textQuality(text) {
  return { score: scoreText(text), artifacts: artifactCount(text) };
}

/**
 * True when the text contains any known corruption artifact.
 * @param {string} text - Decoded text.
 * @returns {boolean} whether the text looks like mojibake
 */
export function looksLikeMojibake(text) {
  return artifactCount(text) > 0;
}

export { COMMON };
