/**
 * Pure, VS Code-free helpers so the extension logic can be tested with `node --test`.
 */

import { detectEncoding, stripBom } from '../../../src/detect.js';
import { decodeBytes, convertBuffer } from '../../../src/convert.js';

/**
 * Describe a file: detected encoding plus whether repair would change it.
 * @param {Buffer} buf - Raw bytes.
 * @returns {{encoding: string, confidence: number, bom: string, size: number, preview: string, repairable: boolean, repairedPreview: string|null, lostBytes: number}} analysis
 */
export function analyze(buf) {
  const detection = detectEncoding(buf);
  const { body } = stripBom(buf);
  const plain = decodeBytes(body, { repair: false });
  const repaired = decodeBytes(buf, { repair: true });
  return {
    encoding: detection.encoding,
    confidence: detection.confidence,
    bom: detection.bom,
    size: buf.length,
    preview: previewOf(plain.text),
    repairable: repaired.changed,
    repairedPreview: repaired.changed ? previewOf(repaired.text) : null,
    lostBytes: repaired.lostBytes,
  };
}

/**
 * Repair mojibake text inside a buffer.
 * @param {Buffer} buf - Raw bytes.
 * @returns {{changed: boolean, text: string, steps: Array<object>, lostBytes: number}} repair result
 */
export function repair(buf) {
  const decoded = decodeBytes(buf, { repair: true });
  return {
    changed: decoded.changed,
    text: decoded.text,
    steps: decoded.repairs,
    lostBytes: decoded.lostBytes,
  };
}

/**
 * Re-encode a buffer as UTF-8 with a BOM so Excel opens it correctly.
 * @param {Buffer} buf - Raw bytes.
 * @returns {{output: Buffer, from: string}} converted bytes
 */
export function toUtf8Bom(buf) {
  const result = convertBuffer(buf, { to: 'utf-8', bom: true, repair: true });
  return { output: result.output, from: result.from };
}

/**
 * A one-line preview, safe to show in a notification.
 * @param {string} text - Decoded text.
 * @param {number} [limit=80] - Maximum characters.
 * @returns {string} preview
 */
export function previewOf(text, limit = 80) {
  const single = text.replace(/\s+/g, ' ').trim();
  return single.length > limit ? `${single.slice(0, limit)}…` : single;
}
