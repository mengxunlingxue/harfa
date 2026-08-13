const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const state = { domains: [], toastTimer: null };

function escapeHtml(value) {
  return String(value).replace(/[&<>'"]/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'
  })[char]);
}

function uniqueLines(value) {
  return [...new Set(value.split(/\r?\n/).map((item) => item.trim()).filter(Boolean))];
}

function showToast(message, type = 'success') {
  const toast = $('#toast');
  toast.classList.toggle('error', type === 'error');
  $('use', toast).setAttribute('href', type === 'error' ? '#icon-close' : '#icon-check');
  $('span', toast).textContent = message;
  toast.classList.add('show');
  window.clearTimeout(state.toastTimer);
  state.toastTimer = window.setTimeout(() => toast.classList.remove('show'), 2600);
}

function switchTool(tool) {
  $$('.nav-item').forEach((item) => {
    const active = item.dataset.tool === tool;
    item.classList.toggle('active', active);
    active ? item.setAttribute('aria-current', 'page') : item.removeAttribute('aria-current');
  });
  $$('.workspace').forEach((workspace) => {
    const active = workspace.dataset.workspace === tool;
    workspace.hidden = !active;
    workspace.classList.toggle('active', active);
  });
  document.body.classList.remove('nav-open');
  $('#menu-button').setAttribute('aria-expanded', 'false');
  history.replaceState(null, '', `#${tool}`);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

$$('.nav-item').forEach((item) => item.addEventListener('click', () => switchTool(item.dataset.tool)));
$('#menu-button').addEventListener('click', () => {
  const open = document.body.classList.toggle('nav-open');
  $('#menu-button').setAttribute('aria-expanded', String(open));
});
$('#sidebar-backdrop').addEventListener('click', () => {
  document.body.classList.remove('nav-open');
  $('#menu-button').setAttribute('aria-expanded', 'false');
});

$('#har-guide-link').addEventListener('click', () => {
  const guide = $('#har-guide');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  guide.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' });
  guide.focus({ preventScroll: true });
  guide.classList.add('attention');
  window.setTimeout(() => guide.classList.remove('attention'), 1200);
});

function fileText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('文件读取失败'));
    reader.readAsText(file);
  });
}

async function parseHarFile(file) {
  if (!file) return;
  if (!file.name.toLowerCase().endsWith('.har')) {
    showToast('请选择 .har 文件', 'error');
    return;
  }
  try {
    const data = JSON.parse(await fileText(file));
    if (!Array.isArray(data?.log?.entries)) throw new Error('缺少 log.entries');
    const counts = new Map();
    let validRequests = 0;
    data.log.entries.forEach((entry) => {
      try {
        const hostname = new URL(entry?.request?.url).hostname.toLowerCase();
        if (!hostname) return;
        validRequests += 1;
        counts.set(hostname, (counts.get(hostname) || 0) + 1);
      } catch (_) { /* Ignore malformed request URLs. */ }
    });
    state.domains = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    renderHarResult(file.name, validRequests);
    showToast(`解析完成，共发现 ${state.domains.length} 个域名`);
  } catch (error) {
    showToast(`无法解析 HAR：${error.message}`, 'error');
  }
}

function renderHarResult(filename, requestCount) {
  const result = $('#har-result');
  const domainText = state.domains.map(([domain]) => domain).join('\n');
  $('#har-output').value = domainText;
  $('#har-meta').textContent = `${filename} · ${requestCount} 条有效请求`;
  $('#har-actions').hidden = state.domains.length === 0;
  if (!state.domains.length) {
    result.className = 'panel-body empty-state';
    result.innerHTML = '<div class="empty-icon"><svg><use href="#icon-globe"/></svg></div><strong>未发现有效域名</strong><p>请确认 HAR 文件中包含网络请求记录。</p>';
    return;
  }
  result.className = 'panel-body';
  result.innerHTML = `
    <div class="domain-summary">
      <div><span class="summary-number">${state.domains.length}</span><span class="summary-label">唯一域名</span></div>
      <div><span class="summary-number">${requestCount}</span><span class="summary-label">有效请求</span></div>
    </div>
    <div class="domain-list" aria-label="域名列表">
      ${state.domains.map(([domain, count]) => `<div class="domain-row"><span class="domain-name" title="${escapeHtml(domain)}">${escapeHtml(domain)}</span><span class="domain-count">${count} 次请求</span></div>`).join('')}
    </div>`;
}

