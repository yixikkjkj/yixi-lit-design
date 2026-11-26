// 静态文件服务器，给 CDP 测试页提供真实 http 源（模块脚本与 file:// 行为不同）。
//
//   node scripts/cdp-serve.mjs <dir> [port]
//
// 只在 127.0.0.1 监听，且拒绝 root 之外的路径。
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const root = path.resolve(process.argv[2] ?? process.cwd());
const port = Number(process.argv[3] ?? 8732);

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};

createServer(async (req, res) => {
  const name = decodeURIComponent((req.url === '/' ? '/index.html' : req.url).split('?')[0]);
  const file = path.resolve(path.join(root, name));
  if (file !== root && !file.startsWith(root + path.sep)) {
    res.statusCode = 403;
    res.end('forbidden');
    return;
  }
  try {
    const data = await readFile(file);
    res.setHeader('Content-Type', TYPES[path.extname(file)] ?? 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-store');
    res.end(data);
  } catch {
    res.statusCode = 404;
    res.end('not found');
  }
}).listen(port, '127.0.0.1', () => {
  console.log(`READY http://127.0.0.1:${port}/`);
});
