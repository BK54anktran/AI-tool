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
const state = {
  documents: [],
  selectedDocId: null,
  selectedDocName: 'Tất cả tài liệu',
  isLoading: false,
  activeStream: null,   // track active SSE, max 1 at a time
  pendingImage: null,   // { base64, mediaType, previewUrl, name }
  sessionId: null,      // current chat session UUID (persisted in DB)
  sessions: [],         // list of past sessions for history panel
  thinking: false,      // per-message thinking toggle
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
  await Promise.all([loadDocuments(), loadSessions()]);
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

  // Event delegation: session history
  const sessionListEl = document.getElementById('session-list');
  if (sessionListEl) {
    sessionListEl.addEventListener('click', (e) => {
      const del = e.target.closest('.session-delete');
      if (del) { e.stopPropagation(); deleteSession(del.dataset.id); return; }
      const item = e.target.closest('.session-item[data-id]');
      if (item) loadSession(item.dataset.id);
    });
  }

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

  document.getElementById('welcome')?.remove();

  const imageForBubble = hasImage ? state.pendingImage.previewUrl : null;
  appendMessage('user', question || '(ảnh)', [], null, imageForBubble);
  inputEl.value = '';
  inputEl.style.height = 'auto';
  sendBtn.disabled = true;
  state.isLoading  = true;

  const capturedImage = state.pendingImage;
  clearImage();

  const sentQuestion = question || 'Phân tích hình ảnh này và cho tôi biết chẩn đoán lâm sàng.';

  if (capturedImage) {
    // Vision: keep non-stream path (binary payload)
    const thinking = appendThinking();
    const body = {
      question:    sentQuestion,
      imageBase64: capturedImage.base64,
      mediaType:   capturedImage.mediaType,
    };
    if (state.selectedDocId) body.documentId = state.selectedDocId;
    try {
      const res = await apiFetch('/api/v1/chat/vision', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify(body),
      });
      if (!res.ok) { const e = await res.json().catch(() => ({})); throw new Error(e.message || `HTTP ${res.status}`); }
      const data = await res.json();
      thinking._clearTimers?.();
      thinking.remove();
      appendMessage('assistant', data.answer, data.citations, {
        model: data.model, chunksRetrieved: data.chunksRetrieved,
        promptTokens: data.promptTokens, completionTokens: data.completionTokens,
      });
    } catch (e) {
      thinking._clearTimers?.();
      thinking.remove();
      appendMessage('assistant', `❌ Lỗi: ${e.message}`);
    } finally {
      state.isLoading = false;
    }
    return;
  }

  // Text chat: streaming SSE via fetch + ReadableStream
  // Each request has its own stream — no shared EventSource, no cross-request mixing
  const body = { question, thinking: state.thinking };
  if (state.selectedDocId) body.documentId = state.selectedDocId;
  if (state.sessionId)     body.sessionId  = state.sessionId;

  // Inline progress bubble (replaces appendThinking for text chat)
  const { row: streamRow, textEl, progressEl, updateThinking, finalize } = appendStreamBubble();

  try {
    const res = await apiFetch('/api/v1/chat/stream', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify(body),
    });
    if (!res.ok) { const e = await res.json().catch(() => ({})); throw new Error(e.message || `HTTP ${res.status}`); }

    const reader  = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer       = '';
    let rawText      = '';
    let thinkingText = '';
    let streaming    = false;   // true once first token arrives

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop();

      for (const line of lines) {
        if (!line.startsWith('data: ')) continue;
        let payload;
        try { payload = JSON.parse(line.slice(6)); } catch { continue; }

        if (payload.error) throw new Error(payload.error);

        if (payload.sessionId && !state.sessionId) {
          state.sessionId = payload.sessionId;
        }

        if (payload.progress) {
          progressEl.textContent = payload.progress;
          continue;
        }

        if (payload.thinking) {
          thinkingText += payload.thinking;
          updateThinking(thinkingText);
          continue;
        }

        if (payload.token) {
          if (!streaming) {
            // Hide progress/thinking progress, show text area
            streamRow.querySelector('.stream-progress').style.display = 'none';
            textEl.style.display = '';
            streaming = true;
          }
          rawText += payload.token;
          textEl.innerHTML = formatText(rawText || ' ');
          scrollBottom();
        }

        if (payload.done) {
          if (payload.sessionId) state.sessionId = payload.sessionId;
          // Use rawText (accumulated from token events) or fallback to payload.answer
          const source  = rawText || payload.answer || '';
          const display = source.replace(/<think>[\s\S]*?<\/think>\s*/g, '').trim();
          finalize(display, payload.citations, {
            model: payload.model, chunksRetrieved: payload.chunksRetrieved,
            promptTokens: payload.promptTokens, completionTokens: payload.completionTokens,
          });
          loadSessions();   // refresh history panel after each turn
        }
      }
    }
  } catch (e) {
    streamRow.remove();
    appendMessage('assistant', `❌ Lỗi: ${e.message}`);
  } finally {
    state.isLoading = false;
  }
}

