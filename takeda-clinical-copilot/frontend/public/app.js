// ── Company (multi-hospital) ────────────────────────────────
function getCompanyId() {
  return localStorage.getItem('companyId') || '1';
}
function setCompanyId(id) {
  localStorage.setItem('companyId', String(id));
}

/** Drop-in replacement for fetch() that always sends X-Company-Id */
function apiFetch(url, options = {}) {
  const headers = { 'X-Company-Id': getCompanyId(), ...(options.headers || {}) };
  return fetch(url, { ...options, headers });
}

function updateCompanyLabel() {
  const el = document.getElementById('company-label');
  if (el) el.textContent = `Bệnh viện #${getCompanyId()}`;
}

function promptCompanyId() {
  const cur = getCompanyId();
  const val = window.prompt('Nhập mã bệnh viện (số):', cur);
  if (val && /^\d+$/.test(val.trim())) {
    setCompanyId(val.trim());
    updateCompanyLabel();
  }
}

// ── State ──────────────────────────────────────────────────
const MAX_HISTORY_TURNS = 6; // keep last 6 exchanges (12 messages)

const state = {
  documents: [],
  selectedDocId: null,
  selectedDocName: 'Tất cả tài liệu',
  isLoading: false,
  activeStream: null,   // track active SSE, max 1 at a time
  pendingImage: null,   // { base64, mediaType, previewUrl, name }
  history: [],          // [{role, content}] sent to backend each turn
};

// ── DOM refs ───────────────────────────────────────────────
const messagesEl        = document.getElementById('messages');
const inputEl           = document.getElementById('question-input');
const sendBtn           = document.getElementById('send-btn');
const fileInput         = document.getElementById('file-input');
const docListEl         = document.getElementById('doc-list');
const allDocsBtn        = document.getElementById('all-docs-btn');
const chatContextEl     = document.getElementById('chat-context');
const toastEl           = document.getElementById('toast-container');
const urlToggleBtn      = document.getElementById('url-toggle-btn');
const urlRow            = document.getElementById('url-row');
const urlInput          = document.getElementById('url-input');
const urlGoBtn          = document.getElementById('url-go-btn');
const imageBtn          = document.getElementById('image-btn');
const imageInput        = document.getElementById('image-input');
const imagePreviewBar   = document.getElementById('image-preview-bar');
const imagePreviewThumb = document.getElementById('image-preview-thumb');
const imagePreviewName  = document.getElementById('image-preview-name');
const imageClearBtn     = document.getElementById('image-clear-btn');

// ── Init ───────────────────────────────────────────────────
async function init() {
  updateCompanyLabel();
  bindEvents();
  await loadDocuments();
}

function bindEvents() {
  sendBtn.addEventListener('click', sendMessage);

  inputEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  });

  inputEl.addEventListener('input', () => {
    sendBtn.disabled = !(inputEl.value.trim() || state.pendingImage) || state.isLoading;
    inputEl.style.height = 'auto';
    inputEl.style.height = Math.min(inputEl.scrollHeight, 200) + 'px';
  });

  fileInput.addEventListener('change', (e) => {
    if (e.target.files[0]) uploadFile(e.target.files[0]);
    fileInput.value = '';
  });

  imageBtn.addEventListener('click', () => imageInput.click());

  imageInput.addEventListener('change', (e) => {
    if (e.target.files[0]) attachImage(e.target.files[0]);
    imageInput.value = '';
  });

  imageClearBtn.addEventListener('click', clearImage);

  allDocsBtn.addEventListener('click', () => selectDocument(null, 'Tất cả tài liệu'));

  document.getElementById('new-chat-btn').addEventListener('click', clearChat);

  // URL import toggle
  urlToggleBtn.addEventListener('click', () => {
    const open = urlRow.classList.toggle('visible');
    urlToggleBtn.classList.toggle('active', open);
    if (open) { urlInput.focus(); }
  });

  const triggerUrlImport = () => {
    const url = urlInput.value.trim();
    if (url) { importFromUrl(url); urlInput.value = ''; urlRow.classList.remove('visible'); urlToggleBtn.classList.remove('active'); }
  };

  urlGoBtn.addEventListener('click', triggerUrlImport);
  urlInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') triggerUrlImport(); });

  // Event delegation: doc list clicks
  docListEl.addEventListener('click', (e) => {
    const del = e.target.closest('.doc-delete');
    if (del) { e.stopPropagation(); deleteDocument(del.dataset.id); return; }
    const item = e.target.closest('.doc-item[data-id]');
    if (item) selectDocument(item.dataset.id, item.dataset.name);
  });

  // Event delegation: citations toggle
  messagesEl.addEventListener('click', (e) => {
    const toggle = e.target.closest('.citations-toggle');
    if (toggle) {
      toggle.classList.toggle('open');
      toggle.nextElementSibling.classList.toggle('visible');
    }
    const btn = e.target.closest('.example-btn');
    if (btn) { inputEl.value = btn.textContent; inputEl.dispatchEvent(new Event('input')); sendMessage(); }
  });
}

