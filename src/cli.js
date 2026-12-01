#!/usr/bin/env node
/**
 * Command line interface.
 *
 * Exit codes: 0 success, 1 usage/runtime error, 2 nothing to do (no change needed).
 */

import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync, existsSync, realpathSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { detectEncoding, stripBom } from './detect.js';
import { convertBuffer, decodeBytes, TARGETS } from './convert.js';

const VERSION = '0.1.0';

const HELP = `mojibake-rescue ${VERSION} — 检测、修复与转换中文乱码

用法:
  mojibake detect <文件...>            检测编码与乱码情况
  mojibake fix <文件...> [选项]        转换为 UTF-8（可导出为 Excel 友好的 CSV）
  mojibake repair <文件>               打印修复后的文本到标准输出
  mojibake serve [--port 18080]        启动网页版

选项:
  --json             以 JSON 输出（便于脚本/CI 使用）
  --to <编码>        目标编码: ${TARGETS.join(' | ')}（默认 utf-8）
  --bom              输出带 BOM（Excel 打开 UTF-8 CSV 不乱码）
  --no-repair        只转编码，不做乱码修复
  --out <目录>       输出目录（默认与源文件同目录）
  --in-place         原地覆盖源文件（会先备份为 .bak；已有备份时用 .bak.1、.bak.2，绝不覆盖旧备份）
  --force            覆盖已存在的输出文件（默认拒绝，避免静默覆盖）
  --dry-run          只报告，不写文件
  -r, --recursive    递归处理目录
  -h, --help         显示帮助
  -v, --version      显示版本

输出命名:
  编码改变 -> <原名>.<目标编码>.<扩展名>   例: 销售数据.utf8.csv
  仅修复   -> <原名>.fixed.<扩展名>        例: 报告.fixed.txt

示例:
  mojibake detect 销售数据.csv
  mojibake fix 销售数据.csv --bom
  mojibake fix ./导出目录 -r --out ./utf8 --bom
  mojibake serve --port 18080
`;

/**
 * Parse `--flag value` / `--flag` / `-f` arguments.
 * @param {string[]} argv - Arguments after the command.
 * @returns {{flags: Set<string>, values: Map<string,string>, positional: string[]}} parsed arguments
 */
function parseArgs(argv) {
  const flags = new Set();
  const values = new Map();
  const positional = [];
  const takesValue = new Set(['to', 'out', 'port', 'host']);
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const name = arg.slice(2);
      if (takesValue.has(name)) {
        const next = argv[i + 1];
        if (next === undefined || next.startsWith('-')) throw new Error(`--${name} 需要一个值`);
        values.set(name, next);
        i += 1;
      } else {
        flags.add(name);
      }
    } else if (arg.startsWith('-') && arg.length > 1) {
      const short = { r: 'recursive', h: 'help', v: 'version' }[arg.slice(1)];
      if (!short) throw new Error(`未知选项: ${arg}`);
      flags.add(short);
    } else {
      positional.push(arg);
    }
  }
  return { flags, values, positional };
}

/** Collect the files a command should operate on, de-duplicated by real path. */
function collectFiles(paths, recursive) {
  const files = [];
  for (const entry of paths) {
    const full = resolve(entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      if (!recursive) throw new Error(`${entry} 是目录，请加 -r/--recursive`);
      for (const child of readdirSync(full)) files.push(...collectFiles([join(full, child)], recursive));
    } else {
      files.push(full);
    }
  }
  // A junction, a symlink, `fix a.csv ./a.csv` or two overlapping globs all make
  // the same file appear twice. Processing it twice with --in-place would rewrite
  // its backup with already-converted bytes, destroying the only copy of the
  // original. De-duplicate on the resolved path.
  const seen = new Set();
  const unique = [];
  for (const file of files) {
    let key = file;
    try {
      key = realpathSync.native(file);
    } catch {
      key = file;
    }
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(file);
  }
  return unique;
}

