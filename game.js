// Правилата на играта. Без мрежа и без часовник: времето идва отвън, за да се тества лесно.
const { awards } = require('./awards');

const MIN_PLAYERS = 3, MAX_PLAYERS = 8;
const SECONDS = { intro: 15, draw: 75, title: 45, pick: 30, reveal: 20, standings: 12 };
const COLORS = 6; // цветовете за рисуване
const MIN_CHOICES = 4; // под толкова заглавия играта добавя свои
const POINTS = { found: 2, oneShot: 4, artist: 1, fooled: 1 };
const LIMITS = { title: 40, strokeNumbers: 6000, drawingNumbers: 80_000 };

const roundsFor = (players) => (players <= 4 ? 3 : players <= 6 ? 2 : 1);

// Две заглавия са едно и също, ако се различават по регистър, препинателни знаци, членуване или една буква в дълъг текст.
const plain = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const bare = (s) => plain(s).split(' ').map((w) => (w.length > 4 ? w.replace(/(ът|ят|та|то|те|а|я)$/u, '') : w)).join(' ');
function oneLetterApart(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const rest = (s, skip) => s.slice(i + skip);
  return rest(a, 1) === rest(b, 1) || rest(a, 1) === rest(b, 0) || rest(a, 0) === rest(b, 1);
}
function sameTitle(a, b) {
  const [x, y] = [plain(a), plain(b)];
  return x === y || bare(a) === bare(b) || (Math.min(x.length, y.length) >= 8 && oneLetterApart(x, y));
}

// Всички заглавия излизат еднакво изписани, иначе малката буква или точката би издала истинското.
function tidy(text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim().replace(/[.\s]+$/, '');
  return t.charAt(0).toUpperCase() + t.slice(1);
}

function shuffle(list, random) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const publicId = (p) => 'p' + p.color;

class Game {
  constructor({ prompts, random = Math.random }) {
    this.source = prompts;
    this.random = random;
    this.players = [];
    this.reset();
  }

  reset() {
    this.phase = 'lobby';
    this.round = 0;
    this.rounds = 0;
    this.prompts = {}; // id на играч → темата му за рунда
    this.drawings = {}; // id на играч → щрихите му за рунда
    this.done = new Set();
    this.queue = []; // чии рисунки остават за гледане в рунда
    this.shown = 0;
    this.current = null;
    this.history = [];
    this.scores = {};
    this.ready = new Set();
    this.deadline = null;
    this.pausedLeft = null;
  }