// ── Documents ──────────────────────────────────────────────
async function loadDocuments() {
  try {
    const res = await apiFetch('/api/v1/documents/status');
    if (!res.ok) throw new Error();
    state.documents = await res.json();
    renderDocList();
  } catch {
    setTimeout(loadDocuments, 4000);
  }
}

function renderDocList() {
  if (!state.documents.length) {
    docListEl.innerHTML = '<div class="no-docs">Chưa có tài liệu nào.<br>Upload PDF hoặc DOCX để bắt đầu.</div>';
    return;
  }

  docListEl.innerHTML = state.documents.map(doc => {
    const st    = (doc.status || 'UPLOADED').toLowerCase();
    const label = { processed: 'Xong', processing: 'Xử lý...', failed: 'Lỗi', uploaded: 'Chờ...' }[st] || doc.status;
    const isActive = state.selectedDocId === doc.documentId;
    return `
      <div class="doc-item${isActive ? ' active' : ''}" data-id="${doc.documentId}" data-name="${escHtml(doc.originalName)}">
        <span class="doc-icon">📄</span>
        <div class="doc-info">
          <div class="doc-name" title="${escHtml(doc.originalName)}">${escHtml(doc.originalName)}</div>
          <div class="doc-meta">${doc.pageCount || 0} trang · ${doc.chunkCount || 0} chunks</div>
        </div>
        <span class="doc-status ${st}">${label}</span>
        <button class="doc-delete" data-id="${doc.documentId}" title="Xóa tài liệu">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
            <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
          </svg>
        </button>
      </div>`;
  }).join('');
}

function selectDocument(id, name) {
  state.selectedDocId   = id;
  state.selectedDocName = name;
  state.history = [];   // reset context when switching document scope
  allDocsBtn.classList.toggle('active', id === null);
  chatContextEl.textContent = name;
  renderDocList();
}

// ── Upload ─────────────────────────────────────────────────
async function uploadFile(file) {
  const allowed = ['application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/msword'];
  if (!allowed.includes(file.type) && !file.name.match(/\.(pdf|docx)$/i)) {
    showToast('Chỉ hỗ trợ PDF và DOCX', 'error'); return;
  }

  const uploadingToast = showToast(`Đang upload: ${file.name}`, 'info', true);

  const fd = new FormData();
  fd.append('file', file);

  try {
    const res = await apiFetch('/api/v1/documents/upload', { method: 'POST', body: fd });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).message || res.statusText);
    const data = await res.json();
    uploadingToast.remove();
    showToast('Upload thành công! Đang xử lý...', 'success');

    // Optimistically add to list
    state.documents.unshift({ ...data, status: 'PROCESSING', pageCount: 0, chunkCount: 0 });
    renderDocList();
    pollStatus(data.documentId);
  } catch (e) {
    uploadingToast.remove();
    showToast('Upload thất bại: ' + e.message, 'error');
  }
}

async function pollStatus(docId) {
  const check = async () => {
    try {
      const res  = await apiFetch(`/api/v1/documents/${docId}/status`);
      if (!res.ok) return;
      const data = await res.json();

      const idx = state.documents.findIndex(d => d.documentId === docId);
      if (idx >= 0) { state.documents[idx] = { ...state.documents[idx], ...data }; renderDocList(); }

      if (data.status === 'PROCESSED') {
        showToast(`✅ "${data.originalName}" sẵn sàng (${data.chunkCount} chunks)`, 'success');
      } else if (data.status === 'FAILED') {
        showToast(`❌ Xử lý thất bại: ${data.originalName}`, 'error');
      } else {
        setTimeout(check, 3000);
      }
    } catch { setTimeout(check, 5000); }
  };
  setTimeout(check, 2500);
}

async function deleteDocument(docId) {
  if (!confirm('Xóa tài liệu này?')) return;
  try {
    const res = await apiFetch(`/api/v1/documents/${docId}`, { method: 'DELETE' });
    if (!res.ok) throw new Error();
    state.documents = state.documents.filter(d => d.documentId !== docId);
    if (state.selectedDocId === docId) selectDocument(null, 'Tất cả tài liệu');
    renderDocList();
    showToast('Đã xóa tài liệu', 'success');
  } catch { showToast('Xóa thất bại', 'error'); }
}

// ── Import from URL ────────────────────────────────────────
async function importFromUrl(url) {
  if (!url.startsWith('http')) { showToast('URL không hợp lệ', 'error'); return; }

  const loadingToast = showToast('Đang tải từ link...', 'info', true);

  try {
    const res = await apiFetch('/import-url', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ url }),
    });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).message || res.statusText);

    const data = await res.json();
    loadingToast.remove();
    showToast('Tải thành công! Đang xử lý...', 'success');

    state.documents.unshift({ ...data, status: 'PROCESSING', pageCount: 0, chunkCount: 0 });
    renderDocList();
    pollStatus(data.documentId);
  } catch (e) {
    loadingToast.remove();
    showToast('Tải thất bại: ' + e.message, 'error');
  }
}

