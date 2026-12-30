const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Game } = require('./game');
const { Prompts, parse } = require('./prompts');
const { Bots, isBot } = require('./bots');
const qr = require('./qr');

const FILES = {
  '/screen': ['screen.html', 'text/html'], '/play': ['phone.html', 'text/html'],
  '/screen.js': ['screen.js', 'text/javascript'], '/phone.js': ['phone.js', 'text/javascript'],
  '/common.js': ['common.js', 'text/javascript'], '/style.css': ['style.css', 'text/css'],
};
const PUBLIC = path.join(__dirname, 'public');
const MAX_BODY = 50_000;

function lanAddress() {
  const all = Object.entries(os.networkInterfaces()).flatMap(([name, list]) => list.map((a) => ({ name, ...a })));
  const usable = all.filter((a) => a.family === 'IPv4' && !a.internal && !/^(utun|bridge|vmnet|docker|veth)/.test(a.name));
  const home = usable.find((a) => /^(192\.168|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address));
  return (home || usable[0])?.address || null;
}

const isLocal = (req) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);

async function readJson(req) {
  if (!/^application\/json/.test(req.headers['content-type'] || '')) throw new Error('Очаква се JSON.');
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > MAX_BODY) throw new Error('Твърде дълга заявка.');
  }
  return JSON.parse(body || '{}');
}

function createServer({ game, now = Date.now }) {
  const bots = new Bots(game);
  const listeners = new Map(); // връзка → id на играча, null за общия екран
  const send = (res, id) => res.write(`data: ${JSON.stringify({ ...game.view(now(), id), join: id === null ? server.joinUrl : undefined, test: bots.waiting })}\n\n`);
  const broadcast = () => { for (const [res, id] of listeners) send(res, id); };
  const online = (id) => isBot(id) || [...listeners.values()].includes(id);

  const actions = {
    join: (b) => { game.join(b.id, b.name, online); bots.joined(now()); },
    leave: (b) => game.leave(b.id),
    stroke: (b) => game.stroke(b.id, b),
    done: (b) => game.finish(b.id, now()),
    title: (b) => game.title(b.id, b.value, now()),
    pick: (b) => game.pick(b.id, b.value, now()),
    next: (b) => game.next(b.id, now()),
  };
  // Управлението на играта е само от лаптопа, на който върви.
  const hostActions = {
    start: () => game.start(now()),
    test: () => bots.open(now()),
    stopTest: () => bots.clear(),
    kick: (b) => game.kick(b.color),
    pause: () => game.togglePause(now()),
    lobby: () => { game.reset(); bots.clear(); },
  };

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const reply = (code, type, body) => { res.writeHead(code, { 'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(body); };
    const json = (code, body) => reply(code, 'application/json', JSON.stringify(body));
    if (req.method === 'POST') {
      try {
        const name = url.pathname.split('/').pop();
        const host = url.pathname.startsWith('/api/host/');
        const table = host ? hostActions : actions;
        if (!url.pathname.startsWith('/api/') || !Object.hasOwn(table, name)) return reply(404, 'text/plain', '');
        if (host && !isLocal(req)) return json(403, { error: 'Това се прави от лаптопа.' });
        const body = await readJson(req);
        if (!host && (!/^[\w-]{16,64}$/.test(body.id || '') || isBot(body.id))) throw new Error('Липсва играч.');
        table[name](body);
        // Щрихите не се показват на никого, докато се рисува.
        if (name !== 'stroke') broadcast();
        return json(200, {});
      } catch (e) {
        return json(400, { error: e.message });
      }
    }
    if (url.pathname === '/') { res.writeHead(302, { Location: isLocal(req) ? '/screen' : '/play' }); return res.end(); }
    if (url.pathname === '/qr.svg') return reply(200, 'image/svg+xml', qr.svg(server.joinUrl));
    if (url.pathname === '/drawing') {
      const strokes = game.drawing(url.searchParams.get('key'));
      return strokes ? json(200, strokes) : json(404, { error: 'Няма такава рисунка.' });
    }
    if (url.pathname === '/my-drawing') return json(200, game.ownDrawing(url.searchParams.get('id')));
    if (url.pathname === '/events') {
      const id = url.searchParams.get('id');
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
      listeners.set(res, id);
      res.on('close', () => listeners.delete(res));
      return send(res, id);
    }
    const file = FILES[url.pathname];
    if (!file) return reply(404, 'text/plain', 'Няма такава страница.');
    reply(200, file[1], fs.readFileSync(path.join(PUBLIC, file[0])));
  });

  const timer = setInterval(() => {
    const acted = bots.tick(now());
    if (game.tick(now()) || acted) broadcast();
  }, 150);
  const beat = setInterval(() => { for (const res of listeners.keys()) res.write(': \n\n'); }, 20_000);
  server.on('close', () => { clearInterval(timer); clearInterval(beat); });
  return server;
}

function main() {
  const prompts = new Prompts(parse(fs.readFileSync(path.join(__dirname, 'data', 'temi.txt'), 'utf8')));
  const server = createServer({ game: new Game({ prompts }) });
  let port = Number(process.env.PORT) || 3000;
  server.on('error', (e) => {
    if (e.code !== 'EADDRINUSE' || process.env.PORT) throw e;
    server.listen(++port);
  });
  server.on('listening', () => {
    const ip = lanAddress();
    server.joinUrl = `http://${ip || 'localhost'}:${port}`;
    console.log(`Общ екран:  http://localhost:${port}`);
    console.log(ip ? `Телефони:   ${server.joinUrl}` : 'Няма намерена мрежа. Свържи лаптопа към Wi-Fi и пусни играта отново.');
  });
  server.listen(port);
}

if (require.main === module) main();
module.exports = { createServer };
