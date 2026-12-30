const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Game, roundsFor, sameTitle, SECONDS } = require('../game');
const { Prompts, parse } = require('../prompts');

const LIST = parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'temi.txt'), 'utf8'));
const id = (i) => 'player-secret-id-' + i;
const make = (n) => {
  const g = new Game({ prompts: new Prompts(LIST) });
  for (let i = 0; i < n; i++) g.join(id(i), 'Играч' + i);
  return g;
};
const line = (g, i, now = 0) => g.stroke(id(i), { round: g.round, n: g.drawings[id(i)].length, color: 0, points: [1, 2, 300, 400] });
// Стига до писането на заглавия за първата рисунка.
const toTitles = (n) => {
  const g = make(n);
  g.start(0); g.advance(0);
  for (let i = 0; i < n; i++) { line(g, i); g.finish(id(i), 0); }
  return g;
};
const artistOf = (g) => g.players.findIndex((p) => 'p' + p.color === g.current.artist);
const others = (g) => g.players.map((_, i) => i).filter((i) => i !== artistOf(g));
const WORDS = ['синя лампа', 'тих океан', 'стар влак', 'нова шапка', 'голям нос', 'бърз юмрук', 'лош сън'];
const indexOf = (g, by) => g.current.choices.findIndex((c) => c.by === by);