// ── Image handling ─────────────────────────────────────────
function attachImage(file) {
  const reader = new FileReader();
  reader.onload = (e) => {
    const dataUrl = e.target.result;
    const base64  = dataUrl.split(',')[1];
    state.pendingImage = { base64, mediaType: file.type, previewUrl: dataUrl, name: file.name };

    imagePreviewThumb.src = dataUrl;
    imagePreviewName.textContent = file.name;
    imagePreviewBar.classList.add('visible');
    imageBtn.classList.add('has-image');
    sendBtn.disabled = state.isLoading;
  };
  reader.readAsDataURL(file);
}

function clearImage() {
  state.pendingImage = null;
  imagePreviewBar.classList.remove('visible');
  imagePreviewThumb.src = '';
  imagePreviewName.textContent = '';
  imageBtn.classList.remove('has-image');
  sendBtn.disabled = !(inputEl.value.trim()) || state.isLoading;
}

// ── Chat ───────────────────────────────────────────────────
async function sendMessage() {
  const question = inputEl.value.trim();
  const hasImage = !!state.pendingImage;
  if (!question && !hasImage || state.isLoading) return;

  // Remove welcome screen on first message
  document.getElementById('welcome')?.remove();

  const imageForBubble = hasImage ? state.pendingImage.previewUrl : null;
  appendMessage('user', question || '(ảnh)', [], null, imageForBubble);
  inputEl.value = '';
  inputEl.style.height = 'auto';
  sendBtn.disabled  = true;
  state.isLoading   = true;

  const capturedImage = state.pendingImage;
  clearImage();

  const thinking = appendThinking();

  try {
    let res;
    const sentQuestion = question || 'Phân tích hình ảnh này và cho tôi biết chẩn đoán lâm sàng.';
    if (capturedImage) {
      const body = {
        question:    sentQuestion,
        imageBase64: capturedImage.base64,
        mediaType:   capturedImage.mediaType,
        history:     state.history,
      };
      if (state.selectedDocId) body.documentId = state.selectedDocId;
      res = await apiFetch('/api/v1/chat/vision', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify(body),
      });
    } else {
      const body = { question, history: state.history };
      if (state.selectedDocId) body.documentId = state.selectedDocId;
      res = await apiFetch('/api/v1/chat', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify(body),
      });
    }

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.message || `HTTP ${res.status}`);
    }

    const data = await res.json();
    thinking._clearTimers?.();
    thinking.remove();
    appendMessage('assistant', data.answer, data.citations, {
      model:             data.model,
      chunksRetrieved:   data.chunksRetrieved,
      promptTokens:      data.promptTokens,
      completionTokens:  data.completionTokens,
    });

    // Save this exchange to history (trimmed to MAX_HISTORY_TURNS)
    state.history.push({ role: 'user',      content: sentQuestion });
    state.history.push({ role: 'assistant', content: data.answer });
    if (state.history.length > MAX_HISTORY_TURNS * 2) {
      state.history = state.history.slice(-MAX_HISTORY_TURNS * 2);
    }
  } catch (e) {
    thinking._clearTimers?.();
    thinking.remove();
    appendMessage('assistant', `❌ Lỗi: ${e.message}`);
  } finally {
    state.isLoading = false;
  }
}

function appendMessage(role, text, citations = [], meta = null, imageDataUrl = null) {
  const row = document.createElement('div');
  row.className = `message-row ${role}`;

  const avatar = role === 'user' ? '👤' : '⚕️';

  let citationsHtml = '';
  if (citations?.length) {
    const cards = citations.map(c => `
      <div class="citation-card">
        <div class="citation-header">
          <span class="citation-source">📄 ${escHtml(c.documentName)} — Trang ${c.pageNumber}</span>
          <span class="citation-score">${(c.similarityScore * 100).toFixed(0)}%</span>
        </div>
        <div class="citation-excerpt">${escHtml(c.excerpt)}</div>
      </div>`).join('');

    citationsHtml = `
      <div class="citations">
        <button class="citations-toggle">
          <i class="chevron">▶</i>
          ${citations.length} nguồn tham khảo
        </button>
        <div class="citations-list">${cards}</div>
      </div>`;
  }

  let metaHtml = '';
  if (meta) {
    metaHtml = `
      <div class="message-meta">
        <span>${meta.model}</span>
        <span>${meta.chunksRetrieved} chunks</span>
        <span>${meta.promptTokens ?? 0} + ${meta.completionTokens ?? 0} tokens</span>
      </div>`;
  }

  const imgHtml = imageDataUrl
    ? `<img class="chat-img" src="${imageDataUrl}" alt="ảnh đính kèm" onclick="window.open(this.src,'_blank')">`
    : '';

  const bubbleInner = role === 'user'
    ? `${imgHtml}<div class="message-text">${text ? formatText(text) : ''}</div>`
    : `<div class="message-text">${formatText(text)}</div>${citationsHtml}${metaHtml}`;

  row.innerHTML = `
    <div class="message-avatar">${avatar}</div>
    <div class="message-content">
      <div class="message-bubble">${bubbleInner}</div>
    </div>`;

  messagesEl.appendChild(row);
  scrollBottom();
  return row;
}

