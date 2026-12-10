import { heading, node } from './core-ui.js';

const frames = { brook: [8, 8], mulberry: [7, 7], lantern: [6, 6],
  reed: [7, 6], cloud: [6, 6], granary: [6, 6] };

function mapRegion(rect, angle, id) {
  const [width, height] = frames[id];
  const u0 = rect.x / width, u1 = (rect.x + rect.w) / width;
  const v0 = rect.y / height, v1 = (rect.y + rect.h) / height;
  return angle === 90
    ? { left: 1 - v1, top: u0, width: v1 - v0, height: u1 - u0 }
    : { left: u0, top: v0, width: u1 - u0, height: v1 - v0 };
}

const strings = {
  zh: { edition: '展本', place: '位置', sample: '缩样', detail: '细节', index: '展件索引',
    map: '历史展墙平面', view: '查看', open: '查看获准织边', position: '原图位置',
    waiting: '正在读取获准细节…', denied: '该语言未获准展示此区域的细节。' },
  en: { edition: 'Edition', place: 'Position', sample: 'Sample', detail: 'Detail', index: 'Exhibits',
    map: 'Floor map', view: 'View ', open: 'Licensed selvedge', position: 'Source',
    waiting: 'Loading detail…', denied: 'No detail licence for this area.' },
};

const idle = () => new Promise(resolve =>
  ('requestIdleCallback' in window ? requestIdleCallback(resolve, { timeout: 1200 }) : setTimeout(resolve, 0)));

const raster = () => import('../weave/raster.js');

async function paint(canvas, item) {
  await new Promise(resolve => {
    const check = () => performance.getEntriesByName('visit:first-sample', 'mark').length
      ? resolve() : setTimeout(check, 25);
    check();
  });
  await idle();
  (await raster()).paint(canvas, item.image, item);
}

const boxStyle = f => 'left:' + f.left * 100 + '%;top:' + f.top * 100 + '%;width:' +
  f.width * 100 + '%;height:' + f.height * 100 + '%';

function overlays(item, text, stage, read, entry) {
  return item.regions.map(region => {
    const f = mapRegion(region.rect, item.angle, item.id);
    return node('button', {
      type: 'button', class: 'region-overlay', 'data-region': region.id,
      style: boxStyle(f), 'aria-label': text.open + ' · ' + region.id,
      onclick: async () => {
        stage.replaceChildren(node('span', {}, text.waiting));
        try {
          const d = await read('detail', {
            number: entry.number, locale: entry.locale, piece: item.id, region: region.id,
          });
          const canvas = node('canvas', { class: 'swatch', width: 160, height: 160, 'aria-label': region.id });
          stage.replaceChildren(canvas);
          (await raster()).paint(canvas, d.image, { quality: 'detail', lamp: d.lamp, angle: d.angle });
          stage.append(node('p', { class: 'detail-position' },
            text.position + ' ' + (d.rect.x + 1) + ',' + (d.rect.y + 1) + ' · ' + d.rect.w + '×' + d.rect.h));
        } catch (error) {
          stage.replaceChildren(node('span', {}, error.message || text.denied));
        }
      },
    });
  });
}

function artifact(item, text, read, entry) {
  const canvas = node('canvas', { class: 'swatch', width: 160, height: 160, 'aria-label': item.sign.title });
  void paint(canvas, item);
  const stage = node('div', { class: 'detail-stage', 'data-detail-stage': '' }, node('span', {}, text.sample));
  const wrap = node('div', { class: 'swatch-wrap' }, canvas, ...overlays(item, text, stage, read, entry));
  return node('article', { class: 'card', id: 'work-' + item.id, 'data-item': item.id,
    'data-regions': item.regions.length, tabindex: '-1' },
    node('h2', {}, item.sign.title),
    node('p', {}, text.place + ' ' + (item.box.x + 1) + ',' + (item.box.y + 1) + ' · ' + text[item.quality]),
    wrap, stage, item.sign.content.map(line => node('p', { 'data-label': '' }, line)));
}

const gridArea = box => 'grid-area:' + (box.y + 1) + '/' + (box.x + 1) + '/span ' + box.h + '/span ' + box.w;

function floorMap(entry, text) {
  const { columns, rows, keepClear } = entry.hall;
  const staged = node('div', { class: 'grid', 'aria-label': text.map,
    style: 'grid-template-columns:repeat(' + columns + ',1fr);grid-template-rows:repeat(' +
      rows + ',minmax(24px,auto))' });
  for (const box of keepClear) staged.append(node('div', { class: 'map-block', 'aria-hidden': 'true', style: gridArea(box) }));
  for (const item of entry.pieces) {
    staged.append(node('button', {
      type: 'button', class: 'map-work', style: gridArea(item.box),
      'aria-label': text.view + item.sign.title,
      onclick: () => {
        const target = document.getElementById('work-' + item.id);
        target.focus({ preventScroll: true });
        target.scrollIntoView({ block: 'nearest' });
      },
    }, item.sign.title));
  }
  return staged;
}

export async function render({ read, query }) {
  const entry = await read('visit', { number: query.get('number'), locale: query.get('locale') ?? 'zh' });
  performance.mark('visit:samples-located');
  const text = strings[entry.locale];
  return [node('section', { lang: entry.locale, 'data-visit': entry.number },
    heading(entry.title, text.edition + ' ' + entry.number + ' · ' + entry.publishedAt),
    node('nav', { 'aria-label': text.index }, entry.locales.map(locale =>
      node('a', { href: '/?view=visit&number=' + entry.number + '&locale=' + locale,
        lang: locale, 'aria-current': entry.locale === locale ? 'page' : null },
        locale === 'en' ? 'English' : '简体中文'))),
    floorMap(entry, text),
    node('div', { class: 'display' }, entry.pieces.map(item => artifact(item, text, read, entry))),
    node('p', { class: 'digest', 'data-digest': entry.digest }, entry.digest))];
}
