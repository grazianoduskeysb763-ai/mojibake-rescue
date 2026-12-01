/**
 * Zero-dependency HTTP server: static demo UI plus the analyze/convert API.
 * Everything runs locally; uploaded bytes never leave the machine.
 */

import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { dirname, extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import iconv from 'iconv-lite';
import { detectEncoding, stripBom } from './detect.js';
import { convertBuffer, decodeBytes, TARGETS } from './convert.js';

const WEB_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'web');
const MAX_BODY = 25 * 1024 * 1024;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
};

function send(res, status, body, headers = {}) {
  res.writeHead(status, {
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...headers,
  });
  res.end(body);
}

function sendJson(res, status, payload) {
  send(res, status, Buffer.from(JSON.stringify(payload), 'utf8'), {
    'Content-Type': 'application/json; charset=utf-8',
  });
}

function readBody(req) {
  return new Promise((resolvePromise, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new Error('文件超过 25 MB 限制'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolvePromise(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function hexPreview(buf, limit = 32) {
  return [...buf.subarray(0, limit)].map((b) => b.toString(16).padStart(2, '0')).join(' ');
}

function preview(text, limit = 160) {
  return text.replace(/\s+/g, ' ').trim().slice(0, limit);
}

function serveStatic(res, urlPath) {
  const relative = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  const target = normalize(join(WEB_DIR, relative));
  if (!target.startsWith(WEB_DIR + sep)) {
    send(res, 403, 'forbidden');
    return;
  }
  try {
    const body = readFileSync(target);
    send(res, 200, body, { 'Content-Type': MIME[extname(target)] ?? 'application/octet-stream' });
  } catch {
    send(res, 404, 'not found');
  }
}

const SAMPLE_CSV =
  '订单号,客户,城市,金额,状态\n' +
  'A1001,张伟,北京,3280.00,已发货\n' +
  'A1002,李娜,上海,1599.50,待付款\n' +
  'A1003,王强,广州,880.00,已完成\n' +
  'A1004,陈静,深圳,4210.75,已发货\n';

/**
 * A GBK-encoded sample file, so visitors can try the tool without having one.
 * @param {import('node:http').ServerResponse} res - Response.
 */
function sendSample(res) {
  const body = iconv.encode(SAMPLE_CSV, 'gbk');
  send(res, 200, body, {
    'Content-Type': 'text/csv',
    'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent('示例_销售数据_gbk.csv')}`,
  });
}

/**
 * Analyze a file: encoding, confidence, BOM, and whether repair would help.
 * @param {Buffer} buf - Raw bytes.
 * @param {string} name - Display name.
 * @returns {object} analysis payload
 */
export function analyze(buf, name = '') {
  const detection = detectEncoding(buf);
  const { body } = stripBom(buf);
  let decoded;
  try {
    decoded = decodeBytes(buf, { repair: true });
  } catch (error) {
    return { name, size: buf.length, error: error.message };
  }
  const plain = decodeBytes(body, { repair: false });
  return {
    name,
    size: buf.length,
    encoding: detection.encoding,
    confidence: detection.confidence,
    bom: detection.bom,
    score: detection.score,
    alternatives: detection.alternatives,
    hex: hexPreview(body),
    preview: preview(plain.text),
    repairable: decoded.changed,
    repairedPreview: decoded.changed ? preview(decoded.text) : null,
    lostBytes: decoded.lostBytes,
    repairs: decoded.repairs,
    targets: TARGETS,
  };
}

/**
 * Create the request handler.
 * @returns {(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => void} handler
 */
export function createHandler() {
  return async (req, res) => {
    try {
      // Parsing the request target can throw on malformed input (`//?/x`); keep it
      // inside the handler's try so a single bad request returns 400 instead of
      // crashing the whole server via an unhandled rejection.
      const url = new URL(req.url ?? '/', 'http://localhost');

      if (req.method === 'GET' && (url.pathname === '/' || url.pathname.endsWith('.js') || url.pathname.endsWith('.css'))) {
        serveStatic(res, url.pathname);
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/health') {
        sendJson(res, 200, { ok: true, version: '0.1.0', targets: TARGETS });
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/sample') {
        sendSample(res);
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/analyze') {
        const body = await readBody(req);
        sendJson(res, 200, analyze(body, url.searchParams.get('name') ?? ''));
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/convert') {
        const body = await readBody(req);
        const to = url.searchParams.get('to') ?? 'utf-8';
        const bom = url.searchParams.get('bom') === '1';
        const repair = url.searchParams.get('repair') !== '0';
        const result = convertBuffer(body, { to, bom, repair });
        const name = url.searchParams.get('name') ?? 'converted.txt';
        const stem = name.replace(/\.[^.]+$/, '');
        const ext = name.slice(stem.length) || '.txt';
        send(res, 200, result.output, {
          'Content-Type': 'application/octet-stream',
          'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(`${stem}.${to.replace(/[^a-z0-9]/gi, '')}${ext}`)}`,
          'X-From-Encoding': result.from,
          'X-To-Encoding': result.to,
          'X-Repairs': String(result.repairs.length),
          'Access-Control-Expose-Headers': 'X-From-Encoding, X-To-Encoding, X-Repairs',
        });
        return;
      }
      sendJson(res, 404, { error: 'not found' });
    } catch (error) {
      sendJson(res, 400, { error: error.message });
    }
  };
}

/**
 * Start the demo server.
 * @param {{port?: number, host?: string}} [options] - Listen options.
 * @returns {Promise<import('node:http').Server>} listening server
 */
export function startServer({ port = 18080, host = '127.0.0.1' } = {}) {
  const server = createServer(createHandler());
  return new Promise((resolvePromise, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => resolvePromise(server));
  });
}
