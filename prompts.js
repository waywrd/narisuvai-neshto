// Темите идват от data/temi.txt: по една на ред, # е бележка.
// Тема от стаята има два текста, разделени с |: какво вижда художникът и какво пише при избора.
const ROOM_SHARE = 0.2;

function parse(text) {
  return text.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).map((line) => {
    const [draw, title] = line.split('|').map((x) => x.trim());
    return { draw, title: title || draw, room: Boolean(title) };
  });
}

class Prompts {
  constructor(list, random = Math.random) {
    this.list = list;
    this.random = random;
    this.used = new Set(); // помни се, докато играта е пусната
  }

  take(count, test) {
    const all = this.list.filter(test);
    let fresh = all.filter((p) => !this.used.has(p));
    if (fresh.length < count) { all.forEach((p) => this.used.delete(p)); fresh = all; }
    if (fresh.length < count) throw new Error('В списъка няма достатъчно теми.');
    const out = [];
    while (out.length < count) out.push(...fresh.splice(Math.floor(this.random() * fresh.length), 1));
    out.forEach((p) => this.used.add(p));
    return out;
  }

  // Около една пета от темите са за стаята, на случайни места.
  pickGame(count) {
    const room = Math.round(count * ROOM_SHARE);
    const mixed = [...this.take(room, (p) => p.room), ...this.take(count - room, (p) => !p.room)];
    return mixed.map((p) => [this.random(), p]).sort((a, b) => a[0] - b[0]).map(([, p]) => p);
  }

  // Заглавия от играта, когато играчите са измислили твърде малко.
  decoys(taken, count, same) {
    const free = this.list.filter((p) => !p.room && !this.used.has(p) && !taken.some((t) => same(t, p.title)));
    const out = [];
    while (out.length < count && free.length) out.push(free.splice(Math.floor(this.random() * free.length), 1)[0].title);
    return out;
  }
}

module.exports = { Prompts, parse };