const harInput = $('#har-file');
const harDropZone = $('#har-drop-zone');
harInput.addEventListener('change', () => parseHarFile(harInput.files[0]));
['dragenter', 'dragover'].forEach((type) => harDropZone.addEventListener(type, (event) => {
  event.preventDefault(); harDropZone.classList.add('dragging');
}));
['dragleave', 'drop'].forEach((type) => harDropZone.addEventListener(type, (event) => {
  event.preventDefault(); harDropZone.classList.remove('dragging');
}));
harDropZone.addEventListener('drop', (event) => parseHarFile(event.dataTransfer.files[0]));

function ipv4ToNumber(ip) {
  const parts = ip.split('.');
  if (parts.length !== 4 || parts.some((part) => !/^\d{1,3}$/.test(part) || Number(part) > 255)) return null;
  return parts.reduce((total, part) => total * 256 + Number(part), 0);
}

function parseNetwork(value) {
  const [ip, prefixText] = value.split('/');
  if (ipv4ToNumber(ip) === null) return null;
  const prefix = prefixText === undefined ? 32 : Number(prefixText);
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) return null;
  const maskNumber = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  const mask = [24, 16, 8, 0].map((shift) => (maskNumber >>> shift) & 255).join('.');
  return { ip, mask };
}

function validDomain(value) {
  const domain = value.startsWith('*.') ? value.slice(2) : value;
  return domain.length <= 253 && domain.includes('.') && domain.split('.').every((part) => /^(?!-)[a-zA-Z0-9-]{1,63}(?<!-)$/.test(part));
}

function quote(value) { return `"${value.replace(/["\\]/g, '')}"`; }
function objectName(group, value) {
  const resource = value.startsWith('*.') ? `wildcard_${value.slice(2)}` : value;
  return `${group}_${resource}`.replace(/[^a-zA-Z0-9_.-]/g, '_').slice(0, 79);
}

function setOutput(id, config, count) {
  const output = $(`#${id}-output`);
  output.textContent = config;
  $(`#${id}-meta`).textContent = `已生成 ${count} 条资源`;
  showToast(`已生成 ${count} 条资源配置`);
}

function markInvalid(element, invalid) {
  element.closest('.field')?.classList.toggle('invalid', invalid);
}

$('#ip-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const group = $('#ip-group').value.trim();
  const lines = uniqueLines($('#ip-list').value);
  const parsed = lines.map((line) => ({ value: line, network: parseNetwork(line) }));
  const invalid = parsed.filter((item) => !item.network).map((item) => item.value);
  markInvalid($('#ip-group'), !group); markInvalid($('#ip-list'), !lines.length || invalid.length > 0);
  if (!group || !lines.length) return showToast('请填写 IP 组名和 IP 地址', 'error');
  if (invalid.length) return showToast(`无效 IP：${invalid.slice(0, 2).join('、')}`, 'error');
  const names = parsed.map(({ value }) => objectName(group, value));
  const addressBlocks = parsed.map(({ value, network }) => `    edit ${quote(objectName(group, value))}\n        set subnet ${network.ip} ${network.mask}\n    next`).join('\n');
  const config = `config firewall address\n${addressBlocks}\nend\n\nconfig firewall addrgrp\n    edit ${quote(group)}\n        set member ${names.map(quote).join(' ')}\n    next\nend`;
  setOutput('ip', config, parsed.length);
});

