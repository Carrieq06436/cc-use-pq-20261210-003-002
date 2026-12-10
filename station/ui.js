import { node } from './core-ui.js';

export { node, heading, request } from './core-ui.js';

export function label(name, input) {
  input.setAttribute('aria-label', name);
  return node('label', {}, node('span', {}, name), input);
}

export function options(name, rows, current) {
  return node('select', { name }, rows.map(([value, caption]) =>
    node('option', { value, selected: String(value) === String(current) }, caption)));
}

export function button(name, action, style = 'secondary') {
  return node('button', { type: 'button', class: style, onclick: action }, name);
}

export function problems(rows) {
  return rows.length ? node('ul', { class: 'issues' }, rows.map(item =>
    node('li', { 'data-code': item.code }, item.message + (item.locale ? ' · ' + item.locale : '')))) : null;
}
