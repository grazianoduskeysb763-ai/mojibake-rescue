import test from 'node:test';
import assert from 'node:assert/strict';
import iconv from 'iconv-lite';
import { startServer } from '../src/server.js';

const ZH_CSV = '姓名,城市\n张三,北京\n';

async function withServer(fn) {
  const server = await startServer({ port: 0 });
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;
  try {
    await fn(base);
  } finally {
    await new Promise((resolvePromise) => server.close(resolvePromise));
  }
}

test('/api/health 返回就绪状态', async () => {
  await withServer(async (base) => {
    const response = await fetch(`${base}/api/health`);
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.ok, true);
    assert.ok(body.targets.includes('utf-8'));
  });
});

test('/api/analyze 检测 GBK 文件并给出预览', async () => {
  await withServer(async (base) => {
    const response = await fetch(`${base}/api/analyze?name=data.csv`, {
      method: 'POST',
      body: iconv.encode(ZH_CSV, 'gbk'),
    });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.encoding, 'gb18030');
    assert.equal(body.name, 'data.csv');
    assert.ok(body.preview.includes('姓名'));
  });
});

test('/api/convert 返回带 BOM 的 UTF-8 字节', async () => {
  await withServer(async (base) => {
    const response = await fetch(`${base}/api/convert?to=utf-8&bom=1&name=data.csv`, {
      method: 'POST',
      body: iconv.encode(ZH_CSV, 'gbk'),
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('x-from-encoding'), 'gb18030');
    const bytes = Buffer.from(await response.arrayBuffer());
    assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
    assert.equal(bytes.subarray(3).toString('utf8'), ZH_CSV);
  });
});

test('未知路由返回 404', async () => {
  await withServer(async (base) => {
    const response = await fetch(`${base}/api/nope`);
    assert.equal(response.status, 404);
  });
});

test('首页返回 HTML', async () => {
  await withServer(async (base) => {
    const response = await fetch(`${base}/`);
    const html = await response.text();
    assert.equal(response.status, 200);
    assert.ok(html.includes('乱码急救箱'));
  });
});
