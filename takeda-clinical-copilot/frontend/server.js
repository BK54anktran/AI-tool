const express  = require('express');
const { createProxyMiddleware } = require('http-proxy-middleware');
const path     = require('path');
const fetch    = require('node-fetch');
const FormData = require('form-data');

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
