import test from 'node:test';
import assert from 'node:assert/strict';
import { cases } from '../bench/cases.js';
import { detectEncoding, stripBom } from '../src/detect.js';
import { decodeBytes } from '../src/convert.js';

/**
 * 语料库回归测试。
 *
 * `bench/run.js` 给人看，这个文件给 CI 看：任何一条真实场景的退化都会变红。
 */

for (const testCase of cases) {
  const strict = testCase.strictEncoding !== false;

  test(`${testCase.id} — 检测 ${testCase.expectEncoding.join('|')}`, { skip: !strict ? '短文本有歧义，仅记录不判定' : false }, () => {
    const detection = detectEncoding(testCase.bytes);
    assert.ok(
      testCase.expectEncoding.includes(detection.encoding),
      `期望 ${testCase.expectEncoding.join('|')}，实际 ${detection.encoding}（置信度 ${detection.confidence}）`,
    );
  });

  if (testCase.repair === 'none') {
    test(`${testCase.id} — 干净文件不得被改写`, () => {
      const decoded = decodeBytes(testCase.bytes, { repair: true });
      assert.equal(decoded.changed, false, '检测到误伤：干净文件被当成了乱码');
      // 对比同一份字节（含 BOM）在不修复时的解码结果
      const plain = decodeBytes(testCase.bytes, { repair: false });
      assert.equal(decoded.text, plain.text, '修复不应改变干净文件的文本');
    });
  } else {
    test(`${testCase.id} — 修复为「${testCase.expectText.slice(0, 12)}」`, () => {
      const decoded = decodeBytes(testCase.bytes, { repair: true });
      if (testCase.repair === 'exact') {
        assert.equal(decoded.text, testCase.expectText);
      } else {
        assert.ok(decoded.text.startsWith(testCase.expectText), `实际: ${decoded.text.slice(0, 40)}`);
      }
    });
  }
}
