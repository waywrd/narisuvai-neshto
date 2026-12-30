// Роботите играят в теста, за да може човек да пробва играта сам.
// Действат през същите правила като хората и не знаят истинското заглавие.
const NAMES = ['Робот Ели', 'Робот Жоро', 'Робот Мими'];
const TABLE = NAMES.length + 1; // толкова души играят в теста
const isBot = (id) => id.startsWith('robot-');

const circle = (x, y, r) => Array.from({ length: 25 }, (_, i) => [x + r * Math.cos(i * Math.PI / 12), y + r * Math.sin(i * Math.PI / 12)]).flat();
// Драсканиците са около средата на квадрат 400 на 400.
const DOODLES = [
  [circle(200, 90, 60), [200, 150, 200, 280], [110, 200, 290, 200], [200, 280, 130, 390], [200, 280, 270, 390], [175, 105, 200, 120, 225, 105]],
  [[60, 180, 60, 380, 340, 380, 340, 180, 60, 180, 200, 50, 340, 180], [160, 380, 160, 270, 230, 270, 230, 380]],
  [circle(200, 220, 110), [110, 150, 100, 50, 170, 115], [290, 150, 300, 50, 230, 115], circle(160, 200, 10), circle(240, 200, 10), [160, 265, 200, 285, 240, 265], [240, 240, 370, 220], [160, 240, 30, 220]],
  [circle(200, 200, 80), [200, 90, 200, 30], [200, 310, 200, 370], [90, 200, 30, 200], [310, 200, 370, 200], [275, 125, 320, 80], [125, 125, 80, 80], [275, 275, 320, 320], [125, 275, 80, 320]],
  [circle(180, 200, 100), [275, 200, 370, 120, 370, 280, 275, 200], circle(130, 170, 10), [90, 230, 130, 245]],
  [[40, 280, 40, 200, 120, 200, 160, 120, 270, 120, 310, 200, 370, 200, 370, 280, 40, 280], circle(110, 300, 38), circle(300, 300, 38)],
];

class Bots {
  constructor(game, random = Math.random) {
    this.game = game;
    this.random = random;
    this.waiting = false; // тестът е пуснат, но човекът още не е влязъл
    this.key = null;
    this.due = {};
  }

  get ids() { return this.game.players.map((p) => p.id).filter(isBot); }

  // Един бутон: ако човекът вече е вътре, играта тръгва веднага, иначе щом влезе.
  open(now) {
    if (this.game.phase !== 'lobby') return;
    this.waiting = true;
    this.joined(now);
  }

  joined(now) {
    if (!this.waiting || this.game.phase !== 'lobby' || !this.game.players.length) return;
    this.waiting = false;
    try {
      for (let i = 0; this.game.players.length < TABLE; i++) this.game.join(`robot-000000000${i}`, NAMES[i]);
      this.game.start(now, 1);
    } catch (e) {
      this.clear();
      throw e;
    }
  }

  clear() {
    this.waiting = false;
    if (this.game.phase === 'lobby') this.ids.forEach((id) => this.game.leave(id));
  }

  tick(now) {
    const g = this.game, ids = this.ids;
    if (!ids.length || g.phase === 'lobby' || g.pausedLeft !== null) return false;
    const key = [g.phase, g.round, g.shown].join();
    if (key !== this.key) {
      this.key = key;
      this.due = Object.fromEntries(ids.map((id) => [id, now + 2000 + this.random() * 4000]));
    }
    let acted = false;
    for (const id of ids) {
      if (this.key !== [g.phase, g.round, g.shown].join()) break;
      if (now < (this.due[id] ?? Infinity)) continue;
      delete this.due[id];
      try { this.act(id, now); } catch { this.due[id] = now + 500; } // например заето заглавие
      acted = true;
    }
    return acted;
  }

  act(id, now) {
    const g = this.game;
    if (g.phase === 'draw') { this.draw(id); return g.finish(id, now); }
    if (g.phase === 'title') return g.title(id, g.source.decoys([], 1, () => false)[0], now);
    if (g.phase === 'pick') {
      const own = g.view(now, id).me.own;
      const free = g.current.choices.map((_, i) => i).filter((i) => i !== own);
      return g.pick(id, free[Math.floor(this.random() * free.length)], now);
    }
    g.next(id, now);
  }

  draw(id) {
    const g = this.game, any = (n) => Math.floor(this.random() * n);
    for (const [x, y] of [[60, 80], [520, 480]]) {
      const color = any(6);
      for (const points of DOODLES[any(DOODLES.length)]) {
        g.stroke(id, { round: g.round, n: g.drawings[id].length, color, points: points.map((v, i) => Math.round(v + (i % 2 ? y : x))) });
      }
    }
  }
}

module.exports = { Bots, isBot };
