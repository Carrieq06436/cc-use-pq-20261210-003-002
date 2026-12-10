import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fabric } from '../weave/catalog.js';
import { edit, initialDraft, inspect, validatePlace } from '../floor/plan.js';
import { freezeEdition, publicEdition } from '../editions/pages.js';
import {
  authorizedDetail, freezeRegions, mapRegion, regionIssues, validateRegions,
} from '../editions/regions.js';
import { motifFrames } from '../weave/region-map.js';

const time = '2026-12-10T10:00:00.000Z';

const mulberryPlace = (regions, more = {}) => ({
  id: 'mulberry', x: 6, y: 1, angle: 90, lamp: 'gallery', quality: 'sample',
  labels: { zh: '桑叶小径织边获准展示右侧织边', en: 'Mulberry lane selvedge sample only' },
  regions, ...more,
});

test('帧尺寸表与目录矩阵一致，防止访客侧几何换算漂移', () => {
  for (const id of ['brook', 'mulberry', 'lantern', 'reed', 'cloud', 'granary']) {
    const motif = fabric(id);
    assert.deepEqual(motifFrames[id], {
      width: motif.repeat[0].length, height: motif.repeat.length,
    });
  }
  // 访客视图内联的数组表必须与规范表逐项一致。
  const source = readFileSync(new URL('../station/visit.js', import.meta.url), 'utf8');
  for (const [id, frame] of Object.entries(motifFrames)) {
    assert.ok(source.includes(id + ': [' + frame.width + ', ' + frame.height + ']'),
      'visit.js 缺少 ' + id + ' 的帧尺寸');
  }
});

test('区域坐标按原图矩阵校验，越界、重复编号和非法语种被拒绝', () => {
  const motif = fabric('mulberry');
  assert.deepEqual(validateRegions(motif, undefined), []);
  const ok = validateRegions(motif, [
    { id: 'hem-1', x: 6, y: 0, w: 1, h: 7, locales: ['zh'] },
  ]);
  assert.deepEqual(ok[0], { id: 'hem-1', x: 6, y: 0, w: 1, h: 7, locales: ['zh'] });
  assert.throws(() => validateRegions(motif, [{ id: 'bad id', x: 0, y: 0, w: 1, h: 1, locales: ['zh'] }]),
    { code: 'regions' });
  assert.throws(() => validateRegions(motif, [{ id: 'a', x: 0, y: 0, w: 8, h: 1, locales: ['zh'] }]),
    { code: 'region-bounds' });
  assert.throws(() => validateRegions(motif, [
    { id: 'a', x: 0, y: 0, w: 1, h: 1, locales: ['zh'] },
    { id: 'a', x: 1, y: 0, w: 1, h: 1, locales: ['zh'] },
  ]), { code: 'regions' });
  assert.throws(() => validateRegions(motif, [{ id: 'a', x: 0, y: 0, w: 1, h: 1, locales: [] }]),
    { code: 'regions' });
});

test('区域授权按语种判定：桑叶小径中文可细节、英文仅缩样', () => {
  const motif = fabric('mulberry');
  const regions = [{ id: 'selvedge', x: 6, y: 0, w: 1, h: 7, locales: ['zh', 'en'] }];
  const issues = regionIssues(motif, regions, ['zh', 'en']);
  assert.deepEqual(issues.map(issue => [issue.code, issue.locale, issue.region]),
    [['region-rights', 'en', 'selvedge']]);
  assert.deepEqual(regionIssues(motif, regions, ['zh']), []);
});

test('登记区域进入草案核对，越权区域阻止发布并指出具体内容', () => {
  let draft = edit(initialDraft(), { type: 'place', place: mulberryPlace([
    { id: 'selvedge', x: 6, y: 0, w: 1, h: 7, locales: ['zh', 'en'] },
  ]) });
  const checked = inspect(draft);
  assert.equal(checked.canPublish, false);
  const issue = checked.pieces[0].issues.find(row => row.code === 'region-rights');
  assert.equal(issue.locale, 'en');
  assert.equal(issue.region, 'selvedge');
  draft = edit(draft, { type: 'place', place: mulberryPlace([
    { id: 'selvedge', x: 6, y: 0, w: 1, h: 7, locales: ['zh'] },
  ]) });
  assert.equal(inspect(draft).canPublish, true);
});

