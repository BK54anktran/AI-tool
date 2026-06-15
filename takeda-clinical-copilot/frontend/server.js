const express = require('express');
const { createProxyMiddleware } = require('http-proxy-middleware');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const BACKEND = process.env.BACKEND_URL || 'http://localhost:8080';

app.use(express.static(path.join(__dirname, 'public')));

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
