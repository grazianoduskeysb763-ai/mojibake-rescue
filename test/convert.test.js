import test from 'node:test';
import assert from 'node:assert/strict';
import iconv from 'iconv-lite';
import { convertBuffer, decodeBytes, encodeText } from '../src/convert.js';

const ZH = '姓名,城市\n张三,北京\n李四,上海\n';

test('GBK -> UTF-8 并加 BOM', () => {
  const gbk = iconv.encode(ZH, 'gbk');
  const result = convertBuffer(gbk, { to: 'utf-8', bom: true });
  assert.equal(result.from, 'gb18030');
  assert.deepEqual([...result.output.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
  assert.equal(result.output.subarray(3).toString('utf8'), ZH);
});

test('UTF-8 -> GB18030 可无损往返', () => {
  const gbk = convertBuffer(Buffer.from(ZH, 'utf8'), { to: 'gb18030' });
  const back = convertBuffer(gbk.output, { to: 'utf-8' });
  assert.equal(back.text, ZH);
});

test('转换时修复 UTF-8 被误读为 GB18030 的文本', () => {
  // 12 UTF-8 bytes decode to 6 GB18030 pairs, so nothing is lost and the repair is exact.
  const corrupted = iconv.decode(Buffer.from('你好世界', 'utf8'), 'gb18030');
  const result = convertBuffer(Buffer.from(corrupted, 'utf8'), { to: 'utf-8', repair: true });
  assert.ok(result.repairs.length > 0, '应当发生修复');
  assert.equal(result.text, '你好世界');
});

test('关闭修复时保持原文', () => {
  const corrupted = iconv.decode(Buffer.from('你好，世界', 'utf8'), 'gb18030');
  const result = convertBuffer(Buffer.from(corrupted, 'utf8'), { to: 'utf-8', repair: false });
  assert.equal(result.text, corrupted);
});

test('拒绝不支持的目标编码', () => {
  assert.throws(() => convertBuffer(Buffer.from('x'), { to: 'koi8-r' }), /unsupported target/);
});

test('encodeText 与 decodeBytes 往返一致', () => {
  const bytes = encodeText(ZH, 'utf-16le', { bom: true });
  const decoded = decodeBytes(bytes, { repair: false });
  assert.equal(decoded.encoding, 'utf-16le');
  assert.equal(decoded.text, ZH);
});
