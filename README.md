# 乱码急救箱 (mojibake-rescue)

[![ci](https://github.com/grazianoduskeysb763-ai/mojibake-rescue/actions/workflows/ci.yml/badge.svg)](https://github.com/grazianoduskeysb763-ai/mojibake-rescue/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-informational.svg)](LICENSE)

> 把「锟斤拷」「鏂囦欢」「cafÃ©」救回正常中文。自动识别 GBK / Big5 / Shift-JIS / UTF-8，一个命令导出 Excel 不再乱码的 CSV。

![网页版界面](docs/screenshot.png)

Excel 打开 CSV 全是 `濮撳悕`、网页复制的中文变成 `â€™`、老系统导出的日志一打开就是 `锟斤拷`——这些都不是数据坏了，而是**字节被用错误的编码读了一遍**。这个工具做三件事：

1. **检测**：告诉你文件到底是用什么编码存的（不是猜后缀，是看字节）。
2. **修复**：把已经被错误解码的文本还原回去。
3. **转换**：转成 UTF-8（可加 BOM），让 Excel、数据库、现代编辑器都能直接打开。

全部在本地完成，不联网、不上传。

## 快速开始

```bash
# 方式一：直接从 GitHub Release 装（无需 npm 账号）
npm install -g https://github.com/grazianoduskeysb763-ai/mojibake-rescue/releases/download/v0.1.0/mojibake-rescue-0.1.0.tgz

# 方式二：npm —— **尚未发布**，现在执行会 404，请先用方式一
npm install -g mojibake-rescue

mojibake detect 销售数据.csv
mojibake fix 销售数据.csv --bom          # 生成 销售数据.utf8.csv，Excel 直接打开不乱码
mojibake repair 乱码报告.txt             # 只修复，输出到标准输出
```

网页版（拖拽即用）：

```bash
mojibake serve --port 18080
# 浏览器打开 http://127.0.0.1:18080
```

### VS Code 插件

编辑器里直接看到真实编码、一键修乱码：

```bash
# 下载 .vsix 后安装（code 命令不认 http 地址，必须先落盘）
curl -L -o mojibake.vsix https://github.com/grazianoduskeysb763-ai/mojibake-rescue/releases/download/v0.1.0/mojibake-rescue-vscode-0.1.0.vsix
code --install-extension mojibake.vsix
```

装好后：右下角状态栏显示当前文件编码（带 `BOM` / `可修复` 标记），`Ctrl+Shift+P` 输入「乱码」即可使用三个命令：检测编码、修复乱码、转 UTF-8（带 BOM）。修复通过编辑器编辑应用，**保存前可用 Ctrl+Z 撤销**。

## 实际效果

```
$ mojibake detect demo/销售数据_gbk.csv

销售数据_gbk.csv  (198 B)
  编码: gb18030  置信度 1
  预览: 订单号,客户,城市,金额,状态 A1001,张伟,北京,3280.00,已发货 …

$ mojibake fix demo/销售数据_gbk.csv --bom
销售数据_gbk.csv: gb18030 -> utf-8  =>  demo/销售数据_gbk.utf8.csv
```

修复乱码（UTF-8 被当成 GB18030 读过一次）：

```
$ mojibake repair demo/乱码报告.txt
季度总结
本季度整体表现良好，华东区域增长最快�
下一步计划：扩充电商渠道，优化物流成本�
```

> 末尾的 `�` 是**诚实**的标记：那一个字节在当初的错误解码里就已经丢了，谁也变不回来。工具会保留它并报告丢失的字节数，而不是悄悄删掉假装成功。

## 支持范围

| 能力 | 说明 |
|---|---|
| 编码检测 | UTF-8 / UTF-8 BOM / UTF-16LE / GB18030(GBK) / Big5 / Shift-JIS / EUC-KR / Windows-1252 |
| 乱码修复 | UTF-8 被当 GBK / Latin-1 读；GBK 被当 Latin-1 读；中间编码可无损还原的叠加（如 latin1 系）。UTF-8 被当 Big5 读只能部分修复——解码时字节已被替换，丢了就补不回 |
| 文件转换 | 目标编码 `utf-8` / `gb18030` / `big5` / `utf-16le`，可选 BOM |
| 批量处理 | 目录递归、输出目录、原地覆盖（自动 `.bak`）、`--dry-run` |
| 脚本集成 | `--json` 输出，退出码语义化 |

### CLI 选项

```
mojibake detect <文件...> [--json]
mojibake fix <文件...> [--to <编码>] [--bom] [--no-repair]
                        [--out <目录>] [--in-place] [--dry-run] [-r]
mojibake repair <文件> [--json]
mojibake serve [--port 18080] [--host 127.0.0.1]
```

## 准确率（可复现，不靠感觉）

16 个真实场景的语料库：银行对账单、ERP 日志、记事本 Unicode、Big5、Shift-JIS、被二次解码的文本、截断的 UTF-8……

```bash
npm run bench     # 一条命令跑出准确率
```

| 指标 | 结果 |
|---|---|
| 检测准确率 | **15/15（100%）** |
| 修复准确率 | **4/4（100%）** |
| 误伤（把干净文件改坏） | **0** |

「误伤」是最关键的指标：编码工具最坏的行为不是修不好，而是把好文件改烂。所以每个干净案例都单独断言「未改动」，这条一旦破防 CI 立刻变红。

建库当天就抓到两个真问题（截断的 UTF-8 被误判成 CP1252 并"修"成乱码、干净文件多跑 5.6 倍无用功），详见 [docs/ACCURACY.md](docs/ACCURACY.md) 与 [bench/table.md](bench/table.md)。

## 工作原理（简短版）

1. **BOM 优先**：有 BOM 就是权威答案。
2. **严格 UTF-8 校验**：不合法的字节序列直接排除 UTF-8，不用猜。
3. **候选打分**：剩下的候选编码各自严格解码，用「常用字命中率」打分。真实中文里「的一是了」这类高频字占比很高，而错误解码产生的 `鏂囦欢` 全是罕见字——这比字节熵好判断得多。
4. **修复 = 无损往返**：把看到的字符按错误编码重新编码，再按正确编码解码；只有在文本质量确实提升时才接受，所以正常文本绝不会被改坏。
5. **CJK 编码表自建**：iconv 和 ICU 对个别码位映射不一致，编码表直接从同一个解码器生成，保证往返一致。

## 已知限制

- **已经丢失的字节救不回来**：出现 `�`（U+FFFD）说明当时就有字节被丢弃，工具会保留标记并提示数量，不会假装成功。
- **自动检测不是 100%**：GB 系和 Big5 的字节空间有重叠，短文本可能猜错，`--json` 会给出置信度和备选编码。拿不准时用 `--to` 显式指定。
- **不做格式转换**：只处理文本编码，不负责 CSV 分隔符、Excel 单元格类型等语义问题。

## 开发

```bash
npm test              # 70 个测试（69 通过 + 1 个歧义案例按设计跳过）
npm run bench         # 语料库跑分：检测准确率 / 修复准确率 / 误伤
npm run demo          # 生成示例文件到 demo/（第一次跑示例前需要）
npm start             # 启动网页版
```

零构建、零框架，只在运行时依赖 `iconv-lite` 做非 UTF-8 输出。Node.js >= 20（依赖完整 ICU 的 `TextDecoder`）。

## 许可

MIT