test('рисунките на човек зависят от броя играчи', () => {
  assert.deepEqual([3, 4, 5, 6, 7, 8].map(roundsFor), [3, 3, 2, 2, 1, 1]);
});
test('от 3 до 8 играчи', () => {
  assert.throws(() => make(2).start(0), /поне 3/);
  assert.throws(() => make(8).join(id(9), 'Девети'), /до 8/);
});
test('времената са 75, 45 и 30 секунди', () => {
  assert.deepEqual([SECONDS.draw, SECONDS.title, SECONDS.pick], [75, 45, 30]);
});
test('всеки вижда само своята тема, а темите не се повтарят', () => {
  const g = make(8);
  g.start(0); g.advance(0);
  const seen = g.players.map((p) => g.view(0, p.id).me.prompt);
  assert.equal(new Set(seen).size, 8);
  for (const p of g.players) {
    const text = JSON.stringify(g.view(0, p.id));
    assert.equal(seen.filter((t) => text.includes(JSON.stringify(t))).length, 1);
  }
  assert.ok(!seen.some((t) => JSON.stringify(g.view(0, null)).includes(t)));
});
test('щрих се приема веднъж и само по ред', () => {
  const g = make(3);
  g.start(0); g.advance(0);
  const s = { round: 0, n: 0, color: 2, points: [0, 0, 10, 10] };
  g.stroke(id(0), s); g.stroke(id(0), s); g.stroke(id(0), { ...s, n: 5 }); g.stroke(id(0), { ...s, n: 1, round: 7 });
  assert.equal(g.drawings[id(0)].length, 1);
  for (const bad of [{ color: 6 }, { color: 1.5 }, { points: [1] }, { points: [1, 2000] }, { points: 'x' }]) assert.throws(() => g.stroke(id(0), { ...s, n: 1, ...bad }));
});
test('точки: познал 2, художник 1 за всеки познал, излъгал 1 за всеки излъган', () => {
  const g = toTitles(4);
  const [a, b, c] = others(g), artist = 'p' + artistOf(g);
  [a, b, c].forEach((i, n) => g.title(id(i), WORDS[n], 0));
  assert.equal(g.phase, 'pick');
  g.pick(id(a), indexOf(g, 'real'), 0);
  g.pick(id(b), indexOf(g, 'p' + a), 0);
  g.pick(id(c), indexOf(g, 'p' + a), 0);
  assert.equal(g.phase, 'reveal');
  assert.deepEqual(g.current.points, { [artist]: 1, ['p' + a]: 4, ['p' + b]: 0, ['p' + c]: 0 });
});
test('улучил истинското при писането: 4 точки, пише фалшиво и не избира', () => {
  const g = toTitles(3);
  const [a, b] = others(g), artist = 'p' + artistOf(g);
  g.title(id(a), ' ' + g.current.prompt.title.toUpperCase() + '! ', 0);
  assert.equal(g.view(0, id(a)).me.hit, true);
  for (const x of [null, id(b)]) assert.ok(!/"hit":true|"hits"/.test(JSON.stringify(g.view(0, x))));
  assert.throws(() => g.title(id(a), g.current.prompt.title, 0), /фалшиво/);
  g.title(id(a), WORDS[0], 0); g.title(id(b), WORDS[1], 0);
  g.pick(id(a), indexOf(g, 'real'), 0);
  assert.equal(g.phase, 'pick');
  g.pick(id(b), indexOf(g, 'p' + a), 0);
  assert.deepEqual(g.current.points, { [artist]: 1, ['p' + a]: 5, ['p' + b]: 0 });
});
test('художникът не пише и не избира, а своето заглавие не се избира', () => {
  const g = toTitles(3);
  const [a, b] = others(g);
  g.title(id(artistOf(g)), 'хитруша', 0);
  assert.deepEqual(g.current.titles, {});
  g.title(id(a), WORDS[0], 0);
  assert.throws(() => g.title(id(b), 'Синя лампа.', 0), /вече/);
  g.title(id(b), WORDS[1], 0);
  g.pick(id(artistOf(g)), 0, 0);
  assert.deepEqual(g.current.picks, {});
  assert.throws(() => g.pick(id(a), indexOf(g, 'p' + a), 0), /твоето/);
  assert.throws(() => g.pick(id(a), 99, 0), /едно/);
});
test('при малко заглавия играта добавя свои и те не носят точки', () => {
  const g = toTitles(3);
  const [a, b] = others(g);
  g.advance(0);
  assert.equal(g.current.choices.length, 4);
  const fake = indexOf(g, 'game');
  g.pick(id(a), fake, 0); g.pick(id(b), fake, 0);
  assert.deepEqual(Object.values(g.current.points), [0, 0, 0]);
});
test('преди разкриването не личи кое е истинското и кой какво е писал', () => {
  const g = toTitles(5);
  others(g).forEach((i, n) => g.title(id(i), WORDS[n], 0));
  for (const x of [null, ...g.players.map((p) => p.id)]) {
    const v = g.view(0, x);
    assert.ok(v.choices.every((c) => typeof c === 'string'));
    assert.ok(!v.reveal && !JSON.stringify(v).includes('"by"') && !JSON.stringify(v).includes('secret'));
  }
});
test('цялата игра само с часовника, с празни рисунки и до финала', () => {
  for (const n of [3, 5, 8]) {
    const g = make(n);
    let now = 0;
    g.start(now);
    for (let i = 0; i < 500 && g.phase !== 'final'; i++) {
      if (g.phase === 'draw') for (let p = 1; p < n; p++) if (!g.drawings[id(p)].length) line(g, p);
      now += 80_000;
      g.tick(now);
    }
    assert.equal(g.phase, 'final');
    assert.equal(g.history.length, (n - 1) * roundsFor(n));
    assert.equal(g.view(now, null).gallery.length, g.history.length);
  }
});
test('никой не е рисувал: рундът се прескача', () => {
  const g = make(7);
  g.start(0); g.advance(0); g.advance(0);
  assert.equal(g.phase, 'final');
  assert.deepEqual(g.view(0, null).awards, []);
});
test('рисунка се дава само след като излезе на екрана', () => {
  const g = toTitles(3);
  assert.equal(g.drawing('0-1').length, 1);
  assert.equal(g.drawing('0-2'), null);
});
test('загубен телефон се връща със същото име и пази рисунката си', () => {
  const g = make(3);
  g.start(0); g.advance(0); line(g, 1);
  assert.throws(() => g.join('new-phone-id-000000', 'Играч1', () => true), /започнала/);
  g.join('new-phone-id-000000', 'играч1', () => false);
  assert.equal(g.ownDrawing('new-phone-id-000000').length, 1);
  assert.ok(g.view(0, 'new-phone-id-000000').me.prompt);
});
test('пауза спира часовника', () => {
  const g = make(3);
  g.start(0); g.togglePause(5000);
  assert.equal(g.tick(999_999), false);
  g.togglePause(1_000_000);
  assert.equal(g.tick(1_000_000 + (SECONDS.intro - 5) * 1000), true);
});
test('истинското заглавие не личи по изписването', () => {
  const g = toTitles(3);
  others(g).forEach((i, n) => g.title(id(i), ['синя лампа.', 'Тих океан'][n], 0));
  assert.ok(g.view(0, null).choices.every((t) => t[0] === t[0].toUpperCase() && !t.endsWith('.')));
});
test('еднакви заглавия', () => {
  assert.ok(sameTitle('Бабата на скейтборда!', 'баба на скейтборд'));
  assert.ok(sameTitle('баба на скейборд', 'баба на скейтборд'));
  assert.ok(!sameTitle('дядо на скейтборд', 'баба на скейтборд'));
  assert.ok(!sameTitle('кон', 'кос'));
});
test('темите са без повторения и стигат за няколко игри', () => {
  const titles = LIST.map((p) => p.title);
  for (let i = 0; i < titles.length; i++) for (let j = 0; j < i; j++) assert.ok(!sameTitle(titles[i], titles[j]), `${titles[i]} / ${titles[j]}`);
  const p = new Prompts(LIST);
  const first = p.pickGame(12), second = p.pickGame(12);
  assert.ok(!first.some((x) => second.includes(x)));
  assert.equal(first.filter((x) => x.room).length, 2);
  for (let i = 0; i < 40; i++) assert.equal(p.pickGame(12).length, 12);
});

