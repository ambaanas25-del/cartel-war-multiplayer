// CARTEL WAR — Prototype Multiplayer Web
// Zero-dependency Node.js server: HTTP static + WebSocket (RFC 6455) implemented directly.
// Run: node server.js   (PORT env optional, default 8790)
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 8790;
const WORLD = { w: 1600, h: 1000 };
const BUILDINGS = [
  { x: 120, y: 110, w: 220, h: 150, label: 'BANK SAN VALLERIA', c: '#2b2f4a' },
  { x: 480, y: 90,  w: 200, h: 170, label: 'BAR SENJA',        c: '#4a2430' },
  { x: 830, y: 120, w: 260, h: 150, label: 'HOTEL MAHKOTA',    c: '#3a2f18' },
  { x: 1240,y: 100, w: 220, h: 180, label: 'PELABUHAN',        c: '#17384a' },
  { x: 160, y: 430, w: 240, h: 170, label: 'BENGKEL',          c: '#333333' },
  { x: 560, y: 450, w: 220, h: 160, label: 'PASAR MALAM',      c: '#40284a' },
  { x: 940, y: 430, w: 200, h: 190, label: 'MARKAS KARTEL',    c: '#4a1616' },
  { x: 1280,y: 460, w: 210, h: 150, label: 'STASIUN',          c: '#1f3a2a' },
  { x: 420, y: 760, w: 260, h: 140, label: 'GUDANG',           c: '#3d3423' },
  { x: 1020,y: 770, w: 280, h: 140, label: 'ARENA TARUNG',     c: '#2a1a3d' },
];
const SKINS = {
  adrian:   { label: 'Adrian — Jas Hitam', color: '#f5c542' },
  rafael:   { label: 'Don Rafael', color: '#e74c3c' },
  toro:     { label: 'El Toro', color: '#e67e22' },
  viktor:   { label: 'Viktor Black', color: '#9b59b6' },
  carlos:   { label: 'Carlos Veyra', color: '#1abc9c' },
  santiago: { label: 'Don Santiago', color: '#fd79a8' },
  polisi:   { label: 'Polisi San Valleria', color: '#3498db' },
  emas:     { label: 'Emas Mahkota', color: '#ffd700' },
};

// ---------- HTTP ----------
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ ok: true, rooms: [...rooms.entries()].map(([k,v]) => ({ room: k, players: v.players.size })) }));
  }
  const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
  const fp = path.join(__dirname, 'public', path.basename(file));
  fs.readFile(fp, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    const type = fp.endsWith('.html') ? 'text/html; charset=utf-8' : fp.endsWith('.js') ? 'text/javascript' : 'text/plain';
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
    res.end(data);
  });
});

// ---------- WebSocket framing ----------
function acceptKey(key) {
  return crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
}
function encodeFrame(str) {
  const payload = Buffer.from(str);
  const len = payload.length;
  let header;
  if (len < 126) { header = Buffer.alloc(2); header[1] = len; }
  else if (len < 65536) { header = Buffer.alloc(4); header[1] = 126; header.writeUInt16BE(len, 2); }
  else { header = Buffer.alloc(10); header[1] = 127; header.writeBigUInt64BE(BigInt(len), 2); }
  header[0] = 0x81; // FIN + text
  return Buffer.concat([header, payload]);
}
class WSConn {
  constructor(socket) {
    this.socket = socket; this.buf = Buffer.alloc(0); this.alive = true;
    this.onmessage = null; this.onclose = null;
    socket.on('data', (d) => this.feed(d));
    socket.on('close', () => this.close());
    socket.on('error', () => this.close());
  }
  feed(d) {
    this.buf = Buffer.concat([this.buf, d]);
    while (true) {
      if (this.buf.length < 2) return;
      const b0 = this.buf[0], b1 = this.buf[1];
      const opcode = b0 & 0x0f, masked = !!(b1 & 0x80);
      let len = b1 & 0x7f, off = 2;
      if (len === 126) { if (this.buf.length < off + 2) return; len = this.buf.readUInt16BE(off); off += 2; }
      else if (len === 127) { if (this.buf.length < off + 8) return; len = Number(this.buf.readBigUInt64BE(off)); off += 8; }
      let mask = null;
      if (masked) { if (this.buf.length < off + 4) return; mask = this.buf.slice(off, off + 4); off += 4; }
      if (this.buf.length < off + len) return;
      let payload = this.buf.slice(off, off + len);
      this.buf = this.buf.slice(off + len);
      if (mask) { payload = Buffer.from(payload); for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4]; }
      if (opcode === 0x8) { this.close(); return; }
      if (opcode === 0x9) { // ping -> pong
        const h = Buffer.from([0x8a, payload.length]); this.socket.write(Buffer.concat([h, payload])); continue;
      }
      if (opcode === 0x1 && this.onmessage) this.onmessage(payload.toString('utf8'));
    }
  }
  send(obj) { if (this.alive) { try { this.socket.write(encodeFrame(JSON.stringify(obj))); } catch (_) {} } }
  close() { if (!this.alive) return; this.alive = false; try { this.socket.destroy(); } catch (_) {} if (this.onclose) this.onclose(); }
}

