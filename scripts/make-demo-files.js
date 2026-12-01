/**
 * Generate the demo fixtures used by `npm run demo` and the README screenshots.
 * Produces files that reproduce the three classic Chinese mojibake accidents.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import iconv from 'iconv-lite';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const DEMO = join(ROOT, 'demo');

const SALES_CSV =
  '订单号,客户,城市,金额,状态\n' +
  'A1001,张伟,北京,3280.00,已发货\n' +
  'A1002,李娜,上海,1599.50,待付款\n' +
  'A1003,王强,广州,880.00,已完成\n' +
  'A1004,陈静,深圳,4210.75,已发货\n';

const REPORT_TXT =
  '季度总结\n' +
  '本季度整体表现良好，华东区域增长最快。\n' +
  '下一步计划：扩充电商渠道，优化物流成本。\n';

mkdirSync(DEMO, { recursive: true });

// 1. A CSV exported by an old Windows system: GBK bytes, no BOM.
//    Excel on a UTF-8 machine shows "姓名" as "濮撳悕" style garbage.
writeFileSync(join(DEMO, '销售数据_gbk.csv'), iconv.encode(SALES_CSV, 'gbk'));

// 2. A UTF-8 file that a legacy tool opened as GBK and saved back.
//    This is the "鏂囦欢" / "锟斤拷" family of accidents.
writeFileSync(
  join(DEMO, '乱码报告.txt'),
  Buffer.from(iconv.decode(Buffer.from(REPORT_TXT, 'utf8'), 'gb18030'), 'utf8'),
);

// 3. A UTF-8 file whose bytes were labelled Latin-1 by a web form.
writeFileSync(
  join(DEMO, 'latin1_mojibake.txt'),
  Buffer.from(Buffer.from('café crème à la française', 'utf8').toString('latin1'), 'utf8'),
);

// 4. A healthy UTF-8 file with BOM, to show the tool leaves it alone.
writeFileSync(
  join(DEMO, '正常_utf8.csv'),
  Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(SALES_CSV, 'utf8')]),
);

process.stdout.write(`已生成演示文件到 ${DEMO}\n`);
