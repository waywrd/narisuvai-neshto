// Шеговити награди на финала.
//
// players: [{ id, name }]
// history: по един запис на рисунка: { artist, choices: [{ text, by }], picks: { [id]: индекс }, hits: [id] }
// Връща:   [{ title, name, why }]; празен списък значи без награди.

const sum = (list, f) => list.reduce((n, x) => n + f(x), 0);
const votesFor = (h, test) => Object.values(h.picks).filter((i) => test(h.choices[i])).length;
const pickOf = (h, id) => (id in h.picks ? h.choices[h.picks[id]].by : null);
const found = (h) => votesFor(h, (c) => c.by === 'real') + h.hits.length;

const AWARDS = [
  { title: 'Най-голям лъжец', min: 1, score: (id, hs) => sum(hs, (h) => votesFor(h, (c) => c.by === id)), why: (n) => `излъгани: ${n}` },
  { title: 'Детектив', min: 2, score: (id, hs) => sum(hs, (h) => Number(pickOf(h, id) === 'real')), why: (n) => `намерени истински заглавия: ${n}` },
  { title: 'Ясновидец', min: 1, score: (id, hs) => sum(hs, (h) => Number(h.hits.includes(id))), why: (n) => `улучени от първия път: ${n}` },
  { title: 'Пикасо', min: 1, score: (id, hs) => sum(hs.filter((h) => h.artist === id), found), why: (n) => `познати рисунки: ${n}` },
  { title: 'Неразбран гений', min: 1, score: (id, hs) => hs.filter((h) => h.artist === id && !found(h)).length, why: (n) => `рисунки, които никой не позна: ${n}` },
  { title: 'Вярва на всичко', min: 2, score: (id, hs) => sum(hs, (h) => Number(![null, 'real'].includes(pickOf(h, id)))), why: (n) => `пъти излъган: ${n}` },
];

function awards(players, history) {
  return AWARDS.flatMap(({ title, min, score, why }) => {
    const scores = players.map((p) => score(p.id, history));
    const best = Math.max(...scores);
    const winners = players.filter((_, i) => scores[i] === best);
    // Равните си делят наградата, но ако всички са равни, тя не отличава никого.
    if (best < min || winners.length === players.length) return [];
    return [{ title, name: winners.map((p) => p.name).join(', '), why: why(best) }];
  });
}

module.exports = { awards };
