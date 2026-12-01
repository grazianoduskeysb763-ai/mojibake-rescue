import test from 'node:test';
import assert from 'node:assert/strict';
import iconv from 'iconv-lite';
import { detectEncoding, detectBom } from '../src/detect.js';

const ZH = '我们的准备工作已经完成，现在可以开始做一个有意义的小项目了。';

test('检测 GBK 编码的中文文件', () => {
  const detection = detectEncoding(iconv.encode(ZH, 'gbk'));
  assert.equal(detection.encoding, 'gb18030');
  assert.ok(detection.confidence >= 0.6, `置信度偏低: ${detection.confidence}`);
});

test('检测 Big5 编码的繁体文件', () => {
  const traditional = '我們的準備工作已經完成，現在可以開始做一個有意義的小項目了';
  const detection = detectEncoding(iconv.encode(traditional, 'big5'));
  assert.equal(detection.encoding, 'big5');
});

test('识别 UTF-8 BOM', () => {
  const buf = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(ZH, 'utf8')]);
  assert.equal(detectBom(buf), 'utf-8');
  assert.equal(detectEncoding(buf).encoding, 'utf-8');
  assert.equal(detectEncoding(buf).bom, 'utf-8');
});

test('识别 UTF-16LE BOM', () => {
  const buf = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(ZH, 'utf16le')]);
  assert.equal(detectEncoding(buf).encoding, 'utf-16le');
});

test('纯 ASCII 视为 UTF-8', () => {
  const detection = detectEncoding(Buffer.from('id,name\n1,alice\n', 'ascii'));
  assert.equal(detection.encoding, 'utf-8');
  assert.equal(detection.confidence, 1);
});

test('UTF-8 中文不会被误判成 GBK', () => {
  const detection = detectEncoding(Buffer.from(ZH, 'utf8'));
  assert.equal(detection.encoding, 'utf-8');
});

test('西文不会被误判成中文编码', () => {
  const detection = detectEncoding(iconv.encode('café crème à la française', 'windows-1252'));
  assert.notEqual(detection.encoding, 'gb18030');
});

test('空文件不抛异常', () => {
  const detection = detectEncoding(Buffer.alloc(0));
  assert.equal(detection.encoding, 'utf-8');
  assert.equal(detection.confidence, 1);
});
