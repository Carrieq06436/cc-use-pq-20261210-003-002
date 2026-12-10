import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { openLedger } from '../editions/ledger.js';
import { createStation } from '../server.js';
import { build } from './bundles.js';
import { browser, observe } from './observe.js';

// 首次可定位织样之前，脚本与业务响应传输合计上限（字节）。
export const firstPaintBudget = 11 * 1024;

// 编排台已布展并发布：桑叶小径登记一块仅中文获准的织边区域。
export async function publishExhibition(base, fetchImpl = fetch) {
  const call = async (path, body) => {
    const response = await fetchImpl(base + path, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const data = await response.json();
    assert.ok(response.ok, path + ' -> ' + response.status + ' ' + JSON.stringify(data));
    return data;
  };
  let revision = (await (await fetchImpl(base + '/api/draft')).json()).revision;
  const first = await call('/api/draft', { revision, action: { type: 'place', place: {
    id: 'brook', x: 1, y: 1, angle: 0, lamp: 'conservation', quality: 'detail',
    labels: { zh: '沿溪转折的回水织纹', en: 'Brook bends traced in blue silk' }, regions: [],
  } } });
  revision = first.revision;
  const draft = await call('/api/draft', { revision, action: { type: 'place', place: {
    id: 'mulberry', x: 6, y: 1, angle: 90, lamp: 'gallery', quality: 'sample',
    labels: { zh: '桑叶小径织边获准展示右侧织边', en: 'Mulberry lane selvedge sample only' },
    // 原图矩阵 7×7，右缘一列；旋转 90° 后落在墙面标注位置的下沿。
    regions: [{ id: 'selvedge', x: 6, y: 0, w: 1, h: 7, locales: ['zh'] }],
  } } });
  assert.equal(draft.canPublish, true);
  const published = await call('/api/publish',
    { revision: draft.revision, request: 'visitor-journey-001' });
  return published.number;
}

export async function visitorJourney(page, origin, stage, capture, number) {
  // visit 阶段对应 main[data-view="visit"]；细节与语种切换不更换工作区，
  // 先落下 stage: 记号，再由 stage() 读取并记录 Node 侧阶段边界。
  const markStage = async name => {
    await page.evaluate(value => performance.mark(value), 'stage:' + name);
    await stage(name);
  };
  // 冷缓存直达中文展本。
  await page.goto(origin + '/?view=visit&number=' + number + '&locale=zh');
  await page.locator('[data-visit="' + number + '"][lang="zh"]').waitFor();
  await page.evaluate(() => performance.mark('visit:first-sample'));
  await stage('visit');
  await capture('01-zh-edition');

  // 普通导览：展墙图可定位到整件缩样。
  await page.getByRole('button', { name: /桑叶小径/ }).click();
  assert.equal(await page.evaluate(() => document.activeElement.id), 'work-mulberry');

  // 中文侧可见获准织边区域并打开细节，位置标注对应原图。
  const overlay = page.locator('#work-mulberry .region-overlay[data-region="selvedge"]');
  await overlay.waitFor();
  const shiftsBefore = await page.evaluate(() => window.__shifts.length);
  await overlay.click();
  await page.locator('#work-mulberry .detail-stage canvas').waitFor();
  const detailPosition = await page.locator('#work-mulberry .detail-position').textContent();
  // 细节区在预留的固定尺寸框内替换内容，不应产生新的布局位移。
  const detailShifts = await page.evaluate(start =>
    window.__shifts.slice(start).filter(entry => !entry.hadRecentInput)
      .reduce((sum, entry) => sum + entry.value, 0), shiftsBefore);
  assert.ok(detailShifts <= 0.05, '细节区出现时 CLS ' + detailShifts + ' 超过 0.05');
  await markStage('detail');
  await capture('02-zh-detail');

  // 切换到只准缩样的英文展本：同一浏览器不沿用中文细节许可。
  await page.getByRole('link', { name: 'English', exact: true }).click();
  await page.locator('[data-visit="' + number + '"][lang="en"]').waitFor();
  await markStage('english');
  await capture('03-en-sample-only');
  assert.equal(await page.locator('#work-mulberry').getAttribute('data-regions'), '0');
  assert.equal(await page.locator('#work-mulberry .region-overlay').count(), 0);

  // 英文侧即便直接请求细节接口也被拒；公开响应不含区域细节矩阵。
  const denied = await page.evaluate(async ([base, edition]) => {
    const response = await fetch(base + '/api/detail?number=' + edition +
      '&locale=en&piece=mulberry&region=selvedge');
    return { status: response.status, body: await response.json() };
  }, [origin, number]);
  assert.equal(denied.status, 403);
  assert.equal(denied.body.code, 'region-rights');
  const publicEn = await (await fetch(origin + '/api/visit?number=' + number + '&locale=en')).json();
  const mulberryEn = publicEn.pieces.find(row => row.id === 'mulberry');
  assert.deepEqual(mulberryEn.regions, []);
  // 英文公开侧不携带任何区域矩阵；整幅仍只有降采样缩样。
  assert.ok(mulberryEn.image.repeat.every(line => line.length <= 4));
  assert.ok(!JSON.stringify(publicEn).includes('"rect"'));

  const publicZh = await (await fetch(origin + '/api/visit?number=' + number + '&locale=zh')).json();
  const mulberryZh = publicZh.pieces.find(row => row.id === 'mulberry');
  assert.deepEqual(mulberryZh.regions, [{ id: 'selvedge', rect: { x: 6, y: 0, w: 1, h: 7 } }]);
  // 公开响应只有区域几何，不含细节矩阵。
  assert.ok(!JSON.stringify(mulberryZh.regions).includes('repeat'));

  return { number, detailPosition, denied: denied.body.code, detailShifts };
}

export async function visitorAcceptance({ shots } = {}) {
  const work = await mkdtemp(join(tmpdir(), 'weave-visitor-'));
  const shotDir = shots ?? resolve('var/visitor-shots');
  let engine;
  try {
    const directory = join(work, 'split');
    await build('split', directory);
    engine = await browser();
    assert.match(engine.version(), /141\.0\.7390\.37/);
    const ledger = openLedger(':memory:', () => new Date('2026-12-10T10:00:00.000Z'));
    const server = createStation({ ledger, directory });
    try {
      server.listen(0, '127.0.0.1');
      await once(server, 'listening');
      const origin = 'http://127.0.0.1:' + server.address().port;
      const number = await publishExhibition(origin);
      const scenario = async (page, base, stage) => {
        await mkdir(shotDir, { recursive: true });
        const capture = async name => page.screenshot({ path: join(shotDir, name + '.png'), fullPage: true });
        return visitorJourney(page, base, stage, capture, number);
      };
      const report = await observe(engine, origin, scenario, true);
      assert.deepEqual(report.errors, []);
      assert.ok(report.fitsViewport);
      const first = report.stages[0];
      const firstBytes = first.script.bytes + first.api.bytes;
      assert.ok(firstBytes <= firstPaintBudget,
        '首屏传输 ' + firstBytes + ' 字节超过 ' + firstPaintBudget);
      assert.ok(report.layoutShift <= 0.05, 'CLS ' + report.layoutShift + ' 超过 0.05');
      return { report, firstBytes, shotDir, origin, work };
    } finally {
      await new Promise(resolve => server.close(resolve));
      ledger.close();
    }
  } finally {
    engine?.close();
    rm(work, { recursive: true, force: true });
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const { report, firstBytes, shotDir } = await visitorAcceptance();
  console.log(JSON.stringify({
    chromium: report.chromium,
    stages: report.stages,
    firstBytes, budget: firstPaintBudget,
    layoutShift: report.layoutShift,
    actual: report.actual,
    screenshots: shotDir,
  }, null, 2));
}