function appendThinking() {
  const row = document.createElement('div');
  row.className = 'thinking-row';
  row.innerHTML = `
    <div class="message-avatar">⚕️</div>
    <div class="thinking-body">
      <div class="thinking-status">
        <span class="thinking-icon">⏳</span>
        <span class="thinking-text">Đang xử lý...</span>
        <div class="dots"><div class="dot"></div><div class="dot"></div><div class="dot"></div></div>
      </div>
    </div>`;
  messagesEl.appendChild(row);
  scrollBottom();

  // Close any previous stream before opening a new one
  state.activeStream?.close();
  const es = new EventSource('/logs/stream');
  state.activeStream = es;
  const iconEl = row.querySelector('.thinking-icon');
  const textEl = row.querySelector('.thinking-text');

  es.onmessage = (e) => {
    const { icon, msg } = JSON.parse(e.data);
    iconEl.textContent = icon;
    textEl.textContent = msg;
  };

  row._clearTimers = () => {
    es.close();
    if (state.activeStream === es) state.activeStream = null;
  };
  return row;
}

function clearChat() {
  state.history = [];
  messagesEl.innerHTML = `
    <div class="welcome" id="welcome">
      <div class="welcome-icon">⚕️</div>
      <h1>Clinical Copilot</h1>
      <p>Hỏi đáp thông minh trên tài liệu lâm sàng</p>
      <div class="examples">
        <button class="example-btn">Sâu răng là gì và cách điều trị?</button>
        <button class="example-btn">Viêm nướu có những triệu chứng gì?</button>
        <button class="example-btn">Tóm tắt nội dung tài liệu này?</button>
        <button class="example-btn">Phác đồ điều trị viêm tủy răng?</button>
      </div>
    </div>`;
}

// ── Helpers ────────────────────────────────────────────────
function formatText(text) {
  const escaped = escHtml(text);
  const paras = escaped.split(/\n\n+/);
  if (paras.length > 1) {
    return paras.map(p => `<p>${p.replace(/\n/g, '<br>')}</p>`).join('');
  }
  return `<p>${escaped.replace(/\n/g, '<br>')}</p>`;
}

function escHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function scrollBottom() {
  messagesEl.scrollTop = messagesEl.scrollHeight;
}

function showToast(msg, type = 'info', persistent = false) {
  const t = document.createElement('div');
  t.className = `toast ${type}`;
  t.textContent = msg;
  toastEl.appendChild(t);
  if (!persistent) setTimeout(() => t.remove(), 4000);
  return t;
}

init();

// ══════════════════════════════════════════════════════════
// DB Management Modal
// ══════════════════════════════════════════════════════════
const dbModalOverlay = document.getElementById('db-modal-overlay');
const dbModalBody    = document.getElementById('db-modal-body');
const dbModalTitle   = document.getElementById('db-modal-title');
const dbConnectBtn   = document.getElementById('db-connect-btn');
const dbModalClose   = document.getElementById('db-modal-close');

dbConnectBtn.addEventListener('click', () => openDbModal());
dbModalClose.addEventListener('click', () => closeDbModal());
dbModalOverlay.addEventListener('click', (e) => { if (e.target === dbModalOverlay) closeDbModal(); });

function openDbModal() {
  dbModalOverlay.classList.add('visible');
  showDbList();
}
function closeDbModal() {
  dbModalOverlay.classList.remove('visible');
}

// ── List ────────────────────────────────────────────────────
async function showDbList() {
  dbModalTitle.textContent = 'Kết nối DB bệnh án';
  dbModalBody.innerHTML = '<div class="ai-reasoning">Đang tải...</div>';
  try {
    const res  = await apiFetch('/api/v1/databases');
    const dbs  = await res.json();
    renderDbList(dbs);
  } catch {
    dbModalBody.innerHTML = '<div class="empty-db">Không thể tải danh sách kết nối.</div>';
  }
}

function renderDbList(dbs) {
  let html = `<div class="db-list-header">
    <h3>${dbs.length} kết nối</h3>
    <button class="btn-primary" onclick="showAddDbForm()">+ Thêm kết nối</button>
  </div>`;

  if (!dbs.length) {
    html += '<div class="empty-db">Chưa có kết nối nào.<br>Thêm kết nối đến DB bệnh viện để bắt đầu.</div>';
  } else {
    dbs.forEach(db => {
      const syncedAt = db.lastSyncedAt ? new Date(db.lastSyncedAt).toLocaleString('vi') : 'Chưa đồng bộ';
      html += `
      <div class="db-card">
        <div class="db-card-top">
          <span class="db-card-name">${escHtml(db.name)}</span>
          <span class="db-badge ${db.status}">${db.status}</span>
        </div>
        <div class="db-card-meta">
          ${db.dbType} · ${escHtml(db.host)}:${db.port}/${escHtml(db.databaseName)}
          · ${db.caseCount} ca bệnh · Đồng bộ: ${syncedAt}
        </div>
        <div class="db-card-actions">
          <button class="btn-secondary" onclick="testDb(${db.id})">Test</button>
          <button class="btn-secondary" onclick="analyzeDb(${db.id}, '${escHtml(db.name)}')">Phân tích AI</button>
          ${db.hasMappingNow ? `<button class="btn-secondary" onclick="syncDb(${db.id})">Đồng bộ lại</button>` : ''}
          <button class="btn-danger" onclick="deleteDb(${db.id})">Xóa</button>
        </div>
      </div>`;
    });
  }
  dbModalBody.innerHTML = html;
}