function appendStreamBubble() {
  const row = document.createElement('div');
  row.className = 'message-row assistant';
  row.innerHTML = `
    <div class="message-avatar">⚕️</div>
    <div class="message-content">
      <div class="message-bubble">
        <div class="stream-progress">
          <div class="dots"><div class="dot"></div><div class="dot"></div><div class="dot"></div></div>
          <span class="stream-progress-text">Đang xử lý...</span>
        </div>
        <div class="thinking-panel" style="display:none">
          <button class="thinking-toggle">
            <span class="thinking-toggle-icon">▶</span>
            💭 <span class="thinking-toggle-label">Đang suy luận...</span>
          </button>
          <div class="thinking-content" style="display:none"></div>
        </div>
        <div class="message-text streaming-cursor" style="display:none"> </div>
      </div>
    </div>`;
  messagesEl.appendChild(row);
  scrollBottom();

  const textEl         = row.querySelector('.message-text');
  const progressEl     = row.querySelector('.stream-progress-text');
  const thinkingPanel  = row.querySelector('.thinking-panel');
  const thinkingToggle = row.querySelector('.thinking-toggle');
  const thinkingLabel  = row.querySelector('.thinking-toggle-label');
  const thinkingIcon   = row.querySelector('.thinking-toggle-icon');
  const thinkingContent= row.querySelector('.thinking-content');
  const bubbleEl       = row.querySelector('.message-bubble');

  // Wire up toggle
  thinkingToggle.addEventListener('click', () => {
    const open = thinkingContent.style.display === 'none';
    thinkingContent.style.display = open ? '' : 'none';
    thinkingIcon.textContent      = open ? '▼' : '▶';
  });

  function updateThinking(text) {
    // Show the thinking panel (replaces generic progress, content stays collapsed)
    row.querySelector('.stream-progress').style.display = 'none';
    thinkingPanel.style.display = '';
    thinkingContent.textContent = text;
    // Auto-scroll only if user has already opened the panel
    if (thinkingContent.style.display !== 'none') {
      thinkingContent.scrollTop = thinkingContent.scrollHeight;
    }
  }

  function finalize(text, citations = [], meta = null) {
    // Collapse thinking panel and show final token count
    if (thinkingPanel.style.display !== 'none') {
      const words = thinkingContent.textContent.split(/\s+/).filter(Boolean).length;
      thinkingLabel.textContent = `Đã suy luận (${words} từ) — click để xem`;
    }
    textEl.classList.remove('streaming-cursor');
    textEl.innerHTML = formatText(text);

    if (citations?.length) {
      const cards = citations.map(c => `
        <div class="citation-card">
          <div class="citation-header">
            <span class="citation-source">📄 ${escHtml(c.documentName)} — Trang ${c.pageNumber}</span>
            <span class="citation-score">${(c.similarityScore * 100).toFixed(0)}%</span>
          </div>
          <div class="citation-excerpt">${escHtml(c.excerpt)}</div>
        </div>`).join('');
      const citDiv = document.createElement('div');
      citDiv.className = 'citations';
      citDiv.innerHTML = `
        <button class="citations-toggle">
          <i class="chevron">▶</i>
          ${citations.length} nguồn tham khảo
        </button>
        <div class="citations-list">${cards}</div>`;
      bubbleEl.appendChild(citDiv);
    }

    if (meta) {
      const metaDiv = document.createElement('div');
      metaDiv.className = 'message-meta';
      metaDiv.innerHTML = `
        <span>${meta.model}</span>
        <span>${meta.chunksRetrieved} chunks</span>
        <span>${meta.promptTokens ?? 0} + ${meta.completionTokens ?? 0} tokens</span>`;
      bubbleEl.appendChild(metaDiv);
    }

    scrollBottom();
  }

  return { row, textEl, progressEl, updateThinking, finalize };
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
  state.sessionId = null;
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

// ── Conversation History ───────────────────────────────────
async function loadSessions() {
  try {
    const res = await apiFetch('/api/v1/chat/sessions');
    if (!res.ok) return;
    state.sessions = await res.json();
    renderSessions();
  } catch { /* silent */ }
}

function renderSessions() {
  const el = document.getElementById('session-list');
  if (!el) return;
  if (!state.sessions.length) {
    el.innerHTML = '<div class="no-sessions">Chưa có hội thoại nào</div>';
    return;
  }
  el.innerHTML = state.sessions.map(s => {
    const d = new Date(s.updatedAt).toLocaleDateString('vi', { day: '2-digit', month: '2-digit' });
    const isActive = s.id === state.sessionId;
    return `
      <div class="session-item${isActive ? ' active' : ''}" data-id="${s.id}">
        <div class="session-title" title="${escHtml(s.title)}">${escHtml(s.title)}</div>
        <div class="session-meta">${d}</div>
        <button class="session-delete" data-id="${s.id}" title="Xóa">×</button>
      </div>`;
  }).join('');
}

async function loadSession(sessionId) {
  try {
    const res = await apiFetch(`/api/v1/chat/sessions/${sessionId}`);
    if (!res.ok) return;
    const data = await res.json();

    state.sessionId = data.id;

    document.getElementById('welcome')?.remove();
    messagesEl.innerHTML = '';
    for (const m of data.messages) {
      appendMessage(m.role, m.content, m.citations || []);
    }
    renderSessions();
    scrollBottom();
  } catch (e) {
    showToast('Không thể tải hội thoại: ' + e.message, 'error');
  }
}

async function deleteSession(sessionId) {
  try {
    const res = await apiFetch(`/api/v1/chat/sessions/${sessionId}`, { method: 'DELETE' });
    if (!res.ok) return;
    if (state.sessionId === sessionId) clearChat();
    state.sessions = state.sessions.filter(s => s.id !== sessionId);
    renderSessions();
  } catch { showToast('Xóa thất bại', 'error'); }
}

// ── Helpers ────────────────────────────────────────────────
function formatText(text) {
  const escaped = escHtml(text);
  const paras = escaped.split(/\n\n+/);
  return paras.map(p => {
    const lines = p.split('\n');

    // Single-line heading
    if (lines.length === 1) {
      const h = lines[0].match(/^(#{1,3})\s+(.+)/);
      if (h) {
        const tag = `h${h[1].length + 2}`; // ### → h5, ## → h4, # → h3
        return `<${tag} class="msg-heading">${renderInline(h[2])}</${tag}>`;
      }
    }

    // Block with headings mixed in → process line by line
    const hasHeading = lines.some(l => /^#{1,3}\s/.test(l));
    if (hasHeading) {
      return lines.filter(l => l.trim()).map(l => {
        const h = l.match(/^(#{1,3})\s+(.+)/);
        if (h) {
          const tag = `h${h[1].length + 2}`;
          return `<${tag} class="msg-heading">${renderInline(h[2])}</${tag}>`;
        }
        return `<p>${renderInline(l)}</p>`;
      }).join('');
    }

    // Ordered or unordered list
    const isList = lines.every(l => /^\s*[\*\-\d]/.test(l.trim()) || l.trim() === '');
    if (isList && lines.some(l => /^\s*[\*\-\d]/.test(l.trim()))) {
      const isOrdered = lines.some(l => /^\s*\d+\./.test(l.trim()));
      const tag = isOrdered ? 'ol' : 'ul';
      const items = lines.filter(l => l.trim()).map(l => {
        const content = l.replace(/^\s*[\*\-]\s*/, '').replace(/^\s*\d+\.\s*/, '');
        return `<li>${renderInline(content)}</li>`;
      });
      return `<${tag}>${items.join('')}</${tag}>`;
    }

    return `<p>${lines.map(l => renderInline(l)).join('<br>')}</p>`;
  }).join('');
}

function renderInline(text) {
  return text
    .replace(/\*\*\*(.+?)\*\*\*/g, '<strong><em>$1</em></strong>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/`([^`]+)`/g, '<code>$1</code>');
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

// ══════════════════════════════════════════════════════════
// Settings Modal (Prompt Management)
// ══════════════════════════════════════════════════════════
const settingsOverlay = document.getElementById('settings-modal-overlay');
const settingsBody    = document.getElementById('settings-modal-body');
const settingsBtn     = document.getElementById('settings-btn');
const settingsClose   = document.getElementById('settings-modal-close');

settingsBtn.addEventListener('click', openSettingsModal);
document.getElementById('input-settings-btn').addEventListener('click', openSettingsModal);

// ── Thinking toggle ────────────────────────────────────────
const thinkingToggleBtn = document.getElementById('thinking-toggle-btn');
thinkingToggleBtn.addEventListener('click', () => {
  state.thinking = !state.thinking;
  thinkingToggleBtn.classList.toggle('active', state.thinking);
  thinkingToggleBtn.title = state.thinking ? 'Suy luận: BẬT — click để tắt' : 'Bật chế độ suy luận';
  showToast(state.thinking ? '🧠 Suy luận: BẬT' : '⚡ Suy luận: TẮT', 'info');
});

settingsClose.addEventListener('click', closeSettingsModal);
settingsOverlay.addEventListener('click', (e) => { if (e.target === settingsOverlay) closeSettingsModal(); });

function openSettingsModal() {
  settingsOverlay.classList.add('visible');
  loadPrompts();
}
function closeSettingsModal() {
  settingsOverlay.classList.remove('visible');
}

async function loadPrompts() {
  settingsBody.innerHTML = '<div style="text-align:center;padding:40px;color:var(--text-dim)">Đang tải...</div>';
  try {
    const res = await apiFetch('/api/v1/settings/prompts');
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const prompts = await res.json();
    renderPrompts(prompts);
  } catch (err) {
    settingsBody.innerHTML = `<div style="color:#fca5a5;padding:20px">Lỗi tải prompts: ${escHtml(err.message)}</div>`;
  }
}

function renderPrompts(prompts) {
  settingsBody.innerHTML = `
    <p style="font-size:12px;color:var(--text-muted);margin-bottom:16px">
      Tùy chỉnh system prompt cho từng chế độ AI. Thay đổi có hiệu lực ngay lập tức cho công ty hiện tại.
    </p>
    ${prompts.map(p => renderPromptCard(p)).join('')}`;

  prompts.forEach(p => {
    const saveBtn  = document.getElementById(`save-${p.key}`);
    const resetBtn = document.getElementById(`reset-${p.key}`);
    const ta       = document.getElementById(`ta-${p.key}`);

    ta.addEventListener('input', () => {
      saveBtn.disabled = ta.value.trim() === '';
    });

    saveBtn.addEventListener('click', () => savePrompt(p.key));
    if (resetBtn) resetBtn.addEventListener('click', () => resetPrompt(p.key));
  });
}

function renderPromptCard(p) {
  const badgeClass = p.is_customized ? 'custom' : 'default';
  const badgeText  = p.is_customized ? 'Đã tùy chỉnh' : 'Mặc định';
  const resetBtnHtml = p.is_customized
    ? `<button class="btn-reset" id="reset-${p.key}">↺ Reset mặc định</button>`
    : '';
  return `
    <div class="prompt-card${p.is_customized ? ' is-customized' : ''}" id="card-${p.key}">
      <div class="prompt-card-header">
        <span class="prompt-card-name">${escHtml(p.name)}</span>
        <span class="prompt-badge ${badgeClass}" id="badge-${p.key}">${badgeText}</span>
      </div>
      <div class="prompt-card-desc">${escHtml(p.description)}</div>
      <textarea id="ta-${p.key}" spellcheck="false">${escHtml(p.content)}</textarea>
      <div class="prompt-card-actions">
        ${resetBtnHtml}
        <button class="btn-primary" id="save-${p.key}">Lưu thay đổi</button>
      </div>
    </div>`;
}

async function savePrompt(key) {
  const ta      = document.getElementById(`ta-${key}`);
  const saveBtn = document.getElementById(`save-${key}`);
  const content = ta.value.trim();
  if (!content) return;

  const orig = saveBtn.textContent;
  saveBtn.textContent = 'Đang lưu...';
  saveBtn.disabled = true;

  try {
    const res = await apiFetch(`/api/v1/settings/prompts/${key}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content }),
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const updated = await res.json();

    const card  = document.getElementById(`card-${key}`);
    const badge = document.getElementById(`badge-${key}`);
    card.classList.add('is-customized');
    badge.className = 'prompt-badge custom';
    badge.textContent = 'Đã tùy chỉnh';

    if (!document.getElementById(`reset-${key}`)) {
      const actions = card.querySelector('.prompt-card-actions');
      const resetEl = document.createElement('button');
      resetEl.className = 'btn-reset';
      resetEl.id = `reset-${key}`;
      resetEl.textContent = '↺ Reset mặc định';
      resetEl.addEventListener('click', () => resetPrompt(key));
      actions.insertBefore(resetEl, actions.firstChild);
    }

    showToast('Đã lưu prompt thành công', 'success');
  } catch (err) {
    showToast('Lỗi khi lưu: ' + err.message, 'error');
  } finally {
    saveBtn.textContent = orig;
    saveBtn.disabled = false;
  }
}

async function resetPrompt(key) {
  if (!confirm('Reset về prompt mặc định?')) return;
  try {
    const res = await apiFetch(`/api/v1/settings/prompts/${key}`, { method: 'DELETE' });
    if (!res.ok) throw new Error('HTTP ' + res.status);

    const resGet = await apiFetch(`/api/v1/settings/prompts/${key}`);
    const p = await resGet.json();

    const card    = document.getElementById(`card-${key}`);
    const badge   = document.getElementById(`badge-${key}`);
    const ta      = document.getElementById(`ta-${key}`);
    const resetBtn = document.getElementById(`reset-${key}`);

    card.classList.remove('is-customized');
    badge.className = 'prompt-badge default';
    badge.textContent = 'Mặc định';
    ta.value = p.content;
    if (resetBtn) resetBtn.remove();

    showToast('Đã reset về mặc định', 'success');
  } catch (err) {
    showToast('Lỗi khi reset: ' + err.message, 'error');
  }
}
