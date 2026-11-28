// CDP 驱动：通过已开放的调试端口在真实浏览器里跑页面，无需任何提权。
//
// 两种用法：
//   1) 命令行：node scripts/cdp.mjs <url> [--eval-file=path] [--shot=path] [--port=9222]
//   2) 模块：  import { runPage, cdpVersion } from './cdp.mjs'
//
// 设计要点：
// - 只走 HTTP + WebSocket 到 127.0.0.1，不启动新浏览器进程，
//   因此在 workspace-write 沙箱下就能工作（启动 Edge 需要命名管道，会被沙箱拒绝）。
// - 优先复用已有的 about:blank 标签页；自己创建的标签页在结束时关闭，
//   不会在用户标签栏里留垃圾，也不会劫持用户正在看的页面。
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

// 默认 9222：避免连到用户日常使用的浏览器实例（那会污染/劫持用户标签页）
const DEFAULT_PORT = Number(process.env.CDP_PORT ?? 9222);

class Session {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.listeners = [];
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id !== undefined) {
        const waiter = this.pending.get(msg.id);
        if (!waiter) return;
        this.pending.delete(msg.id);
        if (msg.error) waiter.reject(new Error(JSON.stringify(msg.error)));
        else waiter.resolve(msg.result);
        return;
      }
      for (const listener of this.listeners) listener(msg);
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  once(method, timeout = 20000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`timeout waiting for ${method}`)), timeout);
      const listener = (msg) => {
        if (msg.method !== method) return;
        clearTimeout(timer);
        this.listeners = this.listeners.filter((l) => l !== listener);
        resolve(msg.params);
      };
      this.listeners.push(listener);
    });
  }
}

const connect = (wsUrl) =>
  new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    ws.addEventListener('open', () => resolve(new Session(ws)));
    ws.addEventListener('error', (e) => reject(new Error(`websocket error: ${e.message ?? e}`)));
  });

async function cdpJson(port, p) {
  const res = await fetch(`http://127.0.0.1:${port}${p}`);
  if (!res.ok) throw new Error(`${res.status} from ${p}`);
  return res.json();
}

/** 探测调试端口是否可用，返回浏览器版本信息。 */
export async function cdpVersion(port = DEFAULT_PORT) {
  return cdpJson(port, '/json/version');
}

/**
 * 打开页面、可选注入脚本与截图。
 *
 * @param {string} url
 * @param {{ expression?: string, shotPath?: string, port?: number, settle?: number }} options
 * @returns {Promise<unknown>} 注入脚本的返回值（已按值序列化）
 */
export async function runPage(url, options = {}) {
  const {
    expression,
    shotPath,
    port = DEFAULT_PORT,
    settle = 400,
    width = 1280,
    height = 900,
  } = options;

  const version = await cdpJson(port, '/json/version');
  const browser = await connect(version.webSocketDebuggerUrl);

  // 复用空标签页，避免在用户标签栏里堆页面。
  const pages = (await cdpJson(port, '/json/list')).filter((t) => t.type === 'page');
  let targetId = pages.find((t) => t.url === 'about:blank')?.id;
  let created = false;
  if (!targetId) {
    ({ targetId } = await browser.send('Target.createTarget', { url: 'about:blank' }));
    created = true;
  }

  const target = (await cdpJson(port, '/json/list')).find((t) => t.id === targetId);
  const page = await connect(target.webSocketDebuggerUrl);
  await page.send('Page.enable');
  await page.send('Runtime.enable');

  const pageErrors = [];
  page.listeners.push((msg) => {
    if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails;
      pageErrors.push(d.exception?.description ?? d.text);
    }
  });

  try {
    // 固定视口尺寸：浏览器默认窗口大小会随环境变化，测试依赖视口的结果必须可复现
    await page
      .send('Emulation.setDeviceMetricsOverride', {
        width,
        height,
        deviceScaleFactor: 1,
        mobile: false,
      })
      .catch(() => {});

    const loaded = page.once('Page.loadEventFired').catch(() => {});
    await page.send('Page.navigate', { url });
    await loaded;
    // 等自定义元素升级 + 首次渲染
    await new Promise((r) => setTimeout(r, settle));

    let result = null;
    if (expression) {
      const out = await page.send('Runtime.evaluate', {
        expression,
        awaitPromise: true,
        returnByValue: true,
        userGesture: true,
      });
      result = out.exceptionDetails
        ? { error: out.exceptionDetails.exception?.description ?? out.exceptionDetails.text }
        : out.result.value;
    }

    if (shotPath) {
      const shot = await page.send('Page.captureScreenshot', { format: 'png' });
      await writeFile(shotPath, Buffer.from(shot.data, 'base64'));
    }

    if (pageErrors.length) console.error(pageErrors.join('\n'));
    return result;
  } finally {
    // 自己开的标签页自己收拾；复用的那个还原成空白页。
    if (created) await browser.send('Target.closeTarget', { targetId }).catch(() => {});
    else await page.send('Page.navigate', { url: 'about:blank' }).catch(() => {});
    page.ws.close();
    browser.ws.close();
  }
}

// ---------------------------------------------------------------
// 命令行入口
// ---------------------------------------------------------------
// 判断是否作为脚本直接运行：比较真实路径，避免被 import 时误判
const invokedDirectly =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  const args = process.argv.slice(2);
  const url = args.find((a) => !a.startsWith('--'));
  const opt = (n) =>
    args
      .find((a) => a.startsWith(`--${n}=`))
      ?.split('=')
      .slice(1)
      .join('=');

  if (!url) {
    console.error(
      'usage: node scripts/cdp.mjs <url> [--eval-file=path] [--shot=path] [--port=9222]',
    );
    process.exit(2);
  }

  const evalFile = opt('eval-file');
  const result = await runPage(url, {
    expression: evalFile ? await readFile(evalFile, 'utf8') : undefined,
    shotPath: opt('shot'),
    port: Number(opt('port') ?? DEFAULT_PORT),
  });
  console.log(JSON.stringify(result, null, 1));
}