// ---------- Game state ----------
const rooms = new Map(); // roomName -> { players: Map<id,player>, bullets: [] }
let nextId = 1;
function getRoom(name) {
  if (!rooms.has(name)) rooms.set(name, { players: new Map(), bullets: [] });
  return rooms.get(name);
}
function spawnPoint() {
  // spawn on roads (between buildings)
  const spots = [[400,340],[760,340],[1180,340],[400,680],[820,680],[1200,680],[80,560],[1520,560]];
  return spots[Math.floor(Math.random() * spots.length)];
}
function sanitize(s, max) { return String(s || '').replace(/[<>&"']/g, '').trim().slice(0, max); }

server.on('upgrade', (req, socket) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname !== '/ws' || !req.headers['sec-websocket-key']) { socket.destroy(); return; }
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
    'Sec-WebSocket-Accept: ' + acceptKey(req.headers['sec-websocket-key']) + '\r\n\r\n');
  const ws = new WSConn(socket);
  const roomName = sanitize(url.searchParams.get('room') || 'san-valleria', 24).toLowerCase() || 'san-valleria';
  const name = sanitize(url.searchParams.get('name') || 'Pemain', 16) || 'Pemain';
  const skinParam = sanitize(url.searchParams.get('skin') || 'adrian', 16).toLowerCase();
  const skin = Object.prototype.hasOwnProperty.call(SKINS, skinParam) ? skinParam : 'adrian';
  const room = getRoom(roomName);
  const [sx, sy] = spawnPoint();
  const player = {
    id: nextId++, name, x: sx, y: sy, angle: 0, hp: 100, score: 0,
    skin, color: SKINS[skin].color, pos3: null,
    input: { dx: 0, dy: 0, aim: 0, shoot: false }, lastShot: 0, ws,
  };
  room.players.set(player.id, player);
  ws.send({ type: 'welcome', id: player.id, room: roomName, skin, world: WORLD, buildings: BUILDINGS });
  broadcast(room, { type: 'chat', system: true, text: `👑 ${name} (${SKINS[skin].label}) masuk ke room ${roomName}` });
  console.log(`[+] ${name} (#${player.id}) room=${roomName} total=${room.players.size}`);

  ws.onmessage = (raw) => {
    let m; try { m = JSON.parse(raw); } catch (_) { return; }
    if (m.type === 'input') {
      player.input.dx = Math.max(-1, Math.min(1, +m.dx || 0));
      player.input.dy = Math.max(-1, Math.min(1, +m.dy || 0));
      player.input.aim = +m.aim || 0;
      player.input.shoot = !!m.shoot;
    } else if (m.type === 'pos') {
      // Posisi 3D dari client Godot (APK). Client web 2D tidak mengirim ini.
      const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, +v || 0));
      const anims = ['idle', 'walk', 'run', 'aim'];
      player.pos3 = {
        x: +clamp(m.x, -500, 500).toFixed(2), y: +clamp(m.y, -5, 80).toFixed(2),
        z: +clamp(m.z, -500, 500).toFixed(2), ry: +clamp(m.ry, -7, 7).toFixed(3),
        anim: anims.includes(m.anim) ? m.anim : 'idle',
        city: Math.max(0, Math.min(4, parseInt(m.city) || 0)),
      };
    } else if (m.type === 'chat') {
      const text = sanitize(m.text, 160);
      if (text) broadcast(room, { type: 'chat', from: player.name, color: player.color, text });
    }
  };
  ws.onclose = () => {
    room.players.delete(player.id);
    broadcast(room, { type: 'chat', system: true, text: `${name} keluar` });
    console.log(`[-] ${name} room=${roomName} total=${room.players.size}`);
    if (room.players.size === 0) rooms.delete(roomName);
  };
});
function broadcast(room, obj) { for (const p of room.players.values()) p.ws.send(obj); }