// ── Add form ────────────────────────────────────────────────
function showAddDbForm() {
  dbModalTitle.textContent = 'Thêm kết nối mới';
  dbModalBody.innerHTML = `
  <form class="db-form" onsubmit="submitAddDb(event)">
    <div class="form-group">
      <label>Tên kết nối</label>
      <input name="name" placeholder="VD: BVRHM SQL Server" required>
    </div>
    <div class="form-row">
      <div class="form-group">
        <label>Loại database</label>
        <select name="dbType" required>
          <option value="SQLSERVER">SQL Server</option>
          <option value="MYSQL">MySQL</option>
          <option value="POSTGRESQL">PostgreSQL</option>
          <option value="ORACLE">Oracle</option>
        </select>
      </div>
      <div class="form-group">
        <label>Port</label>
        <input name="port" type="number" placeholder="1433" required>
      </div>
    </div>
    <div class="form-row">
      <div class="form-group">
        <label>Host</label>
        <input name="host" placeholder="192.168.1.100" required>
      </div>
      <div class="form-group">
        <label>Tên database</label>
        <input name="databaseName" placeholder="HIS_DB" required>
      </div>
    </div>
    <div class="form-row">
      <div class="form-group">
        <label>Username</label>
        <input name="username" placeholder="sa" required>
      </div>
      <div class="form-group">
        <label>Password</label>
        <input name="password" type="password" required>
      </div>
    </div>
    <div class="form-actions">
      <button type="button" class="btn-secondary" onclick="showDbList()">Hủy</button>
      <button type="submit" class="btn-primary">Lưu & Test kết nối</button>
    </div>
  </form>`;
}

async function submitAddDb(e) {
  e.preventDefault();
  const fd   = new FormData(e.target);
  const body = Object.fromEntries(fd.entries());
  body.port  = parseInt(body.port);

  const t = showToast('Đang lưu kết nối...', 'info', true);
  try {
    const res = await apiFetch('/api/v1/databases', {
      method: 'POST', headers: {'Content-Type':'application/json'},
      body: JSON.stringify(body)
    });
    if (!res.ok) throw new Error((await res.json()).message || 'Lỗi');
    const db = await res.json();
    t.remove();
    showToast('Đã thêm kết nối!', 'success');
    // auto test
    await testDb(db.id, true);
    showDbList();
  } catch (err) {
    t.remove();
    showToast('Lỗi: ' + err.message, 'error');
  }
}

// ── Test ────────────────────────────────────────────────────
async function testDb(id, silent = false) {
  const t = showToast('Đang test kết nối...', 'info', true);
  try {
    const res  = await apiFetch(`/api/v1/databases/${id}/test`, { method: 'POST' });
    const data = await res.json();
    t.remove();
    if (data.success) {
      showToast('Kết nối thành công!', 'success');
    } else {
      showToast('Kết nối thất bại: ' + data.message, 'error');
    }
    if (!silent) showDbList();
  } catch {
    t.remove();
    showToast('Không thể test kết nối', 'error');
  }
}

// ── Analyze ─────────────────────────────────────────────────
async function analyzeDb(id, name) {
  dbModalTitle.textContent = `Phân tích AI: ${name}`;
  dbModalBody.innerHTML = `
    <div class="ai-suggestion-box">
      <h4>AI đang phân tích schema database...</h4>
      <div class="ai-reasoning">Đang kết nối và đọc cấu trúc bảng, vui lòng chờ...</div>
    </div>`;

  try {
    const res  = await apiFetch(`/api/v1/databases/${id}/analyze`, { method: 'POST' });
    const data = await res.json();
    showMappingForm(id, data);
  } catch {
    showToast('Lỗi phân tích schema', 'error');
    showDbList();
  }
}

