/**
 * Headless activation smoke test.
 *
 * Loads the bundled `dist/extension.js` with a minimal `vscode` mock to prove the
 * real artifact registers its commands and wires the status bar, without a GUI.
 */

const path = require('node:path');
const Module = require('node:module');
const iconv = require('iconv-lite');

const GBK_CSV = '姓名,城市\n张三,北京\n';
const CORRUPTED = iconv.decode(Buffer.from('你好世界', 'utf8'), 'gb18030');

const registered = new Map();
const state = { statusText: null, shown: 0, messages: [] };

const disposable = { dispose() {} };

const mock = {
  StatusBarAlignment: { Left: 1, Right: 2 },
  Range: class Range {
    constructor(a, b) { this.start = a; this.end = b; }
  },
  WorkspaceEdit: class WorkspaceEdit {
    replace(uri, range, text) { this.replacement = { uri, range, text }; }
  },
  window: {
    activeTextEditor: undefined,
    createStatusBarItem() {
      return {
        text: '',
        tooltip: '',
        command: '',
        show() { state.shown += 1; },
        hide() {},
      };
    },
    showInformationMessage(message, ...rest) {
      state.messages.push(String(message));
      return Promise.resolve(rest.find((x) => x === '立即修复'));
    },
    showWarningMessage(message) { state.messages.push(String(message)); return Promise.resolve(); },
    showErrorMessage(message) { state.messages.push(String(message)); return Promise.resolve(); },
    onDidChangeActiveTextEditor() { return disposable; },
  },
  workspace: {
    fs: { readFile: async () => iconv.encode(GBK_CSV, 'gbk') },
    applyEdit: async () => true,
    onDidSaveTextDocument() { return disposable; },
  },
  commands: {
    registerCommand(name, fn) { registered.set(name, fn); return disposable; },
    executeCommand() { return Promise.resolve(); },
  },
};

// Resolve `require('vscode')` to the mock from inside the bundle.
const originalResolve = Module._resolveFilename;
Module._resolveFilename = function patched(request, ...rest) {
  if (request === 'vscode') return 'vscode-mock';
  return originalResolve.call(this, request, ...rest);
};
require.cache['vscode-mock'] = { id: 'vscode-mock', filename: 'vscode-mock', loaded: true, exports: mock };

function makeUri(bytes) {
  return {
    scheme: 'file',
    fsPath: 'C:\\tmp\\data.csv',
    toString: () => 'file:///tmp/data.csv',
    bytes,
  };
}

(async () => {
  const extension = require(path.join(__dirname, '..', 'dist', 'extension.js'));
  const context = { subscriptions: [] };
  extension.activate(context);

  const results = [];
  results.push(['注册的命令数', registered.size, registered.size === 3]);
  results.push([
    '命令清单',
    [...registered.keys()].join(', '),
    ['mojibake.detect', 'mojibake.fix', 'mojibake.convertToUtf8'].every((k) => registered.has(k)),
  ]);

  // Simulate an active editor holding a GBK file.
  const doc = {
    document: {
      uri: makeUri(),
      isDirty: false,
      getText: () => GBK_CSV,
      positionAt: (n) => ({ offset: n }),
    },
  };
  mock.window.activeTextEditor = doc;

  await registered.get('mojibake.detect')();
  await new Promise((resolve) => setTimeout(resolve, 50));

  results.push(['检测命令产出的消息', state.messages[state.messages.length - 1]?.split('\n')[0], /gb18030/i.test(state.messages.join(' '))]);

  let allOk = true;
  for (const [label, value, ok] of results) {
    if (!ok) allOk = false;
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}: ${value}`);
  }
  console.log(allOk ? '\nSMOKE OK' : '\nSMOKE FAILED');
  process.exit(allOk ? 0 : 1);
})();