  join(id, name, isOnline = () => true) {
    const known = this.players.find((p) => p.id === id);
    const clean = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 14);
    if (known) {
      if (clean && this.phase === 'lobby' && !this.nameTaken(clean, id)) known.name = clean;
      return known;
    }
    if (this.phase !== 'lobby') {
      // Телефон, загубил паметта си, се връща със същото име, ако старата му връзка е прекъсната.
      const lost = this.players.find((p) => p.name.toLowerCase() === clean.toLowerCase() && !isOnline(p.id));
      if (!lost) throw new Error('Играта вече е започнала.');
      this.rename(lost.id, id);
      lost.id = id;
      return lost;
    }
    if (this.players.length >= MAX_PLAYERS) throw new Error(`Местата са заети, играта е до ${MAX_PLAYERS} души.`);
    if (!clean) throw new Error('Напиши си името.');
    if (this.nameTaken(clean, id)) throw new Error('Това име вече е заето.');
    const color = [...Array(MAX_PLAYERS).keys()].find((c) => !this.players.some((p) => p.color === c));
    const player = { id, name: clean, color };
    this.players.push(player);
    return player;
  }

  // Новият телефон наследява всичко на стария по средата на рунда.
  rename(from, to) {
    for (const map of [this.prompts, this.drawings]) if (from in map) { map[to] = map[from]; delete map[from]; }
    for (const set of [this.done, this.ready]) if (set.delete(from)) set.add(to);
  }

  nameTaken(name, id) {
    return this.players.some((p) => p.id !== id && p.name.toLowerCase() === name.toLowerCase());
  }

  leave(id) {
    if (this.phase === 'lobby') this.players = this.players.filter((p) => p.id !== id);
  }

  kick(color) {
    const p = this.players.find((x) => x.color === color);
    if (p) this.leave(p.id);
  }

  start(now, rounds = roundsFor(this.players.length)) {
    if (this.phase !== 'lobby') return;
    if (this.players.length < MIN_PLAYERS) throw new Error(`Нужни са поне ${MIN_PLAYERS} играчи.`);
    this.reset();
    this.rounds = rounds;
    this.set = this.source.pickGame(this.players.length * this.rounds);
    for (const p of this.players) this.scores[publicId(p)] = 0;
    this.enter('intro', now);
  }

  enter(phase, now) {
    this.phase = phase;
    this.ready = new Set();
    this.deadline = SECONDS[phase] ? now + SECONDS[phase] * 1000 : null;
  }

  startDrawing(now) {
    this.prompts = Object.fromEntries(this.players.map((p, i) => [p.id, this.set[this.round * this.players.length + i]]));
    this.drawings = Object.fromEntries(this.players.map((p) => [p.id, []]));
    this.done = new Set();
    this.current = null;
    this.enter('draw', now);
  }

  // Всеки щрих идва отделно и с номер, за да не се губи и да не се повтаря нищо при лоша връзка.
  stroke(id, { round, n, color, points }) {
    const drawing = this.drawings[id];
    if (this.phase !== 'draw' || round !== this.round || !drawing || this.done.has(id) || n !== drawing.length) return;
    const ok = Number.isInteger(color) && color >= 0 && color < COLORS && Array.isArray(points)
      && points.length >= 2 && points.length % 2 === 0 && points.length <= LIMITS.strokeNumbers
      && points.every((v) => Number.isInteger(v) && v >= 0 && v <= 1000);
    if (!ok) throw new Error('Този щрих не се получи.');
    const size = drawing.reduce((sum, s) => sum + s.points.length, 0);
    if (size + points.length > LIMITS.drawingNumbers) throw new Error('Няма повече място в рисунката.');
    drawing.push({ color, points });
  }

  finish(id, now) {
    if (this.phase !== 'draw' || !this.drawings[id]) return;
    if (!this.drawings[id].length) throw new Error('Нарисувай нещо първо.');
    this.done.add(id);
    if (this.players.every((p) => this.done.has(p.id))) this.showFirst(now);
  }

  showFirst(now) {
    this.queue = shuffle(this.players.filter((p) => this.drawings[p.id].length), this.random);
    this.toShow = this.queue.length;
    this.shown = 0;
    this.showNext(now);
  }

  showNext(now) {
    const artist = this.queue.shift();
    if (!artist) return this.endRound(now);
    this.shown++;
    this.current = {
      key: `${this.round}-${this.shown}`, artist: publicId(artist), prompt: this.prompts[artist.id], strokes: this.drawings[artist.id],
      titles: {}, hits: [], picks: {}, choices: null, points: null,
    };
    this.enter('title', now);
  }

  endRound(now) {
    this.current = null;
    if (this.round + 1 >= this.rounds) return this.enter('final', now);
    this.enter('standings', now);
  }

  playerOf(id) { return this.players.find((p) => p.id === id); }
  // Всички освен художника на текущата рисунка.
  guessers() { return this.players.map(publicId).filter((pid) => pid !== this.current.artist); }
  // Който е улучил истинското заглавие при писането, вече не избира.
  pickers() { return this.guessers().filter((pid) => !this.current.hits.includes(pid)); }

  title(id, value, now) {
    const player = this.playerOf(id), c = this.current;
    if (this.phase !== 'title' || this.pausedLeft !== null || !player) return;
    const pid = publicId(player);
    if (pid === c.artist || c.titles[pid]) return;
    const text = tidy(String(value || '').slice(0, LIMITS.title));
    if (!plain(text)) throw new Error('Напиши заглавие.');
    if (sameTitle(text, c.prompt.title) || sameTitle(text, c.prompt.draw)) {
      if (c.hits.includes(pid)) throw new Error('Това е истинското. Сега измисли фалшиво.');
      c.hits.push(pid);
      return;
    }
    if (Object.values(c.titles).some((t) => sameTitle(t, text))) throw new Error('Някой вече го измисли. Напиши друго.');
    c.titles[pid] = text;
    if (this.guessers().every((g) => c.titles[g])) this.openPick(now);
  }

  openPick(now) {
    const c = this.current;
    const choices = [{ text: tidy(c.prompt.title), by: 'real' }, ...Object.entries(c.titles).map(([by, text]) => ({ text, by }))];
    const taken = choices.map((x) => x.text);
    for (const text of this.source.decoys(taken, Math.max(0, MIN_CHOICES - choices.length), sameTitle)) choices.push({ text: tidy(text), by: 'game' });
    c.choices = shuffle(choices, this.random);
    if (!this.pickers().length) return this.reveal(now);
    this.enter('pick', now);
  }

  pick(id, index, now) {
    const player = this.playerOf(id), c = this.current;
    if (this.phase !== 'pick' || this.pausedLeft !== null || !player) return;
    const pid = publicId(player);
    if (!this.pickers().includes(pid) || pid in c.picks) return;
    const choice = Number.isInteger(index) && c.choices[index];
    if (!choice) throw new Error('Избери едно от заглавията.');
    if (choice.by === pid) throw new Error('Това е твоето заглавие.');
    c.picks[pid] = index;
    if (this.pickers().every((p) => p in c.picks)) this.reveal(now);
  }

  reveal(now) {
    const c = this.current;
    const points = Object.fromEntries(this.players.map((p) => [publicId(p), 0]));
    for (const pid of c.hits) { points[pid] += POINTS.oneShot; points[c.artist] += POINTS.artist; }
    for (const [pid, index] of Object.entries(c.picks)) {
      const { by } = c.choices[index];
      if (by === 'real') { points[pid] += POINTS.found; points[c.artist] += POINTS.artist; } else if (by !== 'game') points[by] += POINTS.fooled;
    }
    c.points = points;
    for (const pid in points) this.scores[pid] += points[pid];
    this.history.push(c);
    this.enter('reveal', now);
  }

  // „Напред“ минава веднага щом всички са го натиснали.
  next(id, now) {
    if (!['intro', 'reveal', 'standings'].includes(this.phase) || !this.playerOf(id) || this.pausedLeft !== null) return;
    this.ready.add(id);
    if (this.players.every((p) => this.ready.has(p.id))) this.advance(now);
  }

  advance(now) {
    if (this.phase === 'intro') return this.startDrawing(now);
    if (this.phase === 'draw') return this.showFirst(now);
    if (this.phase === 'title') return this.openPick(now);
    if (this.phase === 'pick') return this.reveal(now);
    if (this.phase === 'reveal') return this.showNext(now);
    if (this.phase === 'standings') { this.round++; return this.startDrawing(now); }
  }

  tick(now) {
    if (this.pausedLeft !== null || this.deadline === null || now < this.deadline) return false;
    this.advance(now);
    return true;
  }

  togglePause(now) {
    if (this.pausedLeft !== null) {
      this.deadline = now + this.pausedLeft;
      this.pausedLeft = null;
    } else if (this.deadline !== null) {
      this.pausedLeft = Math.max(0, this.deadline - now);
      this.deadline = null;
    }
  }

  // Рисунка се дава само ако вече е излязла на общия екран.
  drawing(key) {
    return [this.current, ...this.history].find((c) => c && c.key === key)?.strokes || null;
  }

  // За телефон, който се е презаредил, докато рисува.
  ownDrawing(id) {
    return this.phase === 'draw' ? this.drawings[id] || [] : [];
  }

  hasActed(p) {
    const pid = publicId(p), c = this.current;
    if (this.phase === 'draw') return this.done.has(p.id);
    if (this.phase === 'title') return Boolean(c.titles[pid]);
    if (this.phase === 'pick') return pid in c.picks || c.hits.includes(pid);
    return false;
  }

  // Какво вижда браузърът. Чуждите теми, истинското заглавие и авторите излизат чак при разкриването.
  view(now, id) {
    const c = this.current, me = id ? this.playerOf(id) : null, open = this.phase === 'reveal';
    const v = {
      phase: this.phase, round: this.round, rounds: this.rounds, minPlayers: MIN_PLAYERS, maxPlayers: MAX_PLAYERS,
      paused: this.pausedLeft !== null,
      left: this.pausedLeft ?? (this.deadline === null ? null : Math.max(0, this.deadline - now)),
      players: this.players.map((p) => ({
        id: publicId(p), name: p.name, color: p.color, score: this.scores[publicId(p)] || 0,
        acted: this.hasActed(p), artist: c?.artist === publicId(p),
      })),
    };
    if (c) {
      v.drawing = { key: c.key, artist: c.artist, number: this.shown, total: this.toShow };
      if (this.phase === 'pick') v.choices = c.choices.map((x) => x.text);
      if (open) v.reveal = { choices: c.choices, picks: c.picks, hits: c.hits, points: c.points };
    }
    if (this.phase === 'final') {
      v.awards = awards(v.players, this.history);
      v.gallery = this.history.map((h) => ({ key: h.key, artist: h.artist, title: tidy(h.prompt.title), best: bestFake(h) }));
    }
    if (me) {
      const pid = publicId(me);
      v.me = { id: pid, name: me.name, color: me.color, ready: this.ready.has(id) };
      if (this.phase === 'draw') Object.assign(v.me, { prompt: tidy(this.prompts[id]?.draw), done: this.done.has(id) });
      if (c) Object.assign(v.me, { artist: c.artist === pid, hit: c.hits.includes(pid), title: c.titles[pid] || null });
      if (c?.artist === pid) v.me.prompt = tidy(c.prompt.draw);
      if (this.phase === 'pick') Object.assign(v.me, { own: c.choices.findIndex((x) => x.by === pid), picked: c.picks[pid] ?? null });
    }
    return v;
  }
}

// Фалшивото заглавие, на което са повярвали най-много хора.
function bestFake(h) {
  const fooled = h.choices.map((x, i) => (['real', 'game'].includes(x.by) ? 0 : Object.values(h.picks).filter((p) => p === i).length));
  const most = Math.max(...fooled);
  return most > 0 ? h.choices[fooled.indexOf(most)].text : null;
}

module.exports = { Game, roundsFor, sameTitle, shuffle, SECONDS };