// ── Mapping form ────────────────────────────────────────────
function showMappingForm(id, suggestion) {
  const tables = (suggestion.availableTables || []).map(t =>
    `<option value="${escHtml(t)}" ${t === suggestion.tableName ? 'selected' : ''}>${escHtml(t)}</option>`
  ).join('');

  dbModalBody.innerHTML = `
  ${suggestion.reasoning ? `
  <div class="ai-suggestion-box">
    <h4>AI gợi ý mapping</h4>
    <div class="ai-reasoning">${escHtml(suggestion.reasoning)}</div>
  </div>` : ''}

  <form class="db-form" onsubmit="submitMapping(event, ${id})">
    <div class="form-group">
      <label>Bảng chứa bệnh án</label>
      <select name="tableName" required>
        <option value="">-- Chọn bảng --</option>
        ${tables}
      </select>
    </div>
    <div class="form-row">
      <div class="form-group">
        <label>Cột mã bệnh nhân</label>
        <input name="patientIdCol" placeholder="ma_bn" value="${suggestion.patientIdCol || ''}">
      </div>
      <div class="form-group">
        <label>Cột triệu chứng</label>
        <input name="symptomsCol" placeholder="trieu_chung" value="${suggestion.symptomsCol || ''}">
      </div>
    </div>
    <div class="form-row">
      <div class="form-group">
        <label>Cột chẩn đoán</label>
        <input name="diagnosisCol" placeholder="chan_doan" value="${suggestion.diagnosisCol || ''}">
      </div>
      <div class="form-group">
        <label>Cột liệu trình</label>
        <input name="treatmentCol" placeholder="lieu_trinh" value="${suggestion.treatmentCol || ''}">
      </div>
    </div>
    <div class="form-group">
      <label>Cột kết quả điều trị (tuỳ chọn)</label>
      <input name="outcomeCol" placeholder="ket_qua" value="${suggestion.outcomeCol || ''}">
    </div>
    <div class="form-group">
      <label>SQL tùy chỉnh (tuỳ chọn — ghi đè mapping ở trên)</label>
      <textarea name="customQuery" placeholder="SELECT ma_bn, trieu_chung, chan_doan FROM BENHAN WHERE ...">${escHtml(suggestion.customQuery || '')}</textarea>
    </div>
    <div class="form-actions">
      <button type="button" class="btn-secondary" onclick="showDbList()">Hủy</button>
      <button type="submit" class="btn-primary">Xác nhận & Đồng bộ bệnh án</button>
    </div>
  </form>`;
}

async function submitMapping(e, id) {
  e.preventDefault();
  const fd   = new FormData(e.target);
  const body = Object.fromEntries(fd.entries());
  Object.keys(body).forEach(k => { if (!body[k]) body[k] = null; });
  body.maxRows = 0;

  const t = showToast('Đang lưu mapping và bắt đầu đồng bộ...', 'info', true);
  try {
    const res = await apiFetch(`/api/v1/databases/${id}/mapping`, {
      method: 'POST', headers: {'Content-Type':'application/json'},
      body: JSON.stringify(body)
    });
    if (!res.ok) throw new Error((await res.json()).message || 'Lỗi');
    t.remove();
    showToast('Đang đồng bộ bệnh án! Có thể mất vài phút.', 'success');
    showDbList();
  } catch (err) {
    t.remove();
    showToast('Lỗi: ' + err.message, 'error');
  }
}

// ── Sync ────────────────────────────────────────────────────
async function syncDb(id) {
  try {
    await apiFetch(`/api/v1/databases/${id}/sync`, { method: 'POST' });
    pollSyncProgress(id);
  } catch {
    showToast('Lỗi khi bắt đầu đồng bộ', 'error');
  }
}

function pollSyncProgress(id) {
  // Show progress inside the modal body
  dbModalBody.innerHTML = `
    <div class="sync-progress-box">
      <h4>Đang đồng bộ bệnh án...</h4>
      <div class="sync-phase" id="sync-phase-${id}">Đang kết nối và lấy dữ liệu...</div>
      <div class="progress-bar-wrap">
        <div class="progress-bar-fill" id="sync-bar-${id}" style="width:0%"></div>
      </div>
      <div class="sync-counter" id="sync-counter-${id}">0 / ?</div>
    </div>`;

  const interval = setInterval(async () => {
    try {
      const res  = await apiFetch(`/api/v1/databases/${id}/sync-progress`);
      const data = await res.json();

      const phaseEl   = document.getElementById(`sync-phase-${id}`);
      const barEl     = document.getElementById(`sync-bar-${id}`);
      const counterEl = document.getElementById(`sync-counter-${id}`);
      if (!phaseEl) { clearInterval(interval); return; }

      const { phase, current, total } = data;
      const unlimited = total < 0;
      const pct = (!unlimited && total > 0) ? Math.round(current / total * 100) : 0;

      if (phase === 'fetching') {
        phaseEl.textContent = 'Đang truy vấn dữ liệu từ DB bệnh án...';
      } else if (phase === 'embedding') {
        if (unlimited) {
          phaseEl.textContent   = 'Đang tạo embedding AI...';
          barEl.style.width     = '100%';
          barEl.style.opacity   = (0.4 + (current % 10) * 0.06).toFixed(2);
          counterEl.textContent = `${current.toLocaleString()} bệnh án đã sync`;
        } else {
          phaseEl.textContent   = `Đang tạo embedding AI (${pct}%)...`;
          barEl.style.width     = pct + '%';
          counterEl.textContent = `${current.toLocaleString()} / ${total.toLocaleString()} bệnh án`;
        }
      } else if (phase === 'done') {
        clearInterval(interval);
        barEl.style.opacity   = '1';
        barEl.style.width     = '100%';
        counterEl.textContent = `${current.toLocaleString()} bệnh án`;
        phaseEl.textContent   = '✓ Hoàn tất!';
        setTimeout(() => showDbList(), 1200);
      } else if (phase === 'failed') {
        clearInterval(interval);
        phaseEl.textContent = '✗ Lỗi: ' + (data.error || 'Không xác định');
        phaseEl.style.color = '#f87171';
        setTimeout(() => showDbList(), 2500);
      }
    } catch {
      clearInterval(interval);
    }
  }, 1500);
}

