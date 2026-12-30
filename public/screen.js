import { el, post, connect, points, picture } from '/common.js';

const $ = (id) => document.getElementById(id);
const STEP = 0.9; // секунди между две разкривания
let state, shownKey, endsAt = null, lastBeep, audio, showGallery = false;

const host = (path, body) => post('host/' + path, body).catch((e) => { const n = $('note'); if (n) n.textContent = e.message; });

function beep(freq, at = 0, length = 0.12, volume = 0.12) {
  if (!audio) return;
  const osc = audio.createOscillator(), gain = audio.createGain(), t = audio.currentTime + at;
  osc.type = 'triangle';
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(volume, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + length);
  osc.connect(gain).connect(audio.destination);
  osc.start(t); osc.stop(t + length);
}

const color = (p) => ({ '--c': `var(--p${p.color})` });
const by = (s, id) => s.players.find((p) => p.id === id);
const chip = (p) => el('b.chip', { style: color(p) }, p.name);

// Телефон в отделен прозорец на лаптопа, за да не трябва истински.
const openPhone = () => window.open('/play', 'phone', 'width=400,height=780');

function testing() {
  return [el('p.rule', {}, 'Напиши си името в прозореца с телефона или сканирай кода. Играта тръгва сама.'),
    el('div.row', {}, el('button.toggle', { onclick: openPhone }, 'Отвори телефона тук'), el('button.plain', { onclick: () => host('stopTest') }, 'Откажи теста'))];
}

function lobby(s) {
  const seats = Array.from({ length: s.maxPlayers }, (_, i) => {
    const p = s.players[i];
    if (!p) return el('li.seat.empty', {}, 'свободно място');
    return el('li.seat', { style: color(p) }, p.name, el('button.plain', { onclick: () => host('kick', { color: p.color }), title: 'Махни ' + p.name, ariaLabel: 'Махни ' + p.name }, '×'));
  });
  const missing = s.minPlayers - s.players.length;
  return el('section.lobby', {},
    el('div.invite', {},
      el('img', { src: '/qr.svg', alt: 'QR код за включване' }),
      el('p', {}, 'Сканирайте с телефона или отворете'),
      el('p.address', {}, (s.join || '').replace('http://', '')),
      el('p.small', {}, 'Телефонът трябва да е в същия Wi-Fi.')),
    el('div.party', {},
      el('h1', {}, 'Кой ще рисува?'),
      el('ul.seats', {}, seats),
      s.test ? testing() : [el('button.start', { disabled: missing > 0, onclick: () => { audio ||= new AudioContext(); host('start'); } },
        missing > 0 ? (missing === 1 ? 'Чакаме още един играч' : `Чакаме още ${missing} играчи`) : 'Започни играта'),
      el('button.toggle', { onclick: () => { audio ||= new AudioContext(); if (!s.players.length) openPhone(); host('test'); } }, 'Тест: играй сам с роботи')],
      el('p.note', { id: 'note', role: 'status' })));
}

function intro() {
  return el('section.intro', {}, el('h1', {}, 'Нарисувай нещо'),
    el('p.rule', {}, 'Всеки рисува тайната си тема на телефона.'),
    el('p.rule', {}, 'После за всяка рисунка измисляте фалшиви заглавия и търсите истинското.'),
    el('p.rule', {}, 'Познаеш ли, взимаш 2 точки, а художникът 1. Излъжеш ли някого, взимаш 1. Напишеш ли истинското заглавие веднага, взимаш 4.'));
}

function draw(s) {
  return el('section.intro', {}, s.rounds > 1 && el('p.roundno', {}, `Рунд ${s.round + 1} от ${s.rounds}`),
    el('h1', {}, 'Рисувайте!'), el('p.rule', {}, 'Темата е на телефона ти. Няма гума, така че смело.'));
}

const stage = (s, ...side) => el('section.stage', {}, picture(s.drawing.key, 'Рисунката на ' + by(s, s.drawing.artist).name), el('div.stage-text', {}, ...side));

function title(s) {
  return stage(s, el('p.roundno', {}, `Рисува ${by(s, s.drawing.artist).name}`), el('h1', {}, 'Какво е това?'),
    el('p.rule', {}, `Всички освен ${by(s, s.drawing.artist).name} пишат фалшиво заглавие на телефона си.`));
}

function pick(s) {
  return stage(s, el('h1.smaller', {}, 'Кое е истинското заглавие?'), el('ul.choices', {}, s.choices.map((t) => el('li', {}, t))));
}

function reveal(s) {
  const { choices, picks, hits } = s.reveal;
  const list = choices.map((c, i) => ({ ...c, voters: s.players.filter((p) => picks[p.id] === i) }));
  // Първо лъжите, от най-слабата към най-успешната, и накрая истината.
  const lies = list.filter((c) => c.by !== 'real').sort((a, b) => a.voters.length - b.voters.length);
  const rows = [...lies, list.find((c) => c.by === 'real')];
  rows.forEach((_, i) => { if (i < rows.length - 1) beep(330 + i * 60, 0.3 + i * STEP); });
  const end = 0.3 + (rows.length - 1) * STEP;
  beep(660, end, 0.5); beep(880, end + 0.12, 0.6);
  return stage(s,
    el(rows.length > 6 ? 'ul.choices.reveals.many' : 'ul.choices.reveals', {}, rows.map((c, i) => el(c.by === 'real' ? 'li.real' : 'li', { style: { '--d': 0.3 + i * STEP + 's' } },
      el('span', {}, c.text, el('span.by', {}, c.by === 'real' ? 'истинското заглавие' : c.by === 'game' ? 'измисли го играта' : 'измисли го ' + by(s, c.by).name)),
      el('span.voters', {}, c.voters.map(chip))))),
    hits.length > 0 && el('p.oneshot', { style: { '--d': end + 0.5 + 's' } }, `От първия път: ${hits.map((h) => by(s, h).name).join(', ')}`));
}

