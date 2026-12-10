import { fabric } from '../weave/catalog.js';
import { requireValue } from '../floor/plan.js';
import { mapRegion, matrixBounds } from '../weave/region-map.js';

export { mapRegion, matrixBounds };

const regionId = /^[a-z0-9][a-z0-9-]{0,23}$/;

export function validateRegions(motif, raw) {
  if (raw === undefined) return [];
  requireValue(Array.isArray(raw), 'regions', '获准区域必须是列表');
  const bounds = matrixBounds(motif);
  const seen = new Set();
  return raw.map((entry, index) => {
    requireValue(entry && typeof entry === 'object' && !Array.isArray(entry),
      'regions', '第 ' + (index + 1) + ' 块获准区域无法读取');
    requireValue(regionId.test(entry.id), 'regions', '区域编号无效');
    requireValue(!seen.has(entry.id), 'regions', '区域编号重复：' + entry.id);
    seen.add(entry.id);
    for (const key of ['x', 'y', 'w', 'h']) {
      requireValue(Number.isInteger(entry[key]), 'regions', '区域坐标必须是整数格位');
    }
    requireValue(entry.x >= 0 && entry.y >= 0 && entry.w >= 1 && entry.h >= 1 &&
      entry.x + entry.w <= bounds.width && entry.y + entry.h <= bounds.height,
      'region-bounds', '区域 ' + entry.id + ' 越过织样原图范围');
    requireValue(Array.isArray(entry.locales) && entry.locales.length >= 1 &&
      entry.locales.every(locale => typeof locale === 'string') &&
      new Set(entry.locales).size === entry.locales.length,
      'regions', '区域 ' + entry.id + ' 的适用语种无效');
    return { id: entry.id, x: entry.x, y: entry.y, w: entry.w, h: entry.h,
      locales: [...entry.locales].sort() };
  });
}

export function regionIssues(motif, regions, publishedLocales) {
  const issues = [];
  for (const region of regions) {
    for (const locale of region.locales) {
      if (!publishedLocales.includes(locale)) continue;
      if (motif.rights[locale] !== 'detail') {
        issues.push({ code: 'region-rights', locale, region: region.id,
          message: '区域 ' + region.id + ' 的细节展示未获该语言授权' });
      }
    }
  }
  return issues;
}

function slice(motif, region) {
  const repeat = motif.repeat.slice(region.y, region.y + region.h)
    .map(line => line.slice(region.x, region.x + region.w));
  return { repeat, colors: [...motif.colors] };
}

export function freezeRegions(motif, regions) {
  return regions.map(region => ({
    id: region.id, rect: { x: region.x, y: region.y, w: region.w, h: region.h },
    locales: [...region.locales], image: slice(motif, region),
  }));
}

export function authorizedDetail(snapshot, locale, pieceId, regionId) {
  requireValue(snapshot.locales.includes(locale), 'locale', '这一版本未发布所选语言', 404);
  const piece = snapshot.pieces.find(row => row.id === pieceId);
  requireValue(piece, 'fabric', '展本中没有该展件', 404);
  const region = piece.regions.find(row => row.id === regionId);
  requireValue(region, 'region', '展本中没有该获准区域', 404);
  requireValue(region.locales.includes(locale), 'region-rights',
    '该语言未获此区域的细节展示许可', 403);
  const motif = fabric(pieceId);
  return {
    number: snapshot.number, locale, piece: pieceId, region: region.id,
    rect: region.rect, angle: piece.angle, lamp: piece.lamp,
    frame: mapRegion(region.rect, piece.angle, motif), image: region.image,
  };
}
