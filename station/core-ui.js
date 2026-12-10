export function node(tag, attrs = {}, ...children) {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key.startsWith('on')) element.addEventListener(key.slice(2), value);
    else if (value != null && value !== false) element.setAttribute(key, value === true ? '' : value);
  }
  element.append(...children.flat(Infinity).filter(value => value != null && value !== false));
  return element;
}

export function heading(title, detail) {
  return node('div', {}, node('h1', {}, title), detail && node('p', { class: 'muted' }, detail));
}

export async function request(path, params, { signal, body } = {}) {
  const url = new URL('/api/' + path, location.origin);
  for (const [key, value] of Object.entries(params ?? {})) url.searchParams.set(key, value);
  const response = await fetch(url, body ? {
    signal, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  } : { signal });
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data.message), { code: data.code, details: data.details });
  return data;
}
