/**
 * VS Code glue: three commands plus a status bar item that shows the real
 * encoding of the file you are looking at.
 */

import * as vscode from 'vscode';
import { analyze, repair, toUtf8Bom } from './core.js';

const LABELS = {
  'utf-8': 'UTF-8',
  gb18030: 'GB18030',
  big5: 'Big5',
  'shift_jis': 'Shift-JIS',
  'euc-kr': 'EUC-KR',
  'utf-16le': 'UTF-16 LE',
  'utf-16be': 'UTF-16 BE',
  'windows-1252': 'Windows-1252',
};

/** @type {vscode.StatusBarItem} */
let statusBar;
/** @type {Map<string, object>} */
const cache = new Map();

async function readBytes(uri) {
  const data = await vscode.workspace.fs.readFile(uri);
  return Buffer.from(data);
}

function activeUri() {
  const editor = vscode.window.activeTextEditor;
  if (editor && editor.document.uri.scheme === 'file') return editor.document.uri;
  return undefined;
}

async function analyzeUri(uri) {
  const key = uri.toString();
  const cached = cache.get(key);
  if (cached) return cached;
  const result = analyze(await readBytes(uri));
  cache.set(key, result);
  return result;
}

function updateStatusBar(uri) {
  if (!statusBar) return;
  if (!uri) {
    statusBar.hide();
    return;
  }
  analyzeUri(uri)
    .then((info) => {
      const encoding = LABELS[info.encoding] ?? info.encoding;
      const flags = [];
      if (info.bom !== 'none') flags.push('BOM');
      if (info.repairable) flags.push('可修复');
      statusBar.text = `$(file-binary) ${encoding}${flags.length ? ` · ${flags.join(' · ')}` : ''}`;
      statusBar.tooltip = [
        `检测到的编码: ${info.encoding}（置信度 ${info.confidence}）`,
        `大小: ${info.size} 字节`,
        info.repairable ? '这个文件含乱码，可执行「修复当前文件乱码」' : '未发现乱码',
      ].join('\n');
      statusBar.command = 'mojibake.detect';
      statusBar.show();
    })
    .catch(() => statusBar.hide());
}

/** 检测当前文件编码 */
async function detectCommand() {
  const uri = activeUri();
  if (!uri) {
    vscode.window.showInformationMessage('乱码急救箱：请先打开一个磁盘上的文本文件。');
    return;
  }
  const info = await analyzeUri(uri);
  const lines = [
    `编码: ${info.encoding}（置信度 ${info.confidence}）`,
    `BOM: ${info.bom}`,
    `大小: ${info.size} 字节`,
    `预览: ${info.preview}`,
  ];
  if (info.repairable) {
    lines.push(`可修复为: ${info.repairedPreview}`);
    if (info.lostBytes > 0) lines.push(`注意: ${info.lostBytes} 个字节已丢失，位置会保留为 \uFFFD`);
  }
  const message = lines.join('\n');
  if (info.repairable) {
    const pick = await vscode.window.showInformationMessage(message, { modal: false }, '立即修复');
    if (pick === '立即修复') await vscode.commands.executeCommand('mojibake.fix');
  } else {
    vscode.window.showInformationMessage(message);
  }
}

/** 修复当前文件乱码 */
async function fixCommand() {
  const editor = vscode.window.activeTextEditor;
  const uri = activeUri();
  if (!editor || !uri) {
    vscode.window.showInformationMessage('乱码急救箱：请先打开一个磁盘上的文本文件。');
    return;
  }
  const bytes = await readBytes(uri);
  const result = repair(bytes);
  if (!result.changed) {
    vscode.window.showInformationMessage('乱码急救箱：未发现可修复的乱码。');
    return;
  }
  const fullRange = new vscode.Range(
    editor.document.positionAt(0),
    editor.document.positionAt(editor.document.getText().length),
  );
  const edit = new vscode.WorkspaceEdit();
  edit.replace(uri, fullRange, result.text);
  const applied = await vscode.workspace.applyEdit(edit);
  if (!applied) {
    vscode.window.showErrorMessage('乱码急救箱：写入编辑器失败。');
    return;
  }
  cache.delete(uri.toString());
  const steps = result.steps.map((s) => `${s.from}→${s.to}`).join('、');
  const extra = result.lostBytes > 0 ? `（有 ${result.lostBytes} 个字节已丢失，显示为 \uFFFD）` : '';
  vscode.window.showInformationMessage(`乱码急救箱：已修复${steps ? `（${steps}）` : ''}${extra}。记得保存。`);
}

/** 转换为 UTF-8（带 BOM） */
async function convertCommand() {
  const editor = vscode.window.activeTextEditor;
  const uri = activeUri();
  if (!uri) {
    vscode.window.showInformationMessage('乱码急救箱：请先打开一个磁盘上的文本文件。');
    return;
  }
  if (editor && editor.document.isDirty) {
    vscode.window.showWarningMessage('乱码急救箱：请先保存文件再转换编码。');
    return;
  }
  const bytes = await readBytes(uri);
  const { output, from } = toUtf8Bom(bytes);
  await vscode.workspace.fs.writeFile(uri, output);
  cache.delete(uri.toString());
  if (editor) await vscode.commands.executeCommand('workbench.action.files.revert');
  vscode.window.showInformationMessage(
    `乱码急救箱：${from} → UTF-8（带 BOM）已写入，Excel 可直接打开。`,
  );
}

/**
 * Activate the extension.
 * @param {vscode.ExtensionContext} context - Extension context.
 */
export function activate(context) {
  statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  context.subscriptions.push(statusBar);

  context.subscriptions.push(
    vscode.commands.registerCommand('mojibake.detect', detectCommand),
    vscode.commands.registerCommand('mojibake.fix', fixCommand),
    vscode.commands.registerCommand('mojibake.convertToUtf8', convertCommand),
  );

  context.subscriptions.push(
    vscode.window.onDidChangeActiveTextEditor((editor) => {
      updateStatusBar(editor?.document.uri.scheme === 'file' ? editor.document.uri : undefined);
    }),
    vscode.workspace.onDidSaveTextDocument((doc) => {
      cache.delete(doc.uri.toString());
      updateStatusBar(doc.uri);
    }),
  );

  const editor = vscode.window.activeTextEditor;
  updateStatusBar(editor?.document.uri.scheme === 'file' ? editor.document.uri : undefined);
}

/** Deactivate the extension. */
export function deactivate() {
  cache.clear();
}