function gallery(s) {
  return el('section.gallery', {},
    el('div.row', {}, el('button.toggle', { onclick: () => { showGallery = false; render(state); } }, 'Към класирането'), el('button.start', { onclick: () => host('lobby') }, 'Нова игра')),
    el('ul.frames', { style: { '--cols': Math.max(4, Math.ceil(s.gallery.length / 2)) } }, s.gallery.map((g) => {
      const artist = by(s, g.artist);
      return el('li', { style: color(artist) }, picture(g.key, g.title), el('strong', {}, g.title), el('span', {}, 'Рисува ' + artist.name),
        g.best && el('small', {}, `Някой повярва, че е „${g.best}“`));
    })));
}

function board(s) {
  const final = s.phase === 'final';
  if (final && showGallery) return gallery(s);
  const rows = [...s.players].sort((a, b) => b.score - a.score);
  const top = Math.max(1, rows[0].score);
  const winners = rows.filter((r) => r.score === rows[0].score);
  if (final) [523, 659, 784, 1047].forEach((f, i) => beep(f, i * 0.16, 0.5));
  return el('section.board', {},
    el('h1', {}, !final ? 'Дотук' : winners.length > 1 ? 'Равенство!' : `Печели ${rows[0].name}!`),
    el('ol', {}, rows.map((r, i) => el('li', { style: { ...color(r), '--len': r.score / top, '--d': i * 0.12 + 's' } },
      el('span.name', {}, r.name), el('span.bar'), el('strong', {}, points(r.score))))),
    final && s.awards.length > 0 && el('ul.awards', {}, s.awards.map((a) => el('li', {}, el('strong', {}, a.title), ' ', a.name, el('small', {}, a.why)))),
    final && el('div.row', {},
      s.gallery.length > 0 && el('button.start', { onclick: () => { showGallery = true; render(state); } }, 'Виж рисунките'),
      el('button.toggle', { onclick: () => host('lobby') }, 'Нова игра')));
}

const VIEWS = { lobby, intro, draw, title, pick, reveal, standings: board, final: board };
const WAITING = { draw: 'рисува', title: 'измисля', pick: 'избира' };

function render(s) {
  state = s;
  endsAt = s.left === null || s.paused ? null : performance.now() + s.left;
  if (s.phase !== 'final') showGallery = false;
  // Средата се прерисува само при нова сцена, иначе всяко натискане по телефоните би пускало анимациите отначало.
  const key = s.phase === 'lobby' ? JSON.stringify([s.players, s.test]) : [s.phase, s.round, s.drawing?.key, showGallery].join();
  if (key !== shownKey) {
    shownKey = key;
    lastBeep = null;
    if (['draw', 'title', 'pick'].includes(s.phase)) beep(520, 0, 0.25);
    $('main').replaceChildren(VIEWS[s.phase](s));
  }
  $('top').replaceChildren(...(['lobby', 'final'].includes(s.phase) ? [] : [
    el('span.where', {}, s.drawing ? `Рисунка ${s.drawing.number} от ${s.drawing.total}${s.rounds > 1 ? `, рунд ${s.round + 1} от ${s.rounds}` : ''}` : ''),
    el('span.timer', { id: 'timer', role: 'timer' }),
    el('button.plain', { onclick: () => host('pause') }, s.paused ? 'Продължи' : 'Пауза')]));
  const playing = ['draw', 'title', 'pick', 'reveal'].includes(s.phase);
  // Още непоказаните точки не бива да личат преди края на разкриването.
  const late = s.reveal && s.reveal.choices.length * STEP + 0.6 + 's';
  if (!playing || shownSides !== sidesKey(s)) {
    shownSides = playing ? sidesKey(s) : null;
    $('sides').replaceChildren(...(playing ? s.players.map((p) => {
      const won = s.reveal?.points[p.id];
      return el(p.acted && !s.reveal ? 'div.side.done' : 'div.side', { style: { ...color(p), '--d': late || '0s' } },
        el('span.name', {}, p.name), el('strong', {}, p.score - (won || 0)),
        s.reveal ? el(won ? 'span.status.won' : 'span.status', {}, won ? '+' + won : '') : el('span.status', {}, p.artist ? 'художник' : p.acted ? 'готово' : WAITING[s.phase]));
    }) : []));
  }
  clock();
}
// Лентата с играчите има анимация, затова и тя се прерисува само при промяна.
let shownSides = null;
const sidesKey = (s) => JSON.stringify([s.phase, s.drawing?.key, s.players]);

function clock() {
  const t = $('timer');
  if (!t || !state) return;
  if (state.paused) { t.textContent = 'пауза'; return; }
  const left = endsAt === null ? 0 : Math.max(0, Math.ceil((endsAt - performance.now()) / 1000));
  t.textContent = left;
  const hurry = ['draw', 'title', 'pick'].includes(state.phase) && left <= 5;
  t.classList.toggle('hurry', hurry);
  if (hurry && left > 0 && left !== lastBeep) { lastBeep = left; beep(240, 0, 0.08); }
}

setInterval(clock, 200);
connect('', render, (ok) => { $('offline').hidden = ok; });
