// Малък QR генератор: само версия 3, ниво M, до 42 байта. Стига за адрес в домашна мрежа.
const SIZE = 29, DATA = 44, EC = 26;
const EXP = [], LOG = [];
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; }
const mul = (a, b) => (a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0);

function errorCorrection(data) {
  let gen = [1];
  for (let i = 0; i < EC; i++) {
    const next = Array(gen.length + 1).fill(0);
    gen.forEach((c, j) => { next[j] ^= c; next[j + 1] ^= mul(c, EXP[i]); });
    gen = next;
  }
  const rem = [...data, ...Array(EC).fill(0)];
  for (let i = 0; i < data.length; i++) {
    const f = rem[i];
    gen.forEach((c, j) => { rem[i + j] ^= mul(c, f); });
  }
  return rem.slice(data.length);
}

function matrix(text) {
  const bytes = [...Buffer.from(text)];
  if (bytes.length > 42) throw new Error('Адресът е твърде дълъг за QR кода.');
  let bits = '0100' + bytes.length.toString(2).padStart(8, '0') + bytes.map((b) => b.toString(2).padStart(8, '0')).join('') + '0000';
  bits = bits.padEnd(Math.ceil(bits.length / 8) * 8, '0');
  const data = bits.match(/.{8}/g).map((b) => parseInt(b, 2)).slice(0, DATA);
  for (let i = 0; data.length < DATA; i++) data.push(i % 2 ? 0x11 : 0xec);
  const stream = [...data, ...errorCorrection(data)].map((b) => b.toString(2).padStart(8, '0')).join('');

  const m = Array.from({ length: SIZE }, () => Array(SIZE).fill(null));
  const square = (r, c, n, on) => {
    for (let y = -1; y <= n; y++) for (let x = -1; x <= n; x++) if (m[r + y]?.[c + x] !== undefined) m[r + y][c + x] = on(y, x);
  };
  const ring = (n) => (y, x) => {
    if (y < 0 || x < 0 || y >= n || x >= n) return false;
    const d = Math.min(y, x, n - 1 - y, n - 1 - x);
    return d !== 1;
  };
  for (const [r, c] of [[0, 0], [0, SIZE - 7], [SIZE - 7, 0]]) square(r, c, 7, ring(7));
  for (let y = 0; y < 5; y++) for (let x = 0; x < 5; x++) m[20 + y][20 + x] = ring(5)(y, x);
  for (let i = 8; i < SIZE - 8; i++) m[6][i] = m[i][6] = i % 2 === 0;
  // Служебните битове за ниво M и маска 0.
  const f = [...'101010000010010'].map((b) => b === '1');
  for (let i = 0; i < 15; i++) {
    if (i < 6) m[8][i] = f[i]; else if (i === 6) m[8][7] = f[i]; else if (i === 7) m[8][8] = f[i]; else if (i === 8) m[7][8] = f[i]; else m[14 - i][8] = f[i];
    if (i < 7) m[SIZE - 1 - i][8] = f[i]; else m[8][SIZE - 15 + i] = f[i];
  }
  m[SIZE - 8][8] = true;

  let k = 0;
  for (let right = SIZE - 1, up = true; right > 0; right -= 2, up = !up) {
    if (right === 6) right--;
    for (let i = 0; i < SIZE; i++) {
      const y = up ? SIZE - 1 - i : i;
      for (const x of [right, right - 1]) if (m[y][x] === null) m[y][x] = (stream[k++] === '1') !== ((y + x) % 2 === 0);
    }
  }
  return m;
}

function svg(text) {
  const path = matrix(text).flatMap((row, y) => row.map((on, x) => (on ? `M${x + 4} ${y + 4}h1v1h-1z` : ''))).join('');
  const n = SIZE + 8;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${n}v${n}H0z"/><path d="${path}"/></svg>`;
}

module.exports = { svg, matrix };