/**
 * Pick a backup path that never overwrites an existing backup.
 * @param {string} file - Source file.
 * @returns {string} unused backup path
 */
function nextBackupPath(file) {
  let candidate = `${file}.bak`;
  let index = 1;
  while (existsSync(candidate)) {
    candidate = `${file}.bak.${index}`;
    index += 1;
  }
  return candidate;
}

const BINARY_EXT = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.pdf', '.zip', '.gz', '.7z', '.rar',
  '.exe', '.dll', '.so', '.dylib', '.woff', '.woff2', '.ttf', '.xlsx', '.xls', '.docx', '.doc',
  '.pptx', '.mp3', '.mp4', '.mov', '.class', '.jar', '.node',
]);

function looksBinary(buf) {
  const probe = buf.subarray(0, Math.min(buf.length, 4096));
  let zeros = 0;
  for (const byte of probe) if (byte === 0) zeros += 1;
  return probe.length > 0 && zeros / probe.length > 0.1;
}

function humanSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function preview(text, limit = 60) {
  const single = text.replace(/\s+/g, ' ').trim();
  return single.length > limit ? `${single.slice(0, limit)}…` : single;
}

/** `detect` command. */
function commandDetect(files, opts) {
  const results = [];
  for (const file of files) {
    const buf = readFileSync(file);
    const detection = detectEncoding(buf);
    const { body } = stripBom(buf);
    const decoded = decodeBytes(body, { repair: false });
    let repaired = null;
    try {
      repaired = decodeBytes(buf, { repair: true });
    } catch {
      repaired = null;
    }
    results.push({
      file,
      size: buf.length,
      ...detection,
      binary: looksBinary(buf),
      preview: preview(decoded.text),
      repairable: Boolean(repaired?.changed),
      repairedPreview: repaired?.changed ? preview(repaired.text) : null,
      lostBytes: repaired?.lostBytes ?? 0,
    });
  }

  if (opts.flags.has('json')) {
    process.stdout.write(`${JSON.stringify(results, null, 2)}\n`);
    return 0;
  }
  for (const r of results) {
    process.stdout.write(`\n${basename(r.file)}  (${humanSize(r.size)})\n`);
    if (r.binary) {
      process.stdout.write('  二进制文件，跳过\n');
      continue;
    }
    const bom = r.bom === 'none' ? '' : `  BOM=${r.bom}`;
    process.stdout.write(`  编码: ${r.encoding}  置信度 ${r.confidence}${bom}\n`);
    process.stdout.write(`  预览: ${r.preview}\n`);
    if (r.repairable) {
      process.stdout.write(`  可修复乱码 -> ${r.repairedPreview}\n`);
      if (r.lostBytes > 0) process.stdout.write(`  注意: ${r.lostBytes} 个字节已丢失，对应位置会显示为 \uFFFD\n`);
    }
  }
  process.stdout.write('\n');
  return 0;
}