// ---------- Simulation tick (20 Hz) ----------
function collideBuildings(p) {
  for (const b of BUILDINGS) {
    const cx = Math.max(b.x, Math.min(p.x, b.x + b.w));
    const cy = Math.max(b.y, Math.min(p.y, b.y + b.h));
    const dx = p.x - cx, dy = p.y - cy, d2 = dx * dx + dy * dy, r = 16;
    if (d2 < r * r) {
      if (d2 === 0) { p.y = b.y - r; continue; }
      const d = Math.sqrt(d2); p.x = cx + dx / d * r; p.y = cy + dy / d * r;
    }
  }
}
setInterval(() => {
  const now = Date.now(), dt = 0.05;
  for (const room of rooms.values()) {
    for (const p of room.players.values()) {
      const { dx, dy, aim, shoot } = p.input;
      const mag = Math.hypot(dx, dy) || 1;
      if (dx || dy) { p.x += dx / mag * 230 * dt; p.y += dy / mag * 230 * dt; }
      p.angle = aim;
      p.x = Math.max(20, Math.min(WORLD.w - 20, p.x));
      p.y = Math.max(20, Math.min(WORLD.h - 20, p.y));
      collideBuildings(p);
      if (shoot && now - p.lastShot > 220) {
        p.lastShot = now;
        room.bullets.push({ x: p.x + Math.cos(aim) * 22, y: p.y + Math.sin(aim) * 22,
          vx: Math.cos(aim) * 640, vy: Math.sin(aim) * 640, owner: p.id, ttl: 60 });
      }
    }
    room.bullets = room.bullets.filter(b => {
      b.x += b.vx * dt; b.y += b.vy * dt; b.ttl--;
      if (b.ttl <= 0 || b.x < 0 || b.y < 0 || b.x > WORLD.w || b.y > WORLD.h) return false;
      for (const bl of BUILDINGS) if (b.x > bl.x && b.x < bl.x + bl.w && b.y > bl.y && b.y < bl.y + bl.h) return false;
      for (const p of room.players.values()) {
        if (p.id === b.owner) continue;
        if (Math.hypot(p.x - b.x, p.y - b.y) < 18) {
          p.hp -= 20;
          if (p.hp <= 0) {
            const killer = room.players.get(b.owner);
            if (killer) killer.score++;
            broadcast(room, { type: 'chat', system: true, text: `💀 ${killer ? killer.name : '?'} mengalahkan ${p.name}` });
            const [sx, sy] = spawnPoint(); p.x = sx; p.y = sy; p.hp = 100;
          }
          return false;
        }
      }
      return true;
    });
    broadcast(room, {
      type: 'state',
      players: [...room.players.values()].map(p => ({ id: p.id, name: p.name, x: Math.round(p.x), y: Math.round(p.y), angle: +p.angle.toFixed(2), hp: p.hp, score: p.score, color: p.color, skin: p.skin, pos3: p.pos3 })),
      bullets: room.bullets.map(b => ({ x: Math.round(b.x), y: Math.round(b.y) })),
    });
  }
}, 50);

server.listen(PORT, '0.0.0.0', () => console.log(`CARTEL WAR multiplayer prototype: http://localhost:${PORT}`));
