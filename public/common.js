// el('div.klas', { onclick }, дете, ...) – текстът винаги влиза като текст, никога като HTML.
export function el(spec, props, ...kids) {
  const [tag, ...classes] = spec.split('.');
  const node = document.createElement(tag || 'div');
  if (classes.length) node.className = classes.join(' ');
  for (const [k, v] of Object.entries(props || {})) {
    if (k === 'style') for (const [p, x] of Object.entries(v)) node.style.setProperty(p, x);
    else if (k.startsWith('on') || k in node) node[k] = v;
    else node.setAttribute(k, v);
  }
  node.append(...kids.flat().filter((x) => x !== null && x !== undefined && x !== false));
  return node;
}

export async function post(path, body = {}) {
  const r = await fetch('/api/' + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Няма връзка с играта.');
}

export function connect(query, onState, onStatus = () => {}) {
  let source;
  const open = () => {
    source?.close();
    source = new EventSource('/events' + query);
    source.onmessage = (e) => { onStatus(true); onState(JSON.parse(e.data)); };
    source.onerror = () => { onStatus(false); if (source.readyState === 2) setTimeout(open, 1500); };
  };
  open();
  // Заспал телефон често държи мъртва връзка: при връщане отваряме нова.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) open(); });
}

export const points = (n) => (n === 1 ? '1 точка' : `${n} точки`);

export const INKS = [['#10292b', 'Черно'], ['#e0402c', 'Червено'], ['#2b78d0', 'Синьо'], ['#2f9447', 'Зелено'], ['#f5b916', 'Жълто'], ['#8a5636', 'Кафяво']];
const BRUSH = 14; // при платно 1000 на 1000

export function paintStroke(ctx, { color, points: p }) {
  ctx.strokeStyle = ctx.fillStyle = INKS[color][0];
  ctx.lineWidth = BRUSH;
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.beginPath();
  if (p.length === 2) { ctx.arc(p[0], p[1], BRUSH / 2, 0, Math.PI * 2); ctx.fill(); return; }
  ctx.moveTo(p[0], p[1]);
  for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]);
  ctx.stroke();
}

export function paper(label) {
  return el('canvas.paper', { width: 1000, height: 1000, role: 'img', ariaLabel: label });
}

// Рисунката не идва със състоянието, а се тегли веднъж.
export function picture(key, label = 'Рисунка') {
  const canvas = paper(label);
  const load = (tries) => fetch('/drawing?key=' + key).then((r) => r.json())
    .then((strokes) => strokes.forEach((s) => paintStroke(canvas.getContext('2d'), s)))
    .catch(() => { if (tries) setTimeout(() => load(tries - 1), 800); });
  load(5);
  return canvas;
}
