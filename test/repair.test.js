import test from 'node:test';
import assert from 'node:assert/strict';
import iconv from 'iconv-lite';
import { repairText, isRepairable } from '../src/repair.js';

const ZH = '这是一个文件转换工具，非常好用。';

test('修复 UTF-8 被当成 GB18030 读取的乱码', () => {
  const corrupted = iconv.decode(Buffer.from(ZH, 'utf8'), 'gb18030');
  const fixed = repairText(corrupted);
  assert.ok(fixed.changed, '应当识别为可修复');
  assert.ok(fixed.text.startsWith('这是一个文件转换工具'), `实际: ${fixed.text}`);
});

test('修复 UTF-8 被当成 latin1 读取的乱码', () => {
  const corrupted = Buffer.from('café crème à la française', 'utf8').toString('latin1');
  const fixed = repairText(corrupted);
  assert.equal(fixed.text, 'café crème à la française');
});

test('修复 GBK 字节被当成 latin1 读取的乱码', () => {
  const corrupted = iconv.decode(iconv.encode('你好，世界', 'gbk'), 'latin1');
  const fixed = repairText(corrupted);
  assert.equal(fixed.text, '你好，世界');
});

test('正常中文不会被改动', () => {
  const fixed = repairText(ZH);
  assert.equal(fixed.changed, false);
  assert.equal(fixed.text, ZH);
});

test('正常英文不会被改动', () => {
  const text = 'The quick brown fox jumps over the lazy dog.';
  assert.equal(repairText(text).changed, false);
});

test('反复修复结果稳定（幂等）', () => {
  const corrupted = iconv.decode(Buffer.from(ZH, 'utf8'), 'gb18030');
  const once = repairText(corrupted).text;
  const twice = repairText(once).text;
  assert.equal(twice, once);
});

test('已经丢失的字节会被保留并计数', () => {
  const corrupted = iconv.decode(Buffer.from(ZH, 'utf8'), 'gb18030');
  const fixed = repairText(corrupted);
  assert.equal(fixed.lostBytes >= 0, true);
  assert.equal(fixed.text.includes('\uFFFD'), fixed.lostBytes > 0);
});

test('isRepairable 对乱码返回 true，对正常文本返回 false', () => {
  const corrupted = iconv.decode(Buffer.from(ZH, 'utf8'), 'gb18030');
  assert.equal(isRepairable(corrupted), true);
  assert.equal(isRepairable(ZH), false);
});
