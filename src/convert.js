/**
 * Byte-level conversion: detect, decode, optionally repair, then re-encode.
 */

import iconv from 'iconv-lite';
import { detectEncoding, stripBom, tryDecode } from './detect.js';
import { repairText } from './repair.js';

export const TARGETS = ['utf-8', 'gb18030', 'big5', 'shift_jis', 'utf-16le', 'windows-1252'];

/**
 * Decode raw bytes, auto-detecting the source encoding unless one is given.
 * @param {Buffer} buf - Raw bytes.
 * @param {{encoding?: string, repair?: boolean}} [options] - Decode options.
 * @returns {{text: string, encoding: string, bom: string, confidence: number, repairs: Array<object>, changed: boolean}} decoded result
 */
export function decodeBytes(buf, { encoding, repair = true } = {}) {
  const detection = detectEncoding(buf);
  const source = encoding ?? detection.encoding;
  const { body, bom: strippedBom } = stripBom(buf);
  const bom = encoding && encoding !== detection.encoding ? 'none' : strippedBom;
  let text = tryDecode(body, source, false);
  if (text === null) {
    throw new Error(`cannot decode bytes as ${source}`);
  }
  let repairs = [];
  let changed = false;
  if (repair) {
    const result = repairText(text);
    text = result.text;
    repairs = result.repairs;
    changed = result.changed;
  }
  return {
    text,
    encoding: source,
    bom,
    confidence: detection.confidence,
    repairs,
    changed,
  };
}

/**
 * Encode text into the requested target encoding.
 * @param {string} text - Text to encode.
 * @param {string} [to='utf-8'] - Target encoding.
 * @param {{bom?: boolean}} [options] - Encoding options.
 * @returns {Buffer} encoded bytes
 */
export function encodeText(text, to = 'utf-8', { bom = false } = {}) {
  if (to === 'utf-8') {
    const body = Buffer.from(text, 'utf8');
    return bom ? Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), body]) : body;
  }
  if (to === 'utf-16le') {
    const body = Buffer.from(text, 'utf16le');
    return bom ? Buffer.concat([Buffer.from([0xff, 0xfe]), body]) : body;
  }
  if (!iconv.encodingExists(to)) {
    throw new Error(`unsupported target encoding: ${to}`);
  }
  return iconv.encode(text, to);
}

/**
 * Convert a buffer from its detected encoding into a target encoding.
 * @param {Buffer} buf - Raw bytes.
 * @param {{to?: string, bom?: boolean, repair?: boolean, encoding?: string}} [options] - Conversion options.
 * @returns {{output: Buffer, from: string, to: string, changed: boolean, repairs: Array<object>, confidence: number, text: string}} conversion result
 */
export function convertBuffer(buf, { to = 'utf-8', bom = false, repair = true, encoding } = {}) {
  if (!TARGETS.includes(to)) {
    throw new Error(`unsupported target encoding: ${to} (expected one of ${TARGETS.join(', ')})`);
  }
  const decoded = decodeBytes(buf, { encoding, repair });
  const output = encodeText(decoded.text, to, { bom });
  return {
    output,
    from: decoded.encoding,
    to,
    changed: decoded.changed || decoded.encoding !== to || bom,
    repairs: decoded.repairs,
    confidence: decoded.confidence,
    text: decoded.text,
  };
}
