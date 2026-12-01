/**
 * Public API of mojibake-rescue.
 *
 * @example
 * import { detectEncoding, convertBuffer, repairText } from 'mojibake-rescue'
 * const { encoding } = detectEncoding(buf)
 * const { output } = convertBuffer(buf, { to: 'utf-8', bom: true })
 */

export { detectEncoding, detectBom, stripBom, tryDecode, LEGACY_CANDIDATES } from './detect.js';
export { repairText, isRepairable } from './repair.js';
export { convertBuffer, decodeBytes, encodeText, TARGETS } from './convert.js';
export { scoreText, textQuality, artifactCount, looksLikeMojibake, charStats } from './text.js';
