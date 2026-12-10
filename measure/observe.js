import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { chromium } from 'playwright-core';
import { aggregateLayout, scriptExecution, stageResources } from './metrics.js';

function observePage() {
  performance.setResourceTimingBufferSize(600);
  window.__shifts = [];
  new PerformanceObserver(list => {
    for (const entry of list.getEntries()) {
      window.__shifts.push({ value: entry.value, startTime: entry.startTime, hadRecentInput: entry.hadRecentInput });
    }
  }).observe({ type: 'layout-shift', buffered: true });
}

export async function canvasHash(locator) {
  return createHash('sha256').update(await locator.evaluate(canvas => canvas.toDataURL())).digest('hex');
}

export async function browser() {
  return chromium.launch({
    headless: true,
    executablePath: process.env.CHROMIUM_PATH ?? chromium.executablePath(),
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-background-networking'],
  });
}

// 统一使用 Node 单调时钟：响应在发起时归入当前阶段，阶段边界也取同一时钟，
// 因而整页导航之后的资源仍能归入正确阶段。冷缓存下传输字节即编码字节。
function trackResponses(page) {
  const entries = [];
  page.on('request', request => {
    request.__startedAt = performance.now();
  });
  page.on('response', response => {
    response.body()
      .then(buffer => entries.push({
        name: response.url(),
        startedAt: response.request().__startedAt ?? performance.now(),
        responseEnd: performance.now(),
        encodedBodySize: buffer.length,
        transferSize: buffer.length,
      }))
      .catch(() => {});
  });
  return entries;
}

export async function observe(engine, origin, scenario, narrow = false) {
  const ctx = await engine.newContext(narrow ?
    { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } :
    { viewport: { width: 1360, height: 920 } });
  try {
    const page = await ctx.newPage();
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(observePage);
    const session = await ctx.newCDPSession(page);
    await session.send('Network.enable');
    await session.send('Network.setCacheDisabled', { cacheDisabled: true });
    if (narrow) {
      await session.send('Network.emulateNetworkConditions', {
        offline: false, latency: 45, downloadThroughput: 700000, uploadThroughput: 300000,
      });
      await session.send('Emulation.setCPUThrottlingRate', { rate: 3 });
    }
    const entries = trackResponses(page);
    await page.coverage.startJSCoverage({ resetOnNavigation: false });
    const markers = [];
    const stage = async name => {
      const staged = await page.evaluate(target =>
        performance.getEntriesByName('stage:' + target, 'mark').at(-1)?.startTime, name);
      if (staged == null) await page.locator('main[data-view="' + name + '"]').waitFor();
      markers.push({ name, time: performance.now() });
    };
    let actual;
    try {
      actual = await scenario(page, origin, stage);
    } catch (error) {
      const state = await page.locator('main').innerText().catch(() => '');
      throw new Error('浏览器验收失败 ' + page.url() + '\n' + state + '\n' + errors.join('\n'),
        { cause: error });
    }
    // 让最后一批响应体完成写入。
    await page.waitForTimeout(200);
    const observed = await page.evaluate(() => ({
      marks: performance.getEntriesByType('mark').map(entry => ({ name: entry.name, time: entry.startTime })),
      layout: window.__shifts,
      fit: document.documentElement.scrollWidth <= window.innerWidth,
    }));
    const coverage = await page.coverage.stopJSCoverage();
    return {
      chromium: engine.version(), narrow, actual, errors,
      stages: markers.map(({ name, time }, i) => ({
        name, elapsed: Math.round(time - (markers[i - 1]?.time ?? 0)),
        ...stageResources(entries, markers[i - 1]?.time ?? 0, time, 'startedAt'),
      })),
      marks: observed.marks, layoutShift: aggregateLayout(observed.layout),
      fitsViewport: observed.fit, coverage: scriptExecution(coverage, origin),
    };
  } finally {
    await ctx.close();
  }
}
