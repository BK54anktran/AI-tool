const express  = require('express');
const { createProxyMiddleware } = require('http-proxy-middleware');
const path     = require('path');
const fetch    = require('node-fetch');
const FormData = require('form-data');
const { spawn } = require('child_process');

const app = express();
const PORT = process.env.PORT || 3000;
const BACKEND = process.env.BACKEND_URL || 'http://localhost:8080';

app.use(express.static(path.join(__dirname, 'public')));

// Download file from URL → forward to backend as multipart upload
app.post('/import-url', express.json(), async (req, res) => {
  const { url } = req.body || {};
  if (!url) return res.status(400).json({ message: 'Thiếu URL' });

  try {
    const fileRes = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    if (!fileRes.ok) throw new Error(`Không tải được file: HTTP ${fileRes.status}`);

    const buffer = await fileRes.buffer();
    const contentType = fileRes.headers.get('content-type') || 'application/octet-stream';

    let filename = url.split('/').pop().split('?')[0];
    try { filename = decodeURIComponent(filename); } catch {}
    if (!filename || !filename.includes('.')) filename = 'document.pdf';

    const fd = new FormData();
    fd.append('file', buffer, { filename, contentType });

    const backendRes = await fetch(`${BACKEND}/api/v1/documents/upload`, {
      method: 'POST',
      body: fd,
      headers: fd.getHeaders(),
    });

    if (!backendRes.ok) throw new Error(`Backend: ${await backendRes.text()}`);
    res.json(await backendRes.json());
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
});

// SSE — stream Docker logs from backend container to browser
const LOG_KEYWORDS = ['EmbeddingService', 'RetrievalService', 'AiChatService', 'DocumentService', 'ChatController'];
const LOG_LABELS = {
  'EmbeddingService':  { icon: '🔢', label: 'Embedding' },
  'RetrievalService':  { icon: '🔍', label: 'Tìm kiếm' },
  'AiChatService':     { icon: '🧠', label: 'LLM' },
  'DocumentService':   { icon: '📄', label: 'Document' },
  'ChatController':    { icon: '💬', label: 'Chat' },
};

app.get('/logs/stream', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  const proc = spawn('docker', ['logs', '-f', '--tail', '0', 'takeda-app']);

  const handle = (data) => {
    const lines = data.toString().split('\n').filter(Boolean);
    for (const line of lines) {
      const keyword = LOG_KEYWORDS.find(k => line.includes(k));
      if (!keyword) continue;

      // Extract message after last ]:
      const match = line.match(/\]\s+:\s+(.+)$/) || line.match(/\w+\s*:\s+(.+)$/);
      const msg = match ? match[1].trim() : line.trim();
      const { icon, label } = LOG_LABELS[keyword];

      res.write(`data: ${JSON.stringify({ icon, label, msg })}\n\n`);
    }
  };

  proc.stdout.on('data', handle);
  proc.stderr.on('data', handle);   // docker logs outputs to stderr

  req.on('close', () => { proc.kill(); });
});

app.use('/api', createProxyMiddleware({
  target: BACKEND,
  changeOrigin: true,
  logLevel: 'silent',
  onError: (err, req, res) => {
    res.status(502).json({ message: 'Backend không phản hồi. Kiểm tra Docker đang chạy.' });
  }
}));

app.listen(PORT, () => {
  console.log(`\n✅  UI:      http://localhost:${PORT}`);
  console.log(`    Backend: ${BACKEND}\n`);
});