// ══════════════════════════════════════════════════════════
// Treatment Suggestion Modal
// ══════════════════════════════════════════════════════════
const clinicalModalOverlay = document.getElementById('clinical-modal-overlay');
const clinicalModalBody    = document.getElementById('clinical-modal-body');
const clinicalModalTitle   = document.getElementById('clinical-modal-title');
const clinicalSuggestBtn   = document.getElementById('clinical-suggest-btn');
const clinicalModalClose   = document.getElementById('clinical-modal-close');

clinicalSuggestBtn.addEventListener('click', () => openClinicalModal());
clinicalModalClose.addEventListener('click', () => closeClinicalModal());
clinicalModalOverlay.addEventListener('click', (e) => {
  if (e.target === clinicalModalOverlay) closeClinicalModal();
});

function openClinicalModal() {
  clinicalModalOverlay.classList.add('visible');
  showClinicalForm();
}
function closeClinicalModal() {
  clinicalModalOverlay.classList.remove('visible');
}

function showClinicalForm() {
  clinicalModalTitle.textContent = 'Tư vấn điều trị AI';
  clinicalModalBody.innerHTML = `
    <form class="db-form" onsubmit="submitClinicalSuggest(event)">
      <div class="clinical-form-intro">
        Nhập thông tin lâm sàng. AI sẽ truy vết bệnh án, tìm ca tương tự và đề xuất 3 phác đồ điều trị.
      </div>

      <div class="form-row">
        <div class="form-group">
          <label>Mã bệnh nhân <span class="optional">(tuỳ chọn)</span></label>
          <input name="patientRef" placeholder="VD: BN-001234" autocomplete="off">
        </div>
        <div class="form-group">
          <label>Chẩn đoán sơ bộ <span class="optional">(tuỳ chọn)</span></label>
          <input name="currentDiagnosis" placeholder="VD: Viêm tủy răng cấp">
        </div>
      </div>

      <div class="form-group">
        <label>Lý do đến khám <span class="optional">(tuỳ chọn)</span></label>
        <input name="chiefComplaint" placeholder="VD: Đau răng hàm trên bên phải 3 ngày">
      </div>

      <div class="form-group">
        <label>Triệu chứng lâm sàng <span class="required">*</span></label>
        <textarea name="symptoms" rows="3" required
          placeholder="VD: Đau nhói dữ dội, ê buốt khi uống lạnh, sưng nướu, không ngủ được..."></textarea>
      </div>

      <div class="form-actions">
        <button type="button" class="btn-secondary" onclick="closeClinicalModal()">Hủy</button>
        <button type="submit" class="btn-primary">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
            <path d="M9 12l2 2 4-4"/><circle cx="12" cy="12" r="9"/>
          </svg>
          Phân tích & Đề xuất điều trị
        </button>
      </div>
    </form>`;
}

async function submitClinicalSuggest(e) {
  e.preventDefault();
  const fd   = new FormData(e.target);
  const body = Object.fromEntries(fd.entries());
  Object.keys(body).forEach(k => { if (!body[k]) body[k] = null; });
  body.topK = 10;
  if (state.selectedDocId) body.documentId = state.selectedDocId;

  clinicalModalTitle.textContent = 'Đang phân tích bệnh án...';
  clinicalModalBody.innerHTML = `
    <div class="clinical-loading">
      <div class="clinical-loading-icon">🔬</div>
      <div class="clinical-loading-text">AI đang truy vết bệnh án và tìm ca tương tự...</div>
      <div class="dots"><div class="dot"></div><div class="dot"></div><div class="dot"></div></div>
    </div>`;

  try {
    const res = await apiFetch('/api/v1/clinical/suggest', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify(body),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.message || `HTTP ${res.status}`);
    }
    const data = await res.json();
    renderClinicalResult(data, body.symptoms);
  } catch (err) {
    clinicalModalTitle.textContent = 'Tư vấn điều trị AI';
    clinicalModalBody.innerHTML = `
      <div class="empty-db">Lỗi phân tích: ${escHtml(err.message)}</div>
      <div class="form-actions" style="margin-top:16px">
        <button class="btn-secondary" onclick="showClinicalForm()">Thử lại</button>
      </div>`;
  }
}

