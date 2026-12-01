/**
 * Character-to-byte lookup tables for legacy CJK encodings.
 *
 * iconv-lite and the ICU decoders behind TextDecoder do not always agree on the
 * mapping of a few code points, which breaks the exact inverse a repair needs.
 * These tables are built from the same decoder that reads the bytes, so
 * encode→decode is a guaranteed round trip.
 */

import iconv from 'iconv-lite';

/** Ranges that produce exactly one code point per two bytes. */
const TWO_BYTE_RANGES = {
  gb18030: { leads: [0x81, 0xfe], trails: [0x40, 0xfe] },
  big5: { leads: [0xa1, 0xf9], trails: [0x40, 0x7e, 0xa1, 0xfe] },
  'euc-kr': { leads: [0xa1, 0xfe], trails: [0xa1, 0xfe] },
};

const maps = new Map();

/**
 * Build (once) the code point → bytes table for an encoding.
 * @param {string} encoding - Encoding label.
 * @returns {Map<string, Buffer>|null} lookup table, or null when unsupported
 */
function buildMap(encoding) {
  if (maps.has(encoding)) return maps.get(encoding);

  let map = null;
  const spec = TWO_BYTE_RANGES[encoding];
  if (spec) {
    map = new Map();
    const decoder = new TextDecoder(encoding);
    // Single high bytes are legal in GB18030 (0x80 = EURO SIGN, half-width kana
    // in Shift-JIS); they must win over any two-byte interpretation.
    for (let byte = 0x80; byte <= 0xff; byte += 1) {
      const text = decoder.decode(Uint8Array.of(byte));
      if ([...text].length !== 1 || text === '\uFFFD') continue;
      if (!map.has(text)) map.set(text, Buffer.from([byte]));
    }
    for (let lead = spec.leads[0]; lead <= spec.leads[1]; lead += 1) {
      for (let t = 0; t < spec.trails.length; t += 2) {
        const from = spec.trails[t];
        const to = spec.trails[t + 1];
        for (let trail = from; trail <= to; trail += 1) {
          if (trail === 0x7f) continue;
          const text = decoder.decode(Uint8Array.of(lead, trail));
          if ([...text].length !== 1) continue;
          if (!map.has(text)) map.set(text, Buffer.from([lead, trail]));
        }
      }
    }
  } else if (iconv.encodingExists(encoding)) {
    // single-byte encodings are unambiguous
    map = new Map();
    for (let byte = 0x80; byte <= 0xff; byte += 1) {
      const text = new TextDecoder(encoding).decode(Uint8Array.of(byte));
      if ([...text].length !== 1) continue;
      if (!map.has(text)) map.set(text, Buffer.from([byte]));
    }
  }

  maps.set(encoding, map);
  return map;
}

/**
 * Encode text into a legacy encoding using the shared decoder's own table.
 * @param {string} text - Text to encode.
 * @param {string} encoding - Encoding label.
 * @returns {{bytes: Buffer, skipped: number}|null} bytes, plus the number of unmappable characters, or null when unsupported
 */
export function encodeViaTable(text, encoding) {
  const map = buildMap(encoding);
  if (map === null) return null;
  const chunks = [];
  let skipped = 0;
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (cp < 0x80) {
      chunks.push(Buffer.from([cp]));
      continue;
    }
    const bytes = map.get(ch);
    if (bytes === undefined) {
      skipped += 1;
      continue;
    }
    chunks.push(bytes);
  }
  return { bytes: Buffer.concat(chunks), skipped };
}
