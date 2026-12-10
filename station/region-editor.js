import { fabric } from '../weave/catalog.js';
import { palette } from '../weave/light.js';
import { mapRegion } from '../weave/region-map.js';
import { node } from './ui.js';

const size = 168;
const pitch = 14;

// 按所选方向绘制合成纹样，并把原图区域轮廓叠到对应画面位置。
function drawPreview(canvas, motif, regions, angle, lamp) {
  const rows = motif.repeat.length;
  const cols = motif.repeat[0].length;
  const colors = palette(motif.colors, lamp);
  const context = canvas.getContext('2d', { alpha: false });
  context.fillStyle = '#fffdf7';
  context.fillRect(0, 0, size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = angle === 90 ? y : x;
      const v = angle === 90 ? size - 1 - x : y;
      const line = motif.repeat[Math.floor(v / pitch) % rows];
      const rgb = colors[Number(line[Math.floor(u / pitch) % cols])];
      context.fillStyle = 'rgb(' + rgb.join(',') + ')';
      context.fillRect(x, y, 1, 1);
    }
  }
  context.lineWidth = 2;
  regions.forEach((region, index) => {
    const frame = mapRegion(region, angle, motif);
    context.strokeStyle = index % 2 ? '#c2824e' : '#983f2d';
    context.strokeRect(frame.left * size, frame.top * size, frame.width * size, frame.height * size);
  });
}

function readRows(scope) {
  const regions = [];
  for (const row of scope.querySelectorAll('[data-region-row]')) {
    const value = name => row.querySelector('[name="' + name + '"]').value;
    const locales = ['zh', 'en'].filter(locale => row.querySelector('[name="' + locale + '"]').checked);
    regions.push({
      id: value('id'),
      x: Number(value('x')) - 1, y: Number(value('y')) - 1,
      w: Number(value('w')), h: Number(value('h')), locales,
    });
  }
  return regions;
}

function regionRow(region, names, removable) {
  const cell = (name, min, max, value) =>
    node('input', { type: 'number', name, min, max, value, required: true, 'aria-label': name });
  const checks = names.map(([locale, caption]) => node('label', { class: 'check' },
    node('input', { type: 'checkbox', name: locale, checked: region.locales.includes(locale) }), caption));
  return node('fieldset', { class: 'region-row', 'data-region-row': '' },
    node('input', { type: 'text', name: 'id', maxlength: 24, pattern: '[a-z0-9][a-z0-9-]{0,23}',
      value: region.id, required: true, 'aria-label': '区域编号' }),
    node('div', { class: 'region-cells' },
      cell('x', 1, 99, region.x + 1), cell('y', 1, 99, region.y + 1),
      cell('w', 1, 99, region.w), cell('h', 1, 99, region.h)),
    node('div', { class: 'checks' }, ...checks),
    removable ? node('button', { type: 'button', class: 'secondary', 'data-remove': '' }, '移除区域') : null);
}

export function regionEditor(motifId, saved, getAngle, getLamp) {
  const motif = fabric(motifId);
  const names = [['zh', '中文'], ['en', 'English']];
  const canvas = node('canvas', { class: 'region-preview', width: size, height: size,
    'aria-label': '获准区域在布展方向画面上的位置预览' });
  const list = node('div', { class: 'region-list' });
  const hint = node('p', { class: 'muted' });
  const frame = node('section', { class: 'frame region-editor' },
    node('h2', {}, '获准展示的织边区域'),
    hint, canvas, list,
    node('button', { type: 'button', class: 'secondary', 'data-add-region': '' }, '登记新区域'));

  function regions() {
    return readRows(frame);
  }
  function repaint() {
    drawPreview(canvas, motif, regions(), Number(getAngle()), getLamp());
  }
  function rebuild(rows) {
    list.replaceChildren(...rows.map((region, index) => {
      const element = regionRow(region, names, rows.length > 1 || index > 0);
      element.querySelector('[data-remove]')?.addEventListener('click', () => {
        const current = readRows(frame);
        rebuild(current.filter((_, i) => i !== index));
        repaint();
      });
      element.addEventListener('input', repaint);
      return element;
    }));
    repaint();
  }

  frame.querySelector('[data-add-region]').addEventListener('click', () => {
    const next = [...regions(), { id: 'hem-' + (regions().length + 1), x: 0, y: 0, w: 1, h: 1, locales: ['zh'] }];
    rebuild(next);
  });
  frame.addEventListener('input', repaint);
  // 未登记区域时允许整幅仅按缩样公开，不放置必填行。
  rebuild(saved);
  const detailLocales = names.filter(([locale]) => motif.rights[locale] === 'detail').map(([, name]) => name);
  hint.textContent = '坐标按原图矩阵从 1 计数；预览随上方旋转和灯光更新。该织样可获细节许可的语种：' +
    (detailLocales.length ? detailLocales.join('、') : '无');
  return { element: frame, regions, repaint };
}

export function regionSummary(piece) {
  if (!piece.regions?.length) return node('p', { class: 'muted' }, '未登记获准区域，整幅仅按缩样公开。');
  return node('ul', { class: 'region-summary' }, piece.regions.map(region =>
    node('li', {}, region.id + ' · 原图 ' + (region.x + 1) + ',' + (region.y + 1) +
      ' · ' + region.w + '×' + region.h + ' 格 · ' +
      region.locales.map(locale => locale === 'zh' ? '中文' : 'English').join('、'))));
}
