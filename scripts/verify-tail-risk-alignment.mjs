// Rendered visual regression, no extra dependencies. Synthetic fixture setup:
// fixture_repo=$(mktemp -d)
// mkdir -p "$fixture_repo/assessments/published"
// cp test/fixtures/tail-risk-alignment.md "$fixture_repo/assessments/published/WBTC.md"
// git -C "$fixture_repo" init -b main
// git -C "$fixture_repo" add .
// git -C "$fixture_repo" -c user.name=Test -c user.email=test@example.invalid commit -m fixture
// ASSESSMENTS_LOCAL_PATH="$fixture_repo" npm run dev:offline -- --host 127.0.0.1
// Then, in a second terminal:
// node scripts/verify-tail-risk-alignment.mjs [page URL] [screenshot directory]
// Requires Chrome (CHROME_BIN overrides its path) and Node >= 22.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const url = process.argv[2] ?? 'http://127.0.0.1:3000/collateral/WBTC';
const output = resolve(process.argv[3] ?? 'artifacts/tail-risk-alignment');
const profile = await mkdtemp(join(tmpdir(), 'tail-risk-chrome-'));
const chrome = spawn(process.env.CHROME_BIN ?? '/usr/bin/google-chrome', [
  '--headless=new', '--no-sandbox', '--disable-dev-shm-usage',
  '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank',
], { stdio: 'ignore' });
let socket;
try {
  let port;
  for (let i = 0; i < 100; i++) {
    try { port = (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]; break; }
    catch { await delay(100); }
  }
  assert.ok(port, 'Chrome did not start');
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  socket = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let id = 0;
  const pending = new Map();
  socket.onmessage = ({ data }) => {
    const result = JSON.parse(data);
    if (!result.id) return;
    const task = pending.get(result.id);
    pending.delete(result.id);
    if (result.error) task.reject(new Error(JSON.stringify(result.error)));
    else task.resolve(result.result);
  };
  const cdp = (method, params = {}) => new Promise((resolve, reject) => {
    const next = ++id;
    pending.set(next, { resolve, reject });
    socket.send(JSON.stringify({ id: next, method, params }));
  });
  const evaluate = async expression => {
    const result = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    assert.ok(!result.exceptionDetails, JSON.stringify(result.exceptionDetails));
    return result.result.value;
  };
  await cdp('Page.enable');
  await mkdir(output, { recursive: true });
  for (const [name, width, height] of [['desktop', 1440, 1100], ['mobile', 390, 844]]) {
    await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: name === 'mobile' });
    await cdp('Page.navigate', { url });
    let ready = false;
    for (let i = 0; i < 100; i++) {
      ready = await evaluate(`document.readyState === 'complete' && [...document.querySelectorAll('th')].some(th => th.textContent.trim() === 'Compensation')`);
      if (ready) break;
      await delay(100);
    }
    assert.ok(ready, `No compensation table at ${url}`);
    const result = await evaluate(`(async () => {
      await document.fonts.ready;
      const heading = [...document.querySelectorAll('th')].find(th => th.textContent.trim() === 'Compensation');
      const table = heading.closest('table');
      table.scrollIntoView({ block: 'start', behavior: 'instant' });
      window.scrollBy({ top: -110, behavior: 'instant' });
      // Mobile tables intentionally scroll horizontally; expose Compensation in the capture.
      table.parentElement.scrollLeft = table.parentElement.scrollWidth;
      const cells = [...table.querySelectorAll('tbody tr, tfoot tr')].filter(row => row.cells.length > 1).map(row => row.cells[row.cells.length - 1]);
      const textLeft = cell => {
        const range = document.createRange();
        range.selectNodeContents(cell);
        return range.getBoundingClientRect().left;
      };
      return {
        headingLeft: textLeft(heading),
        headingTop: heading.getBoundingClientRect().top,
        totalBottom: cells.at(-1).getBoundingClientRect().bottom,
        cells: cells.map(cell => ({ text: cell.textContent.trim(), left: textLeft(cell), align: getComputedStyle(cell).textAlign, position: getComputedStyle(cell).position })),
        otherColumns: [...table.querySelectorAll('thead th')].slice(0, -1).map(th => ({ text: th.textContent.trim(), align: getComputedStyle(th).textAlign })),
        overflow: getComputedStyle(table.parentElement).overflowX,
        pageWidth: document.documentElement.scrollWidth,
        viewportWidth: window.innerWidth
      };
    })()`);
    const screenshot = join(output, `tail-risks-${name}.png`);
    const image = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    await writeFile(screenshot, Buffer.from(image.data, 'base64'));
    await writeFile(join(output, `tail-risks-${name}.json`), JSON.stringify(result, null, 2));
    assert.ok(result.headingLeft > 0 && result.headingLeft < width && result.headingTop > 0 && result.totalBottom < height, 'Heading, values and total must be visible in screenshot');
    assert.ok(result.cells.length > 1, 'Need risk rows and total');
    assert.ok(result.cells.at(-1).text === '4.00%', 'Expected fixture total of 4%');
    for (const cell of result.cells) {
      assert.equal(cell.align, 'left', `${name}: ${cell.text} must be left aligned`);
      assert.ok(Math.abs(cell.left - result.headingLeft) < 1, `${name}: ${cell.text} must start below the heading`);
      assert.notEqual(cell.position, 'absolute');
    }
    assert.ok(result.otherColumns.every(column => column.align === 'left'), 'Other column headings must stay left aligned');
    assert.equal(result.overflow, 'auto', 'Preserve responsive horizontal scrolling');
    assert.ok(result.pageWidth <= result.viewportWidth, 'Table must not overflow the mobile page');
    console.log(`PASS ${name}: ${result.cells.length} compensation cells aligned; ${screenshot}`);
  }
} finally {
  socket?.close();
  if (chrome.exitCode === null && chrome.signalCode === null) {
    const exited = new Promise(resolve => chrome.once('exit', resolve));
    chrome.kill('SIGKILL');
    await exited;
  }
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