const { Bots } = require('../bots');
test('тест: един човек играе цяла кратка игра с роботи', () => {
  const g = make(0), bots = new Bots(g);
  let now = 0;
  bots.open(now);
  assert.equal(g.phase, 'lobby');
  g.join(id(0), 'Сам'); bots.joined(now);
  assert.equal(g.players.length, 4);
  for (; now < 900_000 && g.phase !== 'final'; now += 150) {
    bots.tick(now); g.tick(now);
    if (g.phase === 'draw' && !g.drawings[id(0)].length) line(g, 0);
  }
  assert.equal(g.phase, 'final');
  assert.equal(g.history.length, 4);
  assert.ok(g.history.every((h) => Object.keys(h.titles).filter((p) => p !== 'p0').length >= 2));
  g.reset(); bots.clear();
  assert.deepEqual(g.players.map((p) => p.name), ['Сам']);
});
test('отказан тест не оставя роботи и не пуска играта', () => {
  const g = make(0), bots = new Bots(g);
  bots.open(0); bots.clear();
  g.join(id(0), 'Сам'); bots.joined(0);
  assert.deepEqual([g.phase, g.players.length], ['lobby', 1]);
});

test('рисуващият вижда само своята тема и не се чака от него нищо', () => {
  const g = toTitles(3), a = artistOf(g);
  const v = g.view(0, id(a)).me;
  assert.equal(v.artist, true);
  assert.equal(v.prompt.toLowerCase(), g.current.prompt.draw.toLowerCase());
  assert.ok(others(g).every((i) => !g.view(0, id(i)).me.prompt));
  others(g).forEach((i, n) => g.title(id(i), WORDS[n], 0));
  assert.equal(g.phase, 'pick');
  others(g).forEach((i) => g.pick(id(i), indexOf(g, 'real'), 0));
  assert.equal(g.phase, 'reveal');
});