test('展本冻结区域细节矩阵，公开版只给本语种几何，不含细节像素', () => {
  const draft = edit(initialDraft(), { type: 'place', place: mulberryPlace([
    { id: 'selvedge', x: 6, y: 0, w: 1, h: 7, locales: ['zh'] },
  ]) });
  const snapshot = freezeEdition(draft, 1, time);
  const piece = snapshot.pieces[0];
  const frozen = piece.regions[0];
  assert.deepEqual(frozen.rect, { x: 6, y: 0, w: 1, h: 7 });
  assert.deepEqual(frozen.locales, ['zh']);
  // 1×7 的区域只冻结该列矩阵，不含整幅。
  assert.equal(frozen.image.repeat.length, 7);
  assert.ok(frozen.image.repeat.every(line => line.length === 1));
  const zh = publicEdition(snapshot, 'zh');
  assert.deepEqual(zh.pieces[0].regions, [{ id: 'selvedge', rect: { x: 6, y: 0, w: 1, h: 7 } }]);
  assert.ok(!JSON.stringify(zh.pieces[0].regions).includes('repeat'));
  const en = publicEdition(snapshot, 'en');
  assert.deepEqual(en.pieces[0].regions, []);
  // 双语展本身份（摘要）一致，区域差异不改变缩样图像。
  assert.equal(zh.digest, en.digest);
});

test('细节接口按展本与语种重新授权，切换语种不沿用旧许可', () => {
  const draft = edit(initialDraft(), { type: 'place', place: mulberryPlace([
    { id: 'selvedge', x: 6, y: 0, w: 1, h: 7, locales: ['zh'] },
  ]) });
  const snapshot = freezeEdition(draft, 3, time);
  const zh = authorizedDetail(snapshot, 'zh', 'mulberry', 'selvedge');
  assert.equal(zh.number, 3);
  assert.equal(zh.locale, 'zh');
  assert.equal(zh.image.repeat.length, 7);
  assert.throws(() => authorizedDetail(snapshot, 'en', 'mulberry', 'selvedge'),
    error => error.status === 403 && error.code === 'region-rights');
  assert.throws(() => authorizedDetail(snapshot, 'zh', 'mulberry', 'missing'),
    error => error.status === 404 && error.code === 'region');
  assert.throws(() => authorizedDetail(snapshot, 'fr', 'mulberry', 'selvedge'),
    error => error.status === 404 && error.code === 'locale');
});

test('旋转 90° 后原图右缘映射到画面下沿，位置可与墙面标注对应', () => {
  const motif = fabric('mulberry');
  const rect = { x: 6, y: 0, w: 1, h: 7 };
  const upright = mapRegion(rect, 0, motif);
  assert.ok(Math.abs(upright.left - 6 / 7) < 1e-15);
  assert.equal(upright.top, 0);
  assert.ok(Math.abs(upright.width - 1 / 7) < 1e-15);
  assert.equal(upright.height, 1);
  const rotated = mapRegion(rect, 90, motif);
  // 原图右缘整列旋转后落在画面底部横条（浮点容差比较）。
  assert.ok(Math.abs(rotated.left - 0) < 1e-15);
  assert.ok(Math.abs(rotated.top - 6 / 7) < 1e-15);
  assert.ok(Math.abs(rotated.width - 1) < 1e-15);
  assert.ok(Math.abs(rotated.height - 1 / 7) < 1e-15);
});

test('重叠或贴边区域都保留，能否看细节仍只按本语种批准范围', () => {
  const regions = [
    { id: 'a', x: 0, y: 0, w: 2, h: 2, locales: ['zh'] },
    { id: 'b', x: 1, y: 1, w: 2, h: 2, locales: ['zh'] },
  ];
  const placed = validatePlace(mulberryPlace(regions));
  assert.equal(placed.regions.length, 2);
  const snapshot = freezeEdition(edit(initialDraft(), { type: 'place', place: placed }), 1, time);
  const zh = publicEdition(snapshot, 'zh');
  assert.equal(zh.pieces[0].regions.length, 2);
  const en = publicEdition(snapshot, 'en');
  assert.deepEqual(en.pieces[0].regions, []);
});

test('冻结区域只取发布时矩阵的副本，与目录对象解耦', () => {
  const motif = fabric('mulberry');
  const regions = [{ id: 'selvedge', x: 6, y: 0, w: 1, h: 7, locales: ['zh'] }];
  const frozen = freezeRegions(motif, regions);
  assert.notEqual(frozen[0].image.colors, motif.colors);
  assert.notStrictEqual(frozen[0].image.repeat, motif.repeat);
  // 区域矩阵是发布时刻的切片副本。
  const expected = motif.repeat.map(line => line.slice(6, 7));
  assert.deepEqual(frozen[0].image.repeat, expected);
});