function renderClinicalResult(data, symptoms) {
  clinicalModalTitle.textContent = 'Kết quả tư vấn điều trị';

  let html = `
    <div class="clinical-result-header">
      <div class="clinical-stats">
        <span class="stat-chip">🔍 ${data.casesAnalyzed} ca phân tích</span>
        ${data.patientRef ? `<span class="stat-chip">👤 BN: ${escHtml(data.patientRef)}</span>` : ''}
        <span class="stat-chip">📋 ${data.suggestions?.length || 0} gợi ý</span>
      </div>
    </div>`;

  // Lịch sử bệnh nhân
  if (data.patientHistory?.length) {
    html += `
      <div class="clinical-section">
        <div class="clinical-section-title">
          <span>📂 Lịch sử bệnh án bệnh nhân này (${data.patientHistory.length} lần khám)</span>
          <button class="citations-toggle" onclick="this.classList.toggle('open');this.nextElementSibling.classList.toggle('visible')">
            <i class="chevron">▶</i> Xem
          </button>
        </div>
        <div class="citations-list">
          ${data.patientHistory.map((c, i) => `
            <div class="citation-card">
              <div class="citation-header"><span class="citation-source">Lần khám ${i + 1}</span></div>
              <div class="citation-excerpt">${escHtml(c.content?.substring(0, 250))}${c.content?.length > 250 ? '...' : ''}</div>
            </div>`).join('')}
        </div>
      </div>`;
  }

  // Ca tương tự
  if (data.similarCases?.length) {
    html += `
      <div class="clinical-section">
        <div class="clinical-section-title">
          <span>🔗 Ca bệnh tương tự (${data.similarCases.length} ca)</span>
          <button class="citations-toggle" onclick="this.classList.toggle('open');this.nextElementSibling.classList.toggle('visible')">
            <i class="chevron">▶</i> Xem
          </button>
        </div>
        <div class="citations-list">
          ${data.similarCases.map(c => `
            <div class="citation-card">
              <div class="citation-header">
                <span class="citation-source">${c.patientRef ? `BN: ${escHtml(c.patientRef)}` : 'Ca ẩn danh'}</span>
                <span class="citation-score">${(c.similarityScore * 100).toFixed(0)}% tương đồng</span>
              </div>
              <div class="citation-excerpt">${escHtml(c.content?.substring(0, 250))}${c.content?.length > 250 ? '...' : ''}</div>
            </div>`).join('')}
        </div>
      </div>`;
  }

  // 3 Gợi ý điều trị
  html += `<div class="clinical-section"><div class="clinical-section-title"><span>💊 3 Gợi ý điều trị được đề xuất</span></div>`;

  const confidenceColor = { 'cao': '#16a34a', 'trung bình': '#d97706', 'thấp': '#dc2626' };
  if (data.suggestions?.length) {
    data.suggestions.forEach(s => {
      const color = confidenceColor[s.confidence?.toLowerCase()] || '#6b7280';
      html += `
        <div class="suggestion-card">
          <div class="suggestion-rank">#${s.rank}</div>
          <div class="suggestion-body">
            <div class="suggestion-title">${escHtml(s.title)}</div>
            <div class="suggestion-description">${escHtml(s.description)}</div>
            <div class="suggestion-rationale">💡 ${escHtml(s.rationale)}</div>
            <div class="suggestion-footer">
              <span class="confidence-badge" style="background:${color}20;color:${color};border:1px solid ${color}40">
                Độ tin cậy: ${escHtml(s.confidence || 'N/A')}
              </span>
              ${s.supportingCaseRefs?.length ? `<span class="supporting-cases">Hỗ trợ bởi: ${s.supportingCaseRefs.map(r => escHtml(r)).join(', ')}</span>` : ''}
            </div>
          </div>
        </div>`;
    });
  } else {
    html += '<div class="empty-db">Không có gợi ý nào được tạo ra.</div>';
  }
  html += '</div>';

  // Tài liệu tham khảo
  if (data.documentCitations?.length) {
    html += `
      <div class="clinical-section">
        <div class="clinical-section-title">
          <span>📄 Tài liệu lâm sàng tham khảo (${data.documentCitations.length})</span>
          <button class="citations-toggle" onclick="this.classList.toggle('open');this.nextElementSibling.classList.toggle('visible')">
            <i class="chevron">▶</i> Xem
          </button>
        </div>
        <div class="citations-list">
          ${data.documentCitations.map(c => `
            <div class="citation-card">
              <div class="citation-header">
                <span class="citation-source">📄 ${escHtml(c.documentName)} — Trang ${c.pageNumber}</span>
                <span class="citation-score">${(c.similarityScore * 100).toFixed(0)}%</span>
              </div>
              <div class="citation-excerpt">${escHtml(c.excerpt)}</div>
            </div>`).join('')}
        </div>
      </div>`;
  }

  // Footer
  html += `
    <div class="clinical-footer">
      <span class="clinical-meta">${data.model} · ${data.promptTokens + data.completionTokens} tokens</span>
      <div class="form-actions" style="margin:0">
        <button class="btn-secondary" onclick="showClinicalForm()">Tư vấn mới</button>
      </div>
    </div>
    <div class="clinical-disclaimer">
      ⚠️ Đây là hỗ trợ tham khảo lâm sàng. Quyết định điều trị cuối cùng thuộc về bác sĩ.
    </div>`;

  clinicalModalBody.innerHTML = html;
}

// ── Delete ──────────────────────────────────────────────────
async function deleteDb(id) {
  if (!confirm('Xóa kết nối này sẽ xóa toàn bộ bệnh án đã đồng bộ. Tiếp tục?')) return;
  const t = showToast('Đang xóa...', 'info', true);
  try {
    const res = await apiFetch(`/api/v1/databases/${id}`, { method: 'DELETE' });
    t.remove();
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.message || `HTTP ${res.status}`);
    }
    showToast('Đã xóa kết nối', 'success');
    showDbList();
  } catch (err) {
    t.remove();
    showToast('Lỗi khi xóa: ' + err.message, 'error');
  }
}
