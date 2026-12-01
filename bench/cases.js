/**
 * 真实场景语料库。
 *
 * 每个案例都对应一种在 Windows 上真实发生过的编码事故：银行导出的对账单、
 * 老的 ERP 日志、记事本「Unicode」、Excel 另存的 CSV、网页复制粘贴……
 *
 * 期望值写死在这里，`node bench/run.js` 会逐条比对并给出准确率；
 * `test/corpus.test.js` 会把同一份数据当回归测试跑，任何退化都会让 CI 变红。
 */

import iconv from 'iconv-lite';

const enc = (name) => (text) => iconv.encode(text, name);

/** 银行对账单：GBK + CRLF，金额带千分位，含少数生僻字。 */
const BANK_CSV =
  '交易日期,摘要,对方户名,金额,余额\r\n' +
  '2026-11-01,货款,杭州鸿远贸易有限公司,"1,280,000.00","3,412,553.20"\r\n' +
  '2026-11-03,报销,张伟,"2,450.00","3,410,103.20"\r\n' +
  '2026-11-05,退款,宁波鑫达机械厂,"-18,600.00","3,391,503.20"\r\n';

/** ERP 日志：GBK，中文 + 时间戳 + 堆栈。 */
const ERP_LOG =
  '[2026-11-30 09:12:11] INFO  订单同步开始，共 128 条\n' +
  '[2026-11-30 09:12:13] WARN  客户编码 0042 不存在，已跳过\n' +
  '[2026-11-30 09:12:14] ERROR 库存服务超时：连接被拒绝（10.2.3.4:8080）\n';

/** 老 XML：声明 GB2312，实际是 GBK 字节（含超出 GB2312 范围的字符）。 */
const LEGACY_XML =
  '<?xml version="1.0" encoding="GB2312"?>\n' +
  '<invoice>\n' +
  '  <customer>上海喆鑫电子科技有限公司</customer>\n' +
  '  <amount>88,000.00</amount>\n' +
  '</invoice>\n';

/** 繁体：Big5，港台常用字。 */
const BIG5_TEXT =
  '客戶資料匯入完成，共計 320 筆。\n' +
  '請確認「發票號碼」與「統一編號」是否正確，謝謝。\n';

/** 日文：Shift-JIS。 */
const SJIS_TEXT =
  '顧客データの取り込みが完了しました。\n' +
  '請求書番号と会社名をご確認ください。\n';

/** 正常 UTF-8（无 BOM），中英混排。 */
const PLAIN_UTF8 =
  '项目,负责人,状态\n' +
  '数据迁移,张伟,进行中\n' +
  'API 网关重构,李娜,已完成\n';

/** 已经损坏的文本：UTF-8 字节被 GB18030 读过一次。 */
const CORRUPT_UTF8_AS_GBK = iconv.decode(Buffer.from('你好世界', 'utf8'), 'gb18030');

/** 已经损坏的文本：GBK 字节被 Latin-1 读过一次。 */
const CORRUPT_GBK_AS_LATIN1 = iconv.decode(iconv.encode('你好，世界', 'gbk'), 'latin1');

/** 已经损坏的西文：UTF-8 字节被 CP1252 读过一次。 */
const CORRUPT_LATIN1 = Buffer.from('café crème à la française', 'utf8').toString('latin1');

/** 截断的 UTF-8：一个三字节字符只剩前两个字节。 */
const TRUNCATED = Buffer.concat([
  Buffer.from('订单已生成', 'utf8'),
  Buffer.from([0xe5, 0xae]),
]);

/** 大文件：同一行重复，用于观察吞吐。 */
const BIG_LINE = '2026-11-30 09:12:11 INFO 订单同步成功，客户编码 0042，金额 12800.00 元\n';

/**
 * @typedef {object} Case
 * @property {string} id - 稳定标识，测试里按它引用。
 * @property {string} title - 一句话说明这是什么场景。
 * @property {string} origin - 这个文件在现实中怎么产生的。
 * @property {Buffer} bytes - 原始字节。
 * @property {string[]} expectEncoding - 可接受的检测结果（按优先级）。
 * @property {'none'|'exact'|'prefix'} repair - 对修复结果的期望。
 * @property {string} [expectText] - repair 为 exact/prefix 时的目标文本。
 * @property {boolean} [strictEncoding] - true 表示检测结果必须落在 expectEncoding 内。
 */

