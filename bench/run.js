#!/usr/bin/env node
/**
 * 语料库跑分：把「准确率」变成可复现的数字。
 *
 *   node bench/run.js            表格 + 汇总
 *   node bench/run.js --markdown 生成 bench/report.md 用的表格
 *   node bench/run.js --json     机器可读
 *
 * 退出码：1 表示出现回归（严格案例检测错、修复错、或把干净文件改坏）。
 */

import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cases } from './cases.js';
import { detectEncoding, stripBom } from '../src/detect.js';
import { decodeBytes } from '../src/convert.js';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const args = new Set(process.argv.slice(2));

/**
 * 跑单个案例。
 * @param {object} testCase - 语料案例。
 * @returns {object} 结果行
 */
function runCase(testCase) {
  const started = process.hrtime.bigint();
  const detection = detectEncoding(testCase.bytes);
  const { body } = stripBom(testCase.bytes);
  const decoded = decodeBytes(testCase.bytes, { repair: true });
  const plain = decodeBytes(body, { repair: false });
  const elapsedMs = Number(process.hrtime.bigint() - started) / 1e6;

  const encodingOk = testCase.expectEncoding.includes(detection.encoding);
  const isRepairCase = testCase.repair !== 'none';
  let repairOk = true;
  let repairNote = '';

  if (testCase.repair === 'none') {
    // 干净文件绝不能被改动——这是最重要的安全指标
    repairOk = decoded.changed === false;
    if (!repairOk) repairNote = '误伤：干净文件被改写';
  } else if (testCase.repair === 'exact') {
    repairOk = decoded.text === testCase.expectText;
    if (!repairOk) repairNote = `得到「${decoded.text.slice(0, 24)}」`;
  } else if (testCase.repair === 'prefix') {
    repairOk = decoded.text.startsWith(testCase.expectText);
    if (!repairOk) repairNote = `得到「${decoded.text.slice(0, 24)}」`;
  }

  const strict = testCase.strictEncoding !== false;
  const encodingPass = encodingOk || !strict;

  return {
    id: testCase.id,
    title: testCase.title,
    origin: testCase.origin,
    size: testCase.bytes.length,
    detected: detection.encoding,
    confidence: detection.confidence,
    expected: testCase.expectEncoding.join('|'),
    encodingOk,
    encodingPass,
    strict,
    repairMode: testCase.repair,
    repairOk,
    repairNote,
    preview: plain.text.replace(/\s+/g, ' ').trim().slice(0, 28),
    elapsedMs,
    regression: !encodingPass || !repairOk,
  };
}

const results = cases.map(runCase);

const total = results.length;
const strictResults = results.filter((r) => r.strict);
const encodingHits = strictResults.filter((r) => r.encodingOk).length;
const repairCases = results.filter((r) => r.repairMode !== 'none');
const repairHits = repairCases.filter((r) => r.repairOk).length;
const cleanCases = results.filter((r) => r.repairMode === 'none');
const falsePositives = cleanCases.filter((r) => !r.repairOk).length;
const regressions = results.filter((r) => r.regression);
const totalMs = results.reduce((sum, r) => sum + r.elapsedMs, 0);
const biggest = results.reduce((a, b) => (a.size > b.size ? a : b));

if (args.has('--json')) {
  process.stdout.write(`${JSON.stringify({
    generatedAt: new Date().toISOString(),
    totals: {
      cases: total,
      encoding: { hits: encodingHits, of: strictResults.length },
      repair: { hits: repairHits, of: repairCases.length },
      falsePositives,
      regressions: regressions.length,
    },
    results,
  }, null, 2)}\n`);
  process.exit(regressions.length === 0 ? 0 : 1);
}

if (args.has('--markdown')) {
  const lines = [
    '| 案例 | 场景 | 期望编码 | 实际检测 | 检测 | 修复 |',
    '|---|---|---|---|---|---|',
    ...results.map((r) => {
      const enc = r.encodingOk ? '✅' : r.strict ? '❌' : '⚠️';
      const rep = r.repairMode === 'none'
        ? (r.repairOk ? '不改动 ✅' : '误伤 ❌')
        : (r.repairOk ? '正确 ✅' : `失败 ❌ ${r.repairNote}`);
      return `| \`${r.id}\` | ${r.title} | ${r.expected} | ${r.detected} | ${enc} | ${rep} |`;
    }),
    '',
    `- 检测准确率：**${encodingHits}/${strictResults.length}**（${pct(encodingHits, strictResults.length)}）`,
    `- 修复准确率：**${repairHits}/${repairCases.length}**（${pct(repairHits, repairCases.length)}）`,
    `- 误伤（把干净文件改坏）：**${falsePositives}**`,
    `- 全量跑完耗时：${totalMs.toFixed(0)} ms（最大样本 ${(biggest.size / 1024 / 1024).toFixed(2)} MB）`,
  ];
  const target = join(ROOT, 'bench', 'table.md');
  writeFileSync(target, `${lines.join('\n')}\n`, 'utf8');
  process.stdout.write(`${lines.join('\n')}\n\n已写入 ${target}\n`);
  process.exit(regressions.length === 0 ? 0 : 1);
}

function pct(hit, of) {
  return of === 0 ? 'n/a' : `${((hit / of) * 100).toFixed(1)}%`;
}

const pad = (text, width) => {
  const s = String(text);
  // 中文字符按两个宽度计算，保证表格对齐
  const w = [...s].reduce((n, ch) => n + (ch.charCodeAt(0) > 0x2e80 ? 2 : 1), 0);
  return s + ' '.repeat(Math.max(0, width - w));
};

process.stdout.write(
  `${pad('案例', 24)}${pad('期望', 12)}${pad('检测', 12)}${pad('检测结果', 10)}${pad('修复', 14)}耗时\n`,
);
process.stdout.write(`${'-'.repeat(80)}\n`);
for (const r of results) {
  const encMark = r.encodingOk ? 'OK' : r.strict ? 'FAIL' : 'SKIP(有歧义)';
  const repairMark = r.repairMode === 'none'
    ? (r.repairOk ? '不改动' : '误伤')
    : (r.repairOk ? '正确' : '失败');
  process.stdout.write(
    `${pad(r.id, 24)}${pad(r.expected, 12)}${pad(r.detected, 12)}${pad(encMark, 10)}${pad(repairMark, 14)}${r.elapsedMs.toFixed(1)}ms\n`,
  );
}

process.stdout.write(`\n检测准确率: ${encodingHits}/${strictResults.length} (${pct(encodingHits, strictResults.length)})\n`);
process.stdout.write(`修复准确率: ${repairHits}/${repairCases.length} (${pct(repairHits, repairCases.length)})\n`);
process.stdout.write(`误伤（干净文件被改）: ${falsePositives}\n`);
process.stdout.write(`总耗时: ${totalMs.toFixed(0)} ms；最大样本 ${(biggest.size / 1024 / 1024).toFixed(2)} MB (${biggest.id})\n`);

if (regressions.length > 0) {
  process.stdout.write(`\n回归 ${regressions.length} 项:\n`);
  for (const r of regressions) {
    process.stdout.write(`  - ${r.id}: 检测 ${r.detected}（期望 ${r.expected}）${r.repairNote ? `；${r.repairNote}` : ''}\n`);
  }
} else {
  process.stdout.write('\n没有回归。\n');
}
process.exit(regressions.length === 0 ? 0 : 1);