$('#fqdn-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const group = $('#fqdn-group').value.trim();
  const lines = uniqueLines($('#fqdn-list').value).map((item) => item.toLowerCase());
  const invalid = lines.filter((item) => !validDomain(item));
  markInvalid($('#fqdn-group'), !group); markInvalid($('#fqdn-list'), !lines.length || invalid.length > 0);
  if (!group || !lines.length) return showToast('请填写 FQDN 组名和域名地址', 'error');
  if (invalid.length) return showToast(`无效域名：${invalid.slice(0, 2).join('、')}`, 'error');
  const names = lines.map((fqdn) => objectName(group, fqdn));
  const addressBlocks = lines.map((fqdn) => `    edit ${quote(objectName(group, fqdn))}\n        set type fqdn\n        set fqdn ${quote(fqdn)}\n    next`).join('\n');
  const config = `config firewall address\n${addressBlocks}\nend\n\nconfig firewall addrgrp\n    edit ${quote(group)}\n        set member ${names.map(quote).join(' ')}\n    next\nend`;
  setOutput('fqdn', config, lines.length);
});

$('#dns-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const primary = $('#dns-primary').value.trim();
  const secondary = $('#dns-secondary').value.trim();
  const lines = uniqueLines($('#dns-domains').value).map((item) => item.toLowerCase());
  const dnsInvalid = ipv4ToNumber(primary) === null || ipv4ToNumber(secondary) === null;
  const invalid = lines.filter((item) => !validDomain(item));
  markInvalid($('#dns-primary'), ipv4ToNumber(primary) === null); markInvalid($('#dns-secondary'), ipv4ToNumber(secondary) === null); markInvalid($('#dns-domains'), !lines.length || invalid.length > 0);
  if (dnsInvalid || !lines.length) return showToast('请填写有效的 DNS 服务器和域名', 'error');
  if (invalid.length) return showToast(`无效域名：${invalid.slice(0, 2).join('、')}`, 'error');
  const blocks = lines.map((domain) => `    edit ${quote(domain)}\n        set domain ${quote(domain)}\n        set authoritative disable\n        set forwarder ${quote(primary)} ${quote(secondary)}\n    next`).join('\n');
  setOutput('dns', `config system dns-database\n${blocks}\nend`, lines.length);
});

$$('[data-copy-target]').forEach((button) => button.addEventListener('click', async () => {
  const target = $(`#${button.dataset.copyTarget}`);
  const text = 'value' in target ? target.value : target.textContent;
  if (!text || text.startsWith('# 配置')) return showToast('请先生成内容', 'error');
  try { await navigator.clipboard.writeText(text); showToast('内容已复制到剪贴板'); }
  catch (_) { showToast('复制失败，请手动选择内容', 'error'); }
}));

function downloadText(text, filename) {
  if (!text || text.startsWith('# 配置')) return showToast('请先生成内容', 'error');
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url; link.download = filename; link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
  showToast('文件已导出');
}

$$('[data-download-target]').forEach((button) => button.addEventListener('click', () => {
  downloadText($(`#${button.dataset.downloadTarget}`).textContent, button.dataset.filename);
}));
$('#export-domains').addEventListener('click', () => downloadText($('#har-output').value, 'har-domains.txt'));

$$('[data-clear-form]').forEach((button) => button.addEventListener('click', () => {
  const id = button.dataset.clearForm;
  $(`#${id}-form`).reset();
  $$(`#${id}-form .field`).forEach((field) => field.classList.remove('invalid'));
  $(`#${id}-output`).textContent = '# 配置将在这里生成';
  $(`#${id}-meta`).textContent = '等待生成';
}));

$$('input, textarea').forEach((field) => field.addEventListener('input', () => field.closest('.field')?.classList.remove('invalid')));

const initialTool = ['har', 'ip', 'fqdn', 'dns'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'har';
switchTool(initialTool);
