/**
 * Browser UI: drop a file, see what encoding it really is, download it fixed.
 */

const dropzone = document.getElementById('dropzone');
const fileInput = document.getElementById('file-input');
const results = document.getElementById('results');
const targetSelect = document.getElementById('target');
const bomCheckbox = document.getElementById('bom');
const repairCheckbox = document.getElementById('repair');

const state = new Map();

function humanSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[ch]);
}

function confidenceLabel(value) {
  if (value >= 0.85) return '高';
  if (value >= 0.6) return '中';
  return '低';
}

function renderCard(file, analysis) {
  const card = document.createElement('article');
  card.className = 'card';
  const repairable = analysis.repairable;
  const lost = analysis.lostBytes > 0
    ? `<p class="warn">有 ${analysis.lostBytes} 个字节在乱码时已经丢失，修复后对应位置显示为 �</p>`
    : '';
  const repairBlock = repairable
    ? `<div class="row"><span class="label">修复后</span><code class="preview">${escapeHtml(analysis.repairedPreview ?? '')}</code></div>`
    : '';

  card.innerHTML = `
    <header class="card-head">
      <div>
        <h2>${escapeHtml(file.name)}</h2>
        <p class="meta">${humanSize(analysis.size)} · 原始字节 <code>${escapeHtml(analysis.hex)}…</code></p>
      </div>
      <div class="badges">
        <span class="badge enc">${escapeHtml(analysis.encoding)}</span>
        <span class="badge conf">置信度 ${confidenceLabel(analysis.confidence)} · ${analysis.confidence}</span>
        ${repairable ? '<span class="badge fix">可修复乱码</span>' : '<span class="badge ok">未发现乱码</span>'}
      </div>
    </header>
    <div class="row"><span class="label">当前</span><code class="preview">${escapeHtml(analysis.preview)}</code></div>
    ${repairBlock}
    ${lost}
    <footer class="card-foot">
      <button type="button" class="primary">转换并下载</button>
      <span class="status" role="status"></span>
    </footer>
  `;

  const button = card.querySelector('button');
  const status = card.querySelector('.status');
  button.addEventListener('click', async () => {
    button.disabled = true;
    status.textContent = '转换中…';
    try {
      const params = new URLSearchParams({
        to: targetSelect.value,
        bom: bomCheckbox.checked ? '1' : '0',
        repair: repairCheckbox.checked ? '1' : '0',
        name: file.name,
      });
      const response = await fetch(`/api/convert?${params}`, { method: 'POST', body: file });
      if (!response.ok) throw new Error((await response.json()).error ?? '转换失败');
      const blob = await response.blob();
      const disposition = response.headers.get('Content-Disposition') ?? '';
      const match = /filename\*=UTF-8''([^;]+)/.exec(disposition);
      const name = match ? decodeURIComponent(match[1]) : file.name;
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = name;
      anchor.click();
      URL.revokeObjectURL(url);
      status.textContent = `已保存 ${name}`;
    } catch (error) {
      status.textContent = `失败：${error.message}`;
    } finally {
      button.disabled = false;
    }
  });

  return card;
}

async function analyzeFile(file) {
  const card = document.createElement('article');
  card.className = 'card loading';
  card.innerHTML = `<header class="card-head"><h2>${escapeHtml(file.name)}</h2><span class="status">检测中…</span></header>`;
  results.prepend(card);

  try {
    const params = new URLSearchParams({ name: file.name });
    const response = await fetch(`/api/analyze?${params}`, { method: 'POST', body: file });
    const analysis = await response.json();
    if (analysis.error) throw new Error(analysis.error);
    card.replaceWith(renderCard(file, analysis));
  } catch (error) {
    card.innerHTML = `<header class="card-head"><h2>${escapeHtml(file.name)}</h2><span class="status error">${escapeHtml(error.message)}</span></header>`;
  }
}

function handleFiles(fileList) {
  for (const file of fileList) analyzeFile(file);
}

dropzone.addEventListener('click', () => fileInput.click());
dropzone.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' || event.key === ' ') fileInput.click();
});
fileInput.addEventListener('change', () => {
  handleFiles(fileInput.files);
  fileInput.value = '';
});
for (const type of ['dragenter', 'dragover']) {
  dropzone.addEventListener(type, (event) => {
    event.preventDefault();
    dropzone.classList.add('active');
  });
}
for (const type of ['dragleave', 'drop']) {
  dropzone.addEventListener(type, (event) => {
    event.preventDefault();
    dropzone.classList.remove('active');
  });
}
dropzone.addEventListener('drop', (event) => {
  if (event.dataTransfer?.files?.length) handleFiles(event.dataTransfer.files);
});

document.getElementById('sample').addEventListener('click', async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    const response = await fetch('/api/sample');
    if (!response.ok) throw new Error('示例文件加载失败');
    const blob = await response.blob();
    analyzeFile(new File([blob], '示例_销售数据_gbk.csv', { type: 'text/csv' }));
  } catch (error) {
    button.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

// `?sample=1` loads the built-in example immediately (handy for demos and screenshots).
if (new URLSearchParams(location.search).has('sample')) {
  document.getElementById('sample').click();
}
