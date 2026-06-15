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
    const res = await fetch('/api/v1/documents');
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
    const res = await fetch('/api/v1/documents/upload', { method: 'POST', body: fd });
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
      const res  = await fetch(`/api/v1/documents/${docId}/status`);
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
    const res = await fetch(`/api/v1/documents/${docId}`, { method: 'DELETE' });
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
    const res = await fetch('/import-url', {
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
      res = await fetch('/api/v1/chat/vision', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify(body),
      });
    } else {
      const body = { question, history: state.history };
      if (state.selectedDocId) body.documentId = state.selectedDocId;
      res = await fetch('/api/v1/chat', {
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
      <div class="log-lines" id="log-lines"></div>
    </div>`;
  messagesEl.appendChild(row);
  scrollBottom();

  // Close any previous stream before opening a new one
  state.activeStream?.close();
  const es = new EventSource('/logs/stream');
  state.activeStream = es;
  const logEl = row.querySelector('#log-lines');
  const iconEl = row.querySelector('.thinking-icon');
  const textEl = row.querySelector('.thinking-text');

  es.onmessage = (e) => {
    const { icon, label, msg } = JSON.parse(e.data);
    // Update main status
    iconEl.textContent = icon;
    textEl.textContent = label + '...';
    // Append log line
    const line = document.createElement('div');
    line.className = 'log-line';
    line.innerHTML = `<span class="log-icon">${icon}</span><span class="log-msg">${escHtml(msg)}</span>`;
    logEl.appendChild(line);
    // Keep last 5 lines
    while (logEl.children.length > 5) logEl.removeChild(logEl.firstChild);
    scrollBottom();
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
