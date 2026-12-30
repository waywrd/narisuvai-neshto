import { el, post, connect, points, INKS, paper, paintStroke, picture } from '/common.js';

const $ = (id) => document.getElementById(id);
const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* частен режим */ } } };
// crypto.randomUUID го няма по http, затова номерът се прави на ръка.
const id = store.get('id') || [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
store.set('id', id);

let shownKey, endsAt = null, paused = false, pad = null;

async function send(path, body = {}) {
  $('error').textContent = '';
  try { await post(path, { id, ...body }); return true; } catch (e) { $('error').textContent = e.message; return false; }
}

function joinForm(s) {
  const lobby = s.phase === 'lobby';
  const input = el('input', { id: 'name', maxLength: 14, autocomplete: 'off', value: store.get('name') || '', enterKeyHint: 'go' });
  return el('form.join', { onsubmit: (e) => { e.preventDefault(); store.set('name', input.value.trim()); send('join', { name: input.value }); } },
    el('h1', {}, lobby ? 'Влез в играта' : 'Играта вече върви'),
    !lobby && el('p', {}, 'Ако си играл и връзката е прекъснала, влез със същото име.'),
    el('label', { htmlFor: 'name' }, 'Как се казваш?'), input,
    el('button.big', {}, lobby ? 'Влез' : 'Върни ме'));
}

// Платното. Всеки готов щрих тръгва веднага към лаптопа, един по един и по ред.
function drawingPad(s) {
  const canvas = paper('Платно за рисуване'), ctx = canvas.getContext('2d');
  const strokes = [];
  let sent = 0, sending = null, ink = 0, live = null, open = false, closed = false;
  const done = el('button.big', { type: 'button', disabled: true, onclick: async () => {
    lift();
    done.disabled = true;
    await flush();
    if (!await send('done')) done.disabled = false;
  } }, 'Готово');

  const flush = () => (sending ||= (async () => {
    while (sent < strokes.length && !closed) {
      const n = sent;
      try { await post('stroke', { id, round: s.round, n, ...strokes[n] }); sent = n + 1; } catch (e) {
        $('error').textContent = e.message;
        await new Promise((r) => setTimeout(r, 700));
      }
    }
  })().finally(() => { sending = null; }));

  const spot = (e) => {
    const box = canvas.getBoundingClientRect();
    return [e.clientX - box.left, e.clientY - box.top].map((v) => Math.min(1000, Math.max(0, Math.round((v / box.width) * 1000))));
  };
  const lift = () => {
    if (!live) return;
    strokes.push({ color: live.color, points: live.points });
    live = null;
    done.disabled = false;
    flush();
  };
  canvas.onpointerdown = (e) => {
    if (!open || live || closed) return;
    e.preventDefault();
    try { canvas.setPointerCapture(e.pointerId); } catch { /* пръстът вече е вдигнат */ }
    live = { pointer: e.pointerId, color: ink, points: spot(e) };
    paintStroke(ctx, live);
  };
  canvas.onpointermove = (e) => {
    if (live?.pointer !== e.pointerId) return;
    for (const step of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) {
      const [x, y] = spot(step), from = live.points.slice(-2);
      if (Math.hypot(x - from[0], y - from[1]) < 4) continue;
      live.points.push(x, y);
      paintStroke(ctx, { color: live.color, points: [...from, x, y] });
    }
    // Много дълъг щрих продължава като нов.
    if (live.points.length > 3000) { const last = live.points.slice(-2), { pointer, color } = live; lift(); live = { pointer, color, points: last }; }
  };
  canvas.onpointerup = canvas.onpointercancel = (e) => { if (live?.pointer === e.pointerId) lift(); };

  const inks = INKS.map(([color, name], i) => el('button.ink', { type: 'button', role: 'radio', ariaLabel: name, ariaChecked: String(i === 0), style: { '--ink-color': color }, onclick: () => {
    ink = i;
    inks.forEach((b, n) => { b.ariaChecked = String(n === i); });
  } }));

  // Презареден телефон си връща вече нарисуваното.
  const restore = () => fetch('/my-drawing?id=' + id).then((r) => r.json()).then((mine) => {
    mine.forEach((x) => { strokes.push(x); paintStroke(ctx, x); });
    sent = strokes.length;
    done.disabled = !sent;
    open = true;
  }).catch(() => { if (!closed) setTimeout(restore, 700); });
  restore();

  pad = { lift, close: () => { closed = true; } };
  return el('section.drawing-pad', {},
    el('div.padtop', {}, el('h1', {}, s.me.prompt), el('span.timer', { id: 'timer', role: 'timer' })),
    canvas, el('div.inks', { role: 'radiogroup', ariaLabel: 'Цвят' }, inks), done);
}

const message = (title, text, ...more) => el('section.message', {}, el('h1', {}, title), text && el('p', {}, text), ...more);
const nextButton = (s) => el('button.big', { disabled: s.me.ready, onclick: () => send('next') }, s.me.ready ? 'Чакаме другите' : 'Напред');

const artistName = (s) => s.players.find((p) => p.id === s.drawing.artist).name;

function titleForm(s) {
  const input = el('input', { id: 'title', maxLength: 40, autocomplete: 'off', enterKeyHint: 'send' });
  return el('form.answer', { onsubmit: (e) => { e.preventDefault(); send('title', { value: input.value }); } },
    s.me.hit && el('p.lucky', { role: 'status' }, 'Улучи истинското заглавие! 4 точки за теб. Не се издавай.'),
    el('p.whose', {}, `Това нарисува ${artistName(s)}`),
    picture(s.drawing.key, `Рисунката на ${artistName(s)}`),
    el('h1', {}, s.me.hit ? 'Сега измисли фалшиво' : 'Измисли фалшиво заглавие'),
    el('label.hint', { htmlFor: 'title' }, s.me.hit ? 'Излъжи останалите.' : 'Такова, че другите да повярват, че е истинското.'),
    input, el('button.big', {}, 'Изпрати'));
}

function choices(s) {
  return el('section.answer', {}, el('p.whose', {}, `Това нарисува ${artistName(s)}`), el('h1', {}, 'Кое е истинското?'),
    el('div.stack', {}, s.choices.map((text, i) => el('button.choice', { type: 'button', disabled: i === s.me.own, onclick: () => send('pick', { value: i }) },
      text, i === s.me.own && el('small', {}, 'Това е твоето')))));
}

function view(s) {
  if (!s.me) return joinForm(s);
  const me = s.players.find((p) => p.id === s.me.id);
  if (s.phase === 'lobby') return message(`Вътре си, ${s.me.name}!`, 'Гледай общия екран. Играта се пуска от лаптопа.', el('button.plain', { onclick: () => send('leave') }, 'Излез'));
  if (s.phase === 'intro') return message('Приготви пръста', 'Правилата са на общия екран. Темата ти ще е тайна, затова не показвай телефона.', nextButton(s));
  if (s.phase === 'draw') return s.me.done ? message('Готово', 'Чакаме другите. После гледаме рисунките една по една. За твоята не пишеш нищо.') : drawingPad(s);
  if (s.phase === 'title' || s.phase === 'pick') {
    if (s.me.artist) return message('Сега е твоята рисунка', `Темата ти беше „${s.me.prompt}“. Ти не пишеш и не избираш, другите се опитват да я познаят.`);
  }
  if (s.phase === 'title') return s.me.title ? message('Изпратено', `Твоето заглавие е „${s.me.title}“. Чакаме другите.`) : titleForm(s);
  if (s.phase === 'pick') {
    if (s.me.hit) return message('Ти вече го позна', 'Гледай кого ще излъжеш.');
    return s.me.picked === null ? choices(s) : message('Избрано', `Залагаш на „${s.choices[s.me.picked]}“. Чакаме другите.`);
  }
  if (s.phase === 'reveal') {
    const won = s.reveal.points[me.id];
    // Точките излизат след разкриването на общия екран, за да не го изпревари телефонът.
    return message('Гледай екрана', null, el('p.won.late', { style: { '--d': s.reveal.choices.length * 0.9 + 1.2 + 's' } }, won ? '+' + points(won) : 'Този път нищо'), nextButton(s));
  }
  if (s.phase === 'standings') return message(points(me.score), 'Дотук. Следва нов рунд с рисуване.', nextButton(s));
  return message(points(me.score), 'Край на играта. Рисунките са на общия екран.');
}

function tick() {
  if (endsAt === null) return;
  const left = endsAt - performance.now();
  const t = $('timer');
  if (t) { t.textContent = paused ? 'пауза' : Math.max(0, Math.ceil(left / 1000)); t.classList.toggle('hurry', left < 10_000); }
  // Незавършеният щрих тръгва малко преди края, за да влезе в рисунката.
  if (pad && !paused && left < 500) pad.lift();
}
setInterval(tick, 100);

connect('?id=' + id, (s) => {
  paused = s.paused;
  endsAt = s.left === null ? null : performance.now() + s.left;
  document.body.style.setProperty('--c', s.me ? `var(--p${s.me.color})` : 'var(--tape)');
  // Който пише или рисува, не бива да бъде прекъснат от чуждо действие, затова в ключа е само неговото състояние.
  const key = JSON.stringify([s.me ? s.phase : s.phase === 'lobby', s.me && s.round, s.me && s.drawing?.key, s.me]);
  if (key !== shownKey) {
    shownKey = key;
    pad?.close();
    pad = null;
    $('error').textContent = '';
    $('main').replaceChildren(view(s));
  }
  tick();
}, (ok) => { if (!ok) $('error').textContent = 'Връзката прекъсна. Опитвам пак…'; else if ($('error').textContent.startsWith('Връзката')) $('error').textContent = ''; });