/** `fix` command. */
function commandFix(files, opts) {
  const outDir = opts.values.get('out');
  const to = opts.values.get('to') ?? 'utf-8';
  const bom = opts.flags.has('bom');
  const repair = !opts.flags.has('no-repair');
  const inPlace = opts.flags.has('in-place');
  const dryRun = opts.flags.has('dry-run');
  const force = opts.flags.has('force');
  const reports = [];

  for (const file of files) {
    const buf = readFileSync(file);
    if (BINARY_EXT.has(extname(file).toLowerCase()) || looksBinary(buf)) {
      reports.push({ file, skipped: 'binary' });
      continue;
    }
    let result;
    try {
      result = convertBuffer(buf, { to, bom, repair });
    } catch (error) {
      reports.push({ file, error: error.message });
      continue;
    }

    let target = file;
    if (!inPlace) {
      const name = basename(file);
      const ext = extname(name);
      const stem = ext ? name.slice(0, -ext.length) : name;
      // `utf8` for a real encoding change, `fixed` when only the text was repaired.
      const suffix = result.from === to ? 'fixed' : to.replace(/[^a-z0-9]/gi, '');
      const newName = `${stem}.${suffix}${ext}`;
      target = outDir ? resolve(outDir, newName) : join(dirname(file), newName);
    }

    const entry = {
      file,
      target,
      from: result.from,
      to: result.to,
      bytes: result.output.length,
      repaired: result.repairs.length > 0,
      confidence: result.confidence,
    };

    if (!dryRun) {
      if (target !== file) {
        // Never silently overwrite: an existing output file may be the user's
        // own export, or another source file's product (e.g. `--out` flattening
        // two directories that both contain report.csv).
        if (existsSync(target) && !force) {
          reports.push({ file, error: `目标已存在，未覆盖: ${target}（确认要覆盖请加 --force）` });
          continue;
        }
        mkdirSync(dirname(target), { recursive: true });
      } else {
        writeFileSync(nextBackupPath(file), buf);
      }
      writeFileSync(target, result.output);
    }
    reports.push(entry);
  }

  if (opts.flags.has('json')) {
    process.stdout.write(`${JSON.stringify(reports, null, 2)}\n`);
  } else {
    for (const r of reports) {
      if (r.skipped) process.stdout.write(`跳过 ${basename(r.file)}（二进制）\n`);
      else if (r.error) process.stdout.write(`失败 ${basename(r.file)}: ${r.error}\n`);
      else {
        const note = r.repaired ? '，并修复了乱码' : '';
        process.stdout.write(
          `${dryRun ? '[预演] ' : ''}${basename(r.file)}: ${r.from} -> ${r.to}${note}  =>  ${r.target}\n`,
        );
      }
    }
  }
  const failed = reports.some((r) => r.error);
  return failed ? 1 : 0;
}

/** `repair` command: print repaired text. */
function commandRepair(files, opts) {
  for (const file of files) {
    const decoded = decodeBytes(readFileSync(file), { repair: true });
    if (opts.flags.has('json')) {
      process.stdout.write(`${JSON.stringify({ file, ...decoded, text: decoded.text }, null, 2)}\n`);
    } else {
      process.stdout.write(decoded.text);
      if (!decoded.text.endsWith('\n')) process.stdout.write('\n');
    }
  }
  return 0;
}

/** `serve` command. */
async function commandServe(opts) {
  const { startServer } = await import('./server.js');
  const port = Number(opts.values.get('port') ?? 18080);
  const host = opts.values.get('host') ?? '127.0.0.1';
  const server = await startServer({ port, host });
  process.stdout.write(`乱码急救箱已启动: http://${host}:${port}\n按 Ctrl+C 停止。\n`);
  const shutdown = () => {
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  return new Promise(() => {});
}

async function main(argv) {
  const [command, ...rest] = argv;
  if (!command || command === 'help' || command === '--help' || command === '-h') {
    process.stdout.write(HELP);
    return 0;
  }
  if (command === '--version' || command === '-v' || command === 'version') {
    process.stdout.write(`${VERSION}\n`);
    return 0;
  }

  const opts = parseArgs(rest);
  if (opts.flags.has('help')) {
    process.stdout.write(HELP);
    return 0;
  }

  if (command === 'serve') return commandServe(opts);

  if (opts.positional.length === 0) throw new Error(`${command} 需要至少一个文件路径`);
  const files = collectFiles(opts.positional, opts.flags.has('recursive'));

  switch (command) {
    case 'detect':
      return commandDetect(files, opts);
    case 'fix':
      return commandFix(files, opts);
    case 'repair':
      return commandRepair(files, opts);
    default:
      process.stderr.write(`未知命令: ${command}\n\n${HELP}`);
      return 1;
  }
}

main(process.argv.slice(2))
  .then((code) => process.exit(code))
  .catch((error) => {
    process.stderr.write(`错误: ${error.message}\n`);
    process.exit(1);
  });
