import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import iconv from 'iconv-lite';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const CLI = join(ROOT, 'bin', 'mojibake.js');
const ZH_CSV = '姓名,城市\n张三,北京\n李四,上海\n';

function run(args, options = {}) {
  return new Promise((resolvePromise) => {
    execFile(process.execPath, [CLI, ...args], { cwd: ROOT, encoding: 'buffer' }, (error, stdout, stderr) => {
      resolvePromise({
        code: error ? error.code ?? 1 : 0,
        stdout: stdout.toString('utf8'),
        stderr: stderr.toString('utf8'),
      });
    });
  });
}

test('detect --json 输出编码信息', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mojibake-'));
  const file = join(dir, 'data.csv');
  writeFileSync(file, iconv.encode(ZH_CSV, 'gbk'));
  const { code, stdout } = await run(['detect', file, '--json']);
  const [result] = JSON.parse(stdout);
  assert.equal(code, 0);
  assert.equal(result.encoding, 'gb18030');
  assert.ok(result.size > 0);
  rmSync(dir, { recursive: true, force: true });
});

test('fix --bom 生成 Excel 友好的 UTF-8 文件', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mojibake-'));
  const file = join(dir, 'data.csv');
  writeFileSync(file, iconv.encode(ZH_CSV, 'gbk'));
  const { code, stdout } = await run(['fix', file, '--bom']);
  assert.equal(code, 0, stdout);
  const out = join(dir, 'data.utf8.csv');
  assert.ok(existsSync(out), '应当生成 data.utf8.csv');
  const bytes = readFileSync(out);
  assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
  assert.equal(bytes.subarray(3).toString('utf8'), ZH_CSV);
  rmSync(dir, { recursive: true, force: true });
});

test('fix --dry-run 不写文件', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mojibake-'));
  const file = join(dir, 'data.csv');
  writeFileSync(file, iconv.encode(ZH_CSV, 'gbk'));
  await run(['fix', file, '--dry-run']);
  assert.equal(existsSync(join(dir, 'data.utf8.csv')), false);
  rmSync(dir, { recursive: true, force: true });
});

test('repair 命令修复 UTF-8 被误读为 GB18030 的文本', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mojibake-'));
  const file = join(dir, 'broken.txt');
  const corrupted = iconv.decode(Buffer.from('你好世界', 'utf8'), 'gb18030');
  writeFileSync(file, Buffer.from(corrupted, 'utf8'));
  const { stdout } = await run(['repair', file]);
  assert.ok(stdout.includes('你好世界'), `实际输出: ${stdout}`);
  rmSync(dir, { recursive: true, force: true });
});

test('无参数时打印帮助', async () => {
  const { code, stdout } = await run([]);
  assert.equal(code, 0);
  assert.ok(stdout.includes('mojibake detect'));
});

test('不存在的文件返回非零退出码', async () => {
  const { code, stderr } = await run(['detect', join(tmpdir(), 'no-such-file-xyz.txt')]);
  assert.notEqual(code, 0);
  assert.ok(stderr.length > 0);
});
