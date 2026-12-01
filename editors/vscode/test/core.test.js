import test from 'node:test';
import assert from 'node:assert/strict';
import iconv from 'iconv-lite';
import { analyze, repair, toUtf8Bom } from '../src/core.js';

const ZH = '姓名,城市\n张三,北京\n';

test('analyze 识别 GBK 文件', () => {
  const info = analyze(iconv.encode(ZH, 'gbk'));
  assert.equal(info.encoding, 'gb18030');
  assert.equal(info.bom, 'none');
  assert.ok(info.preview.includes('姓名'));
  assert.equal(info.repairable, false);
});

test('analyze 标记可修复的乱码', () => {
  const corrupted = iconv.decode(Buffer.from('你好世界', 'utf8'), 'gb18030');
  const info = analyze(Buffer.from(corrupted, 'utf8'));
  assert.equal(info.repairable, true);
  assert.ok(info.repairedPreview.includes('你好世界'));
});

test('repair 还原乱码文本', () => {
  const corrupted = iconv.decode(Buffer.from('你好世界', 'utf8'), 'gb18030');
  const result = repair(Buffer.from(corrupted, 'utf8'));
  assert.equal(result.changed, true);
  assert.equal(result.text, '你好世界');
  assert.ok(result.steps.length > 0);
});

test('repair 对正常文件不做改动', () => {
  const result = repair(iconv.encode(ZH, 'gbk'));
  assert.equal(result.changed, false);
});

test('toUtf8Bom 输出带 BOM 的 UTF-8', () => {
  const { output, from } = toUtf8Bom(iconv.encode(ZH, 'gbk'));
  assert.equal(from, 'gb18030');
  assert.deepEqual([...output.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
  assert.equal(output.subarray(3).toString('utf8'), ZH);
});
