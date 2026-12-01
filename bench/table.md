| 案例 | 场景 | 期望编码 | 实际检测 | 检测 | 修复 |
|---|---|---|---|---|---|
| `bank-csv-gbk` | 银行对账单 CSV（GBK + CRLF） | gb18030 | gb18030 | ✅ | 不改动 ✅ |
| `erp-log-gbk` | ERP 日志（GBK） | gb18030 | gb18030 | ✅ | 不改动 ✅ |
| `legacy-xml-gb2312` | 声明 GB2312 的老 XML | gb18030 | gb18030 | ✅ | 不改动 ✅ |
| `excel-csv-utf8-bom` | Excel 另存的 CSV（UTF-8 BOM） | utf-8 | utf-8 | ✅ | 不改动 ✅ |
| `notepad-unicode` | 记事本「Unicode」（UTF-16LE） | utf-16le | utf-16le | ✅ | 不改动 ✅ |
| `big5-traditional` | 繁体客户资料（Big5） | big5 | big5 | ✅ | 不改动 ✅ |
| `sjis-japanese` | 日文邮件模板（Shift-JIS） | shift_jis | shift_jis | ✅ | 不改动 ✅ |
| `plain-utf8` | 正常 UTF-8（无 BOM） | utf-8 | utf-8 | ✅ | 不改动 ✅ |
| `utf8-as-gbk` | UTF-8 被 GB18030 读过一次 | utf-8 | utf-8 | ✅ | 正确 ✅ |
| `gbk-as-latin1` | GBK 被 Latin-1 读过一次 | utf-8 | utf-8 | ✅ | 正确 ✅ |
| `latin1-as-cp1252` | UTF-8 被 CP1252 读过一次（西文） | utf-8 | utf-8 | ✅ | 正确 ✅ |
| `truncated-utf8` | 截断的 UTF-8 尾部 | utf-8 | utf-8 | ✅ | 不改动 ✅ |
| `gbk-mostly-ascii` | 以 ASCII 为主的 GBK CSV | gb18030 | gb18030 | ✅ | 不改动 ✅ |
| `clean-utf8-rare` | 合法 UTF-8 的生僻字短文本 | utf-8 | utf-8 | ✅ | 不改动 ✅ |
| `utf8-as-gbk-short` | 短乱码串（UTF-8 被 GB18030 读过） | utf-8 | utf-8 | ✅ | 正确 ✅ |
| `ascii-only` | 纯 ASCII | utf-8 | utf-8 | ✅ | 不改动 ✅ |
| `empty-file` | 空文件 | utf-8 | utf-8 | ✅ | 不改动 ✅ |
| `short-two-hanzi-gbk` | 只有两个汉字的 GBK 文件 | gb18030 | gb18030 | ✅ | 不改动 ✅ |
| `big-log-gbk` | 约 1 MB 的 GBK 日志 | gb18030 | gb18030 | ✅ | 不改动 ✅ |

- 检测准确率：**18/18**（100.0%）
- 修复准确率：**4/4**（100.0%）
- 误伤（把干净文件改坏）：**0**
- 全量跑完耗时：477 ms（最大样本 0.81 MB）