/** @type {Case[]} */
export const cases = [
  {
    id: 'bank-csv-gbk',
    title: '银行对账单 CSV（GBK + CRLF）',
    origin: '网银导出，Excel 打开全是「濮撳悕」',
    bytes: enc('gbk')(BANK_CSV),
    expectEncoding: ['gb18030'],
    repair: 'none',
  },
  {
    id: 'erp-log-gbk',
    title: 'ERP 日志（GBK）',
    origin: '十年老系统的滚动日志，用 UTF-8 编辑器打开是乱码',
    bytes: enc('gbk')(ERP_LOG),
    expectEncoding: ['gb18030'],
    repair: 'none',
  },
  {
    id: 'legacy-xml-gb2312',
    title: '声明 GB2312 的老 XML',
    origin: '财务系统模板，声明与实际字节不一致',
    bytes: enc('gbk')(LEGACY_XML),
    expectEncoding: ['gb18030'],
    repair: 'none',
  },
  {
    id: 'excel-csv-utf8-bom',
    title: 'Excel 另存的 CSV（UTF-8 BOM）',
    origin: 'Excel「CSV UTF-8（逗号分隔）」',
    bytes: Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(BANK_CSV, 'utf8')]),
    expectEncoding: ['utf-8'],
    repair: 'none',
  },
  {
    id: 'notepad-unicode',
    title: '记事本「Unicode」（UTF-16LE）',
    origin: '记事本另存为 UTF-16，带 BOM',
    bytes: Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(ERP_LOG, 'utf16le')]),
    expectEncoding: ['utf-16le'],
    repair: 'none',
  },
  {
    id: 'big5-traditional',
    title: '繁体客户资料（Big5）',
    origin: '台湾同事发来的文本',
    bytes: enc('big5')(BIG5_TEXT),
    expectEncoding: ['big5'],
    repair: 'none',
  },
  {
    id: 'sjis-japanese',
    title: '日文邮件模板（Shift-JIS）',
    origin: '日本客户提供的老模板',
    bytes: enc('shift_jis')(SJIS_TEXT),
    expectEncoding: ['shift_jis'],
    repair: 'none',
  },
  {
    id: 'plain-utf8',
    title: '正常 UTF-8（无 BOM）',
    origin: '现代编辑器保存',
    bytes: Buffer.from(PLAIN_UTF8, 'utf8'),
    expectEncoding: ['utf-8'],
    repair: 'none',
  },
  {
    id: 'utf8-as-gbk',
    title: 'UTF-8 被 GB18030 读过一次',
    origin: '用 GBK 打开 UTF-8 文件后另存',
    bytes: Buffer.from(CORRUPT_UTF8_AS_GBK, 'utf8'),
    expectEncoding: ['utf-8'],
    repair: 'exact',
    expectText: '你好世界',
  },
  {
    id: 'gbk-as-latin1',
    title: 'GBK 被 Latin-1 读过一次',
    origin: '网页按 ISO-8859-1 解码 GBK 内容',
    bytes: Buffer.from(CORRUPT_GBK_AS_LATIN1, 'utf8'),
    expectEncoding: ['utf-8'],
    repair: 'exact',
    expectText: '你好，世界',
  },
  {
    id: 'latin1-as-cp1252',
    title: 'UTF-8 被 CP1252 读过一次（西文）',
    origin: '表单提交编码写错',
    bytes: Buffer.from(CORRUPT_LATIN1, 'utf8'),
    expectEncoding: ['utf-8'],
    repair: 'exact',
    expectText: 'café crème à la française',
  },
  {
    id: 'truncated-utf8',
    title: '截断的 UTF-8 尾部',
    origin: '下载中断或日志被截断',
    bytes: TRUNCATED,
    expectEncoding: ['utf-8'],
    repair: 'none',
  },
  {
    id: 'gbk-mostly-ascii',
    title: '以 ASCII 为主的 GBK CSV',
    origin: '报表导出：大量英文列名里夹着两个汉字（真实事故：曾被误判为截断 UTF-8，中文被烧成 U+FFFD）',
    bytes: enc('gbk')(`id,name,note\n7,文件,ok\n`),
    expectEncoding: ['gb18030'],
    repair: 'none',
  },
  {
    id: 'clean-utf8-rare',
    title: '合法 UTF-8 的生僻字短文本',
    origin: '人名与日常词（茅盾、篮球）几乎不含高频字，曾被"修复"成 é / Ϲ 并丢字',
    bytes: Buffer.from('茅盾\n篮球\n', 'utf8'),
    expectEncoding: ['utf-8'],
    repair: 'none',
  },
  {
    id: 'utf8-as-gbk-short',
    title: '短乱码串（UTF-8 被 GB18030 读过）',
    origin: '「一一」的 UTF-8 字节被 GBK 读出后是「涓€涓€」，一处痕迹都不像乱码',
    bytes: Buffer.from(iconv.decode(Buffer.from('一一', 'utf8'), 'gb18030'), 'utf8'),
    expectEncoding: ['utf-8'],
    repair: 'exact',
    expectText: '一一',
  },
  {
    id: 'ascii-only',
    title: '纯 ASCII',
    origin: '英文 CSV，必须保持原样',
    bytes: Buffer.from('id,name,amount\n1,alice,100\n2,bob,200\n', 'ascii'),
    expectEncoding: ['utf-8'],
    repair: 'none',
  },
  {
    id: 'empty-file',
    title: '空文件',
    origin: '零字节，检测不应崩溃',
    bytes: Buffer.alloc(0),
    expectEncoding: ['utf-8'],
    repair: 'none',
  },
  {
    id: 'short-two-hanzi-gbk',
    title: '只有两个汉字的 GBK 文件',
    origin: '短文本，GB 与 Big5 字节空间重叠，容易误判',
    bytes: enc('gbk')('文件'),
    expectEncoding: ['gb18030'],
    repair: 'none',
    strictEncoding: false,
  },
  {
    id: 'big-log-gbk',
    title: '约 1 MB 的 GBK 日志',
    origin: '压测吞吐与内存',
    bytes: enc('gbk')(BIG_LINE.repeat(12000)),
    expectEncoding: ['gb18030'],
    repair: 'none',
  },
];

export {
  BANK_CSV,
  ERP_LOG,
  BIG5_TEXT,
  SJIS_TEXT,
  PLAIN_UTF8,
  CORRUPT_UTF8_AS_GBK,
  CORRUPT_GBK_AS_LATIN1,
  CORRUPT_LATIN1,
};
