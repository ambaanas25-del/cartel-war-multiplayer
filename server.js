// CARTEL WAR — Prototype Multiplayer Web
// Zero-dependency Node.js server: HTTP static + WebSocket (RFC 6455) implemented directly.
// Run: node server.js   (PORT env optional, default 8790)
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const https = require('https');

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
const ROLES = {
  warga:{label:'🧑 Warga',salary:50}, polisi:{label:'🚔 Polisi',salary:120},
  mekanik:{label:'🔧 Mekanik',salary:100}, pedagang:{label:'🛒 Pedagang',salary:110},
  sopir:{label:'🚕 Sopir Taksi',salary:90}, kartel:{label:'👑 Kartel',salary:150},
};
const EMOTES = {wave:'👋 Melambai',dance:'💃 Joget',salute:'🫡 Hormat',point:'👉 Menunjuk',laugh:'😂 Tertawa',handsup:'🙌 Angkat Tangan'};
// dmg cap + range + min interval per indeks senjata Godot (anti-cheat dasar)
const WEAPONS_MP = [
 {dmg:50,range:85,ms:200},{dmg:28,range:70,ms:70},{dmg:60,range:115,ms:100},
 {dmg:95,range:45,ms:700},{dmg:330,range:205,ms:1300}];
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

// ---------- Konfigurasi update & maintenance (v1.5.9) ----------
// Developer bisa mengubah ini TANPA upload ulang APK:
//  1) Permanen: set env di Railway (LATEST_VERSION, LATEST_CODE, MIN_CODE,
//     MAINTENANCE=1, UPDATE_MESSAGE, DOWNLOAD_URL, CHANGELOG, ADMIN_TOKEN)
//     Variabel dev v1.7.3: EVENT_NAME, XP_MULTIPLIER (0.5-5),
//     DROP_RATE (0-5), SPAWN_RATE (0.25-3), ANNOUNCEMENT.
//     MAINTENANCE menerima 1/true/yes/on. Semua tampil di GET /api/config
//     dan diterapkan APK v1.7.3+ (XP/drop/spawn/banner/pengumuman).
//     lalu restart/redeploy service.
//  2) Langsung saat server jalan: POST /admin/config dengan header
//     Authorization: Bearer <ADMIN_TOKEN> dan body JSON sebagian field.
//     Perubahan runtime disimpan ke config.runtime.json (bertahan selama
//     container hidup; di Railway filesystem ephemeral, jadi untuk permanen
//     pakai env). Tanpa ADMIN_TOKEN, endpoint admin nonaktif (503).
const CONFIG_FILE = path.join(__dirname, 'config.runtime.json');
const envBool = v => ['1','true','yes','on'].includes(String(v || '').trim().toLowerCase());
const envFloat = (v, def, lo, hi) => { const n = parseFloat(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : def; };
const appConfig = {
  latest_version: process.env.LATEST_VERSION || '1.7.1',
  latest_code: parseInt(process.env.LATEST_CODE) || 50,
  min_code: parseInt(process.env.MIN_CODE) || 0,
  maintenance: envBool(process.env.MAINTENANCE),
  event_name: String(process.env.EVENT_NAME || '').slice(0, 60),
  xp_multiplier: envFloat(process.env.XP_MULTIPLIER, 1, 0.5, 5),
  drop_rate: envFloat(process.env.DROP_RATE, 1, 0, 5),
  spawn_rate: envFloat(process.env.SPAWN_RATE, 1, 0.25, 3),
  announcement: String(process.env.ANNOUNCEMENT || '').slice(0, 500),
  message: process.env.UPDATE_MESSAGE || 'v1.7.1 Panel Dev Live + Ban Cheater',
  maintenance_message: process.env.MAINTENANCE_MESSAGE || 'Server sedang maintenance untuk update. Coba lagi sebentar ya!',
  download_url: process.env.DOWNLOAD_URL || 'https://drive.google.com/file/d/1UucGZtMj_FXNk5WWRzNRrxrG9KDjsGQu/view',
  changelog: process.env.CHANGELOG || 'Panel dev live: lihat pemain aktif real-time, kick & ban cheater (akun + device), daftar ban + unban, flag perilaku curiga.',
  updated_at: null,
};
try {
  const saved = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
  for (const k of Object.keys(appConfig)) if (k in saved) appConfig[k] = saved[k];
} catch (_) {}
// Normalisasi nilai dari config.runtime.json lama/asing.
appConfig.event_name = String(appConfig.event_name || '').slice(0, 60);
appConfig.announcement = String(appConfig.announcement || '').slice(0, 500);
appConfig.xp_multiplier = envFloat(appConfig.xp_multiplier, 1, 0.5, 5);
appConfig.drop_rate = envFloat(appConfig.drop_rate, 1, 0, 5);
appConfig.spawn_rate = envFloat(appConfig.spawn_rate, 1, 0.25, 3);
appConfig.maintenance = appConfig.maintenance === true;
function publicConfig() { return { ok: true, ...appConfig }; }
function applyConfigPatch(patch) {
  const errors = [];
  const str = (k, max) => { if (k in patch) {
    if (typeof patch[k] !== 'string' || patch[k].length > max) errors.push(k);
    else appConfig[k] = patch[k]; } };
  const int = (k) => { if (k in patch) {
    const v = Number(patch[k]);
    if (!Number.isInteger(v) || v < 0 || v > 100000) errors.push(k); else appConfig[k] = v; } };
  str('latest_version', 32); str('message', 500); str('maintenance_message', 500); str('changelog', 1000);
  str('event_name', 60); str('announcement', 500);
  const flt = (k, lo, hi) => { if (k in patch) {
    const v = Number(patch[k]);
    if (!Number.isFinite(v) || v < lo || v > hi) errors.push(k); else appConfig[k] = v; } };
  flt('xp_multiplier', 0.5, 5); flt('drop_rate', 0, 5); flt('spawn_rate', 0.25, 3);
  int('latest_code'); int('min_code');
  if ('maintenance' in patch) {
    if (typeof patch.maintenance !== 'boolean') errors.push('maintenance');
    else appConfig.maintenance = patch.maintenance;
  }
  if ('download_url' in patch) {
    if (typeof patch.download_url !== 'string' || !/^https:\/\//.test(patch.download_url) || patch.download_url.length > 500) errors.push('download_url');
    else appConfig.download_url = patch.download_url;
  }
  if (errors.length) return errors;
  appConfig.updated_at = new Date().toISOString();
  try { fs.writeFileSync(CONFIG_FILE, JSON.stringify(appConfig, null, 2)); } catch (_) {}
  return null;
}
function adminAuthorized(req) {
  const token = process.env.ADMIN_TOKEN || '';
  if (!token) return false;
  const given = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const a = Buffer.from(given), b = Buffer.from(token);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function broadcastAll(obj) { for (const room of rooms.values()) broadcast(room, obj); }


// ---------- Akun opsional: kode email + profil (v1.6.0) ----------
// Guest tetap bisa main tanpa akun. Email hanya untuk kode login; tidak ada
// password. Kode & token sesi disimpan sebagai hash. Kirim email via Resend
// bila RESEND_API_KEY + EMAIL_FROM diset. AUTH_DEV_CODE=1 HANYA untuk test
// lokal: kode dikembalikan di respons. Jalur dev wajib dari loopback,
// jadi env yang tidak sengaja ter-set di production tidak membocorkan kode.
const ACCOUNTS_FILE = process.env.ACCOUNTS_FILE || path.join(__dirname, 'accounts.runtime.json');
let accounts = {};
try { accounts = JSON.parse(fs.readFileSync(ACCOUNTS_FILE, 'utf8')) || {}; } catch (_) {}
function saveAccounts() { try { fs.writeFileSync(ACCOUNTS_FILE, JSON.stringify(accounts)); } catch (_) {} }
const sha = v => crypto.createHash('sha256').update(String(v)).digest('hex');
const normEmail = v => String(v || '').trim().toLowerCase().slice(0, 120);
const validEmail = v => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);
function publicProfile(a) { return { email: a.email, name: a.name, skin: a.skin, role: a.role, created_at: a.created_at, updated_at: a.updated_at }; }
function devCodeAllowed(req){if(process.env.AUTH_DEV_CODE!=='1')return false;const ip=String((req&&req.socket&&req.socket.remoteAddress)||'');return ip==='127.0.0.1'||ip==='::1'||ip==='::ffff:127.0.0.1';}
function sendCodeEmail(email,code,allowDev){if(allowDev)return Promise.resolve(true);return process.env.BREVO_API_KEY?sendBrevoEmail(email,code):sendResendEmail(email,code);} function sendBrevoEmail(email,code){return new Promise((resolve)=>{const from=process.env.EMAIL_FROM||'CARTEL WAR <ambaanas25@gmail.com>';const m=from.match(/^(.*?)<([^>]+)>$/);const payload=JSON.stringify({sender:{name:m?m[1].trim():'CARTEL WAR',email:m?m[2].trim():from},to:[{email}],subject:'Kode masuk CARTEL WAR: '+code,textContent:'Kode masuk CARTEL WAR kamu: '+code+' Berlaku 10 menit. Jangan bagikan kode ini ke siapa pun.',htmlContent:'<div style="font-family:sans-serif"><h2>CARTEL WAR</h2><p>Kode masuk kamu:</p><p style="font-size:32px;font-weight:bold;letter-spacing:6px">'+code+'</p><p>Berlaku 10 menit. Jangan bagikan kode ini ke siapa pun.</p></div>'});const req=https.request({hostname:'api.brevo.com',path:'/v3/smtp/email',method:'POST',headers:{'api-key':process.env.BREVO_API_KEY,'Content-Type':'application/json','Accept':'application/json','Content-Length':Buffer.byteLength(payload)}},(res)=>{let d='';res.on('data',(c)=>d+=c);res.on('end',()=>{const ok=res.statusCode>=200&&res.statusCode<300;if(!ok)console.error('[OTP] Brevo gagal',res.statusCode,d);resolve(ok);});});req.on('error',(e)=>{console.error('[OTP] Brevo error',e.message);resolve(false);});req.end(payload);});} function sendResendEmail(email, code) {
  return new Promise((resolve) => {
    if (process.env.AUTH_DEV_CODE === '1') return resolve(true);
    const key = process.env.RESEND_API_KEY || '', from = process.env.EMAIL_FROM || '';
    if (!key || !from) return resolve(false);
    const body = JSON.stringify({ from, to: [email], subject: 'Kode login CARTEL WAR: ' + code,
      text: 'Kode verifikasi login CARTEL WAR kamu: ' + code + '\nKode berlaku 10 menit. Abaikan email ini bila kamu tidak meminta login.' });
    const r = https.request({ hostname: 'api.resend.com', path: '/emails', method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } },
      resp => { resp.resume(); resp.on('end', () => resolve(resp.statusCode >= 200 && resp.statusCode < 300)); });
    r.on('error', () => resolve(false)); r.end(body);
  });
}
function readJson(req, cb) {
  let body = ''; req.on('data', d => { body += d; if (body.length > 8192) req.destroy(); });
  req.on('end', () => { try { cb(JSON.parse(body || '{}')); } catch (_) { cb(null); } });
}
function sessionAccount(reqOrToken) {
  const token = typeof reqOrToken === 'string' ? reqOrToken :
    String(reqOrToken.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!token) return null;
  const h = sha(token);
  for (const a of Object.values(accounts)) {
    a.sessions = (a.sessions || []).filter(x => x.exp > Date.now());
    if (a.sessions.some(x => x.hash === h)) return a;
  }
  return null;
}
async function handleAuth(req, res, url, json) {
  if (url.pathname === '/auth/request-code' && req.method === 'POST') return readJson(req, async b => {
    if (!b) return json(400, { ok:false, error:'JSON tidak valid' });
    const email = normEmail(b.email);
    if (!validEmail(email)) return json(400, { ok:false, error:'Format email tidak valid' });
    const banReq = findBan(email, '');
    if (banReq) return json(403, { ok:false, error: banMessage(banReq) });
    let a = accounts[email];
    if (!a) { a = accounts[email] = { email, name:'Pemain', skin:'adrian', role:'warga',
      created_at:new Date().toISOString(), updated_at:new Date().toISOString(), sessions:[] }; }
    if (a.code_sent_at && Date.now() - a.code_sent_at < 30000)
      return json(429, { ok:false, error:'Tunggu 30 detik sebelum meminta kode lagi' });
    const code = String(crypto.randomInt(100000, 1000000));
    a.code_hash = sha(email + ':' + code); a.code_exp = Date.now() + 10*60*1000;
    a.code_attempts = 0; a.code_sent_at = Date.now(); saveAccounts();
    const allowDev = devCodeAllowed(req);
    if (!await sendCodeEmail(email, code, allowDev)) {
      a.code_hash = null; saveAccounts();
      return json(503, { ok:false, error:'Pengiriman email belum dikonfigurasi di server. Kamu tetap bisa main sebagai guest.' });
    }
    const out = { ok:true, message:'Kode verifikasi dikirim ke email kamu. Berlaku 10 menit.' };
    if (allowDev) out.dev_code = code;
    return json(200, out);
  });
  if (url.pathname === '/auth/verify' && req.method === 'POST') return readJson(req, b => {
    if (!b) return json(400, { ok:false, error:'JSON tidak valid' });
    const email = normEmail(b.email), code = String(b.code || '').trim();
    const banVer = findBan(email, '');
    if (banVer) return json(403, { ok:false, error: banMessage(banVer) });
    const a = accounts[email];
    if (!a || !a.code_hash || a.code_exp < Date.now()) return json(400, { ok:false, error:'Kode kedaluwarsa. Minta kode baru.' });
    if ((a.code_attempts || 0) >= 5) return json(429, { ok:false, error:'Terlalu banyak percobaan. Minta kode baru.' });
    a.code_attempts = (a.code_attempts || 0) + 1;
    if (sha(email + ':' + code) !== a.code_hash) { saveAccounts(); return json(401, { ok:false, error:'Kode salah' }); }
    a.code_hash = null; a.code_attempts = 0;
    const token = crypto.randomBytes(32).toString('hex');
    a.sessions = (a.sessions || []).filter(x => x.exp > Date.now());
    a.sessions.push({ hash: sha(token), exp: Date.now() + 30*24*3600*1000 });
    a.updated_at = new Date().toISOString(); saveAccounts();
    return json(200, { ok:true, token, profile: publicProfile(a) });
  });
  if (url.pathname === '/auth/me' && req.method === 'GET') {
    const a = sessionAccount(req);
    return a ? json(200, { ok:true, profile: publicProfile(a) }) : json(401, { ok:false, error:'Sesi tidak valid' });
  }
  if (url.pathname === '/auth/profile' && req.method === 'PUT') return readJson(req, b => {
    const a = sessionAccount(req);
    if (!a) return json(401, { ok:false, error:'Sesi tidak valid' });
    if (!b) return json(400, { ok:false, error:'JSON tidak valid' });
    if ('name' in b) a.name = sanitize(b.name, 16) || a.name;
    if ('skin' in b && Object.prototype.hasOwnProperty.call(SKINS, b.skin)) a.skin = b.skin;
    if ('role' in b && Object.prototype.hasOwnProperty.call(ROLES, b.role)) a.role = b.role;
    a.updated_at = new Date().toISOString(); saveAccounts();
    return json(200, { ok:true, profile: publicProfile(a) });
  });
  if (url.pathname === '/auth/logout' && req.method === 'POST') {
    const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const a = sessionAccount(token);
    if (a) { a.sessions = a.sessions.filter(x => x.hash !== sha(token)); saveAccounts(); }
    return json(200, { ok:true });
  }
  return json(404, { ok:false, error:'Endpoint auth tidak ditemukan' });
}


// ---------- Panel dev live + ban cheater (v1.7.1) ----------
// Ardian (dev) melihat pemain aktif real-time dan bisa kick/ban dari
// dev-control.html. Semua endpoint /admin/* wajib ADMIN_TOKEN (Bearer).
// Ban mengikat AKUN (email) + DEVICE ID persisten dari APK/web, jadi ganti
// nama/room tidak lolos. Kunci disimpan sebagai hash; daftar ban hanya
// menampilkan label + email tersamar. File runtime ephemeral di Railway:
// ban bertahan selama container hidup (sama seperti akun/config runtime).
const BANS_FILE = process.env.BANS_FILE || path.join(__dirname, 'bans.runtime.json');
let bans = [];
try { const b = JSON.parse(fs.readFileSync(BANS_FILE, 'utf8')); if (Array.isArray(b)) bans = b; } catch (_) {}
function saveBans() { try { fs.writeFileSync(BANS_FILE, JSON.stringify(bans)); } catch (_) {} }
const banKeyHash = (kind, key) => sha('ban:' + kind + ':' + String(key).toLowerCase());
function activeBans() {
  const now = Date.now();
  const before = bans.length;
  bans = bans.filter(b => !b.until || b.until > now);
  if (bans.length !== before) saveBans();
  return bans;
}
function findBan(email, deviceId) {
  const hashes = [];
  if (email) hashes.push(banKeyHash('account', normEmail(email)));
  if (deviceId) hashes.push(banKeyHash('device', deviceId));
  if (!hashes.length) return null;
  return activeBans().find(b => (b.keys || []).some(k => hashes.includes(k))) || null;
}
function maskEmail(email) {
  const e = normEmail(email); const at = e.indexOf('@');
  if (at < 1) return '';
  return e.slice(0, Math.min(2, at)) + '***' + e.slice(at);
}
function publicBan(b) {
  return { id: b.id, label: b.label, email_masked: b.email_masked || '', device_short: b.device_short || '',
    kinds: b.kinds || [], reason: b.reason, created_at: b.created_at,
    until: b.until ? new Date(b.until).toISOString() : null, permanent: !b.until };
}
function banMessage(b) {
  const sampai = b && b.until ? ' sampai ' + new Date(b.until).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' }) + ' WIB' : ' permanen';
  return 'Kamu diban dari multiplayer CARTEL WAR' + sampai + '. Alasan: ' + ((b && b.reason) || 'melanggar aturan') + '. Single-player tetap bisa dimainkan.';
}
function allPlayers() {
  const out = [];
  for (const [roomName, room] of rooms.entries())
    for (const p of room.players.values()) out.push({ roomName, p });
  return out;
}
function publicLivePlayer(roomName, p) {
  const now = Date.now();
  return { id: p.id, name: p.name, room: roomName, skin: p.skin, role: p.role,
    account: !!p.account, email_masked: p.accountEmail ? maskEmail(p.accountEmail) : '',
    device_short: p.deviceId ? p.deviceId.slice(0, 8) : '', has_device: !!p.deviceId,
    city: p.pos3 ? p.pos3.city : null, hp: Math.round(p.hp3), score: p.score,
    pos3: p.pos3 ? { x: p.pos3.x, y: p.pos3.y, z: p.pos3.z, anim: p.pos3.anim, weapon: p.pos3.weapon, veh: p.pos3.veh ? p.pos3.veh.file : null } : null,
    joined_at: new Date(p.joinedAt).toISOString(),
    online_seconds: Math.max(0, Math.round((now - p.joinedAt) / 1000)),
    last_seen_seconds_ago: Math.max(0, Math.round((now - p.lastSeen) / 1000)),
    suspect: p.suspect || {} };
}
function kickPlayer(p, type, message, extra) {
  try { p.ws.send({ type, message, ...(extra || {}) }); } catch (_) {}
  setTimeout(() => { try { p.ws.close(); } catch (_) {} }, 300);
}

// ---------- HTTP ----------
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  // Panel dev di GitHub Pages memanggil API admin Railway (cross-origin).
  // Origin dibatasi; token admin tetap wajib untuk semua /admin/*.
  const corsOrigins = ['https://ambaanas25-del.github.io', 'https://cartel-war-multiplayer-production.up.railway.app'];
  const origin = String(req.headers.origin || '');
  const corsOk = corsOrigins.includes(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
  const corsHeaders = corsOk ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Vary': 'Origin' } : {};
  if (req.method === 'OPTIONS' && url.pathname.startsWith('/admin/')) { res.writeHead(204, corsHeaders); return res.end(); }
  const json = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders }); res.end(JSON.stringify(obj)); };
  if (url.pathname.startsWith('/auth/')) return handleAuth(req, res, url, json);
  if (url.pathname === '/health') {
    return json(200, { ok: true, maintenance: appConfig.maintenance, event_name: appConfig.event_name,
      xp_multiplier: appConfig.xp_multiplier, drop_rate: appConfig.drop_rate, spawn_rate: appConfig.spawn_rate,
      announcement: appConfig.announcement, latest_version: appConfig.latest_version,
      latest_code: appConfig.latest_code, rooms: [...rooms.entries()].map(([k,v]) => ({ room: k, players: v.players.size })) });
  }
  // APK mengecek endpoint ini tiap dibuka: versi terbaru, versi minimum
  // yang masih boleh main, status maintenance, pesan & link download.
  if (['/api/config', '/config', '/version'].includes(url.pathname) && req.method === 'GET') {
    return json(200, publicConfig());
  }
  if (url.pathname.startsWith('/admin/') && url.pathname !== '/admin/config') {
    if (!process.env.ADMIN_TOKEN) return json(503, { ok: false, error: 'ADMIN_TOKEN belum diset di server' });
    if (!adminAuthorized(req)) return json(401, { ok: false, error: 'token admin salah' });
    if (url.pathname === '/admin/players' && req.method === 'GET') {
      const list = allPlayers().map(({ roomName, p }) => publicLivePlayer(roomName, p));
      return json(200, { ok: true, now: new Date().toISOString(), total: list.length,
        rooms: [...rooms.entries()].map(([k, v]) => ({ room: k, players: v.players.size })), players: list });
    }
    if (url.pathname === '/admin/bans' && req.method === 'GET') {
      return json(200, { ok: true, bans: activeBans().map(publicBan) });
    }
    if (['/admin/ban', '/admin/kick', '/admin/unban'].includes(url.pathname) && req.method === 'POST') {
      return readJson(req, b => {
        if (!b) return json(400, { ok: false, error: 'JSON tidak valid' });
        if (url.pathname === '/admin/unban') {
          const id = String(b.ban_id || '');
          const before = bans.length;
          bans = bans.filter(x => x.id !== id);
          if (bans.length === before) return json(404, { ok: false, error: 'ban tidak ditemukan' });
          saveBans();
          return json(200, { ok: true, bans: activeBans().map(publicBan) });
        }
        const reason = sanitize(b.reason || (url.pathname === '/admin/kick' ? 'Dikeluarkan oleh developer' : 'Cheating / melanggar aturan'), 120);
        const target = allPlayers().find(({ p }) => p.id === parseInt(b.player_id));
        if (url.pathname === '/admin/kick') {
          if (!target) return json(404, { ok: false, error: 'pemain tidak online' });
          kickPlayer(target.p, 'kicked', 'Kamu dikeluarkan dari multiplayer oleh developer. Alasan: ' + reason);
          return json(200, { ok: true, kicked: target.p.name });
        }
        // /admin/ban: dari pemain online (akun+device) atau manual email/device.
        let email = normEmail(b.email || ''), deviceId = String(b.device_id || '').trim();
        let label = sanitize(b.label || '', 32);
        if (target) {
          if (target.p.accountEmail) email = target.p.accountEmail;
          if (target.p.deviceId) deviceId = target.p.deviceId;
          label = label || target.p.name;
        }
        if (deviceId && !/^[A-Za-z0-9_-]{8,64}$/.test(deviceId)) return json(400, { ok: false, error: 'device_id tidak valid' });
        if (email && !validEmail(email)) return json(400, { ok: false, error: 'email tidak valid' });
        const minutes = Number(b.duration_minutes);
        const until = (!Number.isFinite(minutes) || minutes <= 0) ? null
          : Date.now() + Math.min(minutes, 60 * 24 * 365) * 60000;
        if (!email && !deviceId) {
          // Client lama tanpa device id & tanpa akun: hanya bisa di-kick.
          if (target) kickPlayer(target.p, 'kicked', 'Kamu dikeluarkan oleh developer. Alasan: ' + reason);
          return json(200, { ok: true, kicked_only: true, warning: 'Pemain guest versi lama tanpa device id hanya bisa di-kick, belum bisa diban permanen. Minta update APK terbaru.' });
        }
        const keys = [], kinds = [];
        if (email) { keys.push(banKeyHash('account', email)); kinds.push('account'); }
        if (deviceId) { keys.push(banKeyHash('device', deviceId)); kinds.push('device'); }
        const existing = activeBans().find(x => (x.keys || []).some(k => keys.includes(k)));
        const entry = existing || { id: crypto.randomBytes(8).toString('hex'), created_at: new Date().toISOString() };
        Object.assign(entry, { keys: [...new Set([...(entry.keys || []), ...keys])],
          kinds: [...new Set([...(entry.kinds || []), ...kinds])],
          label: label || maskEmail(email) || deviceId.slice(0, 8),
          email_masked: email ? maskEmail(email) : (entry.email_masked || ''),
          device_short: deviceId ? deviceId.slice(0, 8) : (entry.device_short || ''),
          reason, until });
        if (!existing) bans.push(entry);
        saveBans();
        let kicked = 0;
        for (const { p } of allPlayers()) {
          if (findBan(p.accountEmail, p.deviceId)) { kickPlayer(p, 'banned', banMessage(entry), { until: entry.until ? new Date(entry.until).toISOString() : null, reason }); kicked++; }
        }
        console.log('[admin] ban', entry.label, kinds.join('+'), 'kicked=' + kicked);
        return json(200, { ok: true, ban: publicBan(entry), kicked });
      });
    }
    return json(404, { ok: false, error: 'endpoint admin tidak ditemukan' });
  }
  if (url.pathname === '/admin/config') {
    if (!process.env.ADMIN_TOKEN) return json(503, { ok: false, error: 'ADMIN_TOKEN belum diset di server' });
    if (!adminAuthorized(req)) return json(401, { ok: false, error: 'token admin salah' });
    if (req.method === 'GET') return json(200, publicConfig());
    if (req.method !== 'POST') return json(405, { ok: false, error: 'method tidak didukung' });
    let body = '';
    req.on('data', d => { body += d; if (body.length > 8192) req.destroy(); });
    req.on('end', () => {
      let patch; try { patch = JSON.parse(body || '{}'); } catch (_) { return json(400, { ok: false, error: 'JSON tidak valid' }); }
      const wasMaintenance = appConfig.maintenance;
      const errors = applyConfigPatch(patch);
      if (errors) return json(400, { ok: false, error: 'field tidak valid: ' + errors.join(', ') });
      console.log('[admin] config diubah:', JSON.stringify(appConfig));
      // Beri tahu semua pemain online; maintenance = putuskan koneksi mabar.
      broadcastAll({ type: 'config', config: publicConfig() });
      if (appConfig.maintenance && !wasMaintenance) {
        broadcastAll({ type: 'maintenance', message: appConfig.maintenance_message });
        setTimeout(() => { for (const room of rooms.values()) for (const p of [...room.players.values()]) p.ws.close(); }, 300);
      }
      return json(200, publicConfig());
    });
    return;
  }
  const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
  const fp = path.join(__dirname, 'public', path.basename(file));
  fs.readFile(fp, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    const type = fp.endsWith('.html') ? 'text/html; charset=utf-8' : fp.endsWith('.js') ? 'text/javascript' : fp.endsWith('.json') ? 'application/json' : 'text/plain';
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
  if (appConfig.maintenance) {
    const body = JSON.stringify({ ok: false, maintenance: true, message: appConfig.maintenance_message });
    socket.write('HTTP/1.1 503 Service Unavailable\r\nContent-Type: application/json\r\nContent-Length: ' + Buffer.byteLength(body) + '\r\n\r\n' + body);
    socket.destroy(); return;
  }
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
    'Sec-WebSocket-Accept: ' + acceptKey(req.headers['sec-websocket-key']) + '\r\n\r\n');
  const ws = new WSConn(socket);
  const roomName = sanitize(url.searchParams.get('room') || 'san-valleria', 24).toLowerCase() || 'san-valleria';
  const name = sanitize(url.searchParams.get('name') || 'Pemain', 16) || 'Pemain';
  const skinParam = sanitize(url.searchParams.get('skin') || 'adrian', 16).toLowerCase();
  const skin = Object.prototype.hasOwnProperty.call(SKINS, skinParam) ? skinParam : 'adrian';
  const roleParam = sanitize(url.searchParams.get('role') || 'warga', 16).toLowerCase();
  const role = Object.prototype.hasOwnProperty.call(ROLES, roleParam) ? roleParam : 'warga';
  const account = sessionAccount(sanitize(url.searchParams.get('token') || '', 128));
  const deviceRaw = String(url.searchParams.get('device') || '').trim();
  const deviceId = /^[A-Za-z0-9_-]{8,64}$/.test(deviceRaw) ? deviceRaw : '';
  const banHit = findBan(account ? account.email : '', deviceId);
  if (banHit) {
    const wsBan = new WSConn(socket);
    wsBan.send({ type: 'banned', message: banMessage(banHit), reason: banHit.reason,
      until: banHit.until ? new Date(banHit.until).toISOString() : null });
    setTimeout(() => { try { wsBan.close(); } catch (_) {} }, 300);
    return;
  }
  const finalName = account ? account.name : name;
  const finalSkin = account ? account.skin : skin;
  const finalRole = account ? account.role : role;
  const room = getRoom(roomName);
  const [sx, sy] = spawnPoint();
  const player = {
    id: nextId++, name: finalName, x: sx, y: sy, angle: 0, hp: 100, score: 0,
    skin: finalSkin, color: SKINS[finalSkin].color, pos3: null, role: finalRole, account: !!account,
    accountEmail: account ? account.email : '', deviceId, joinedAt: Date.now(), lastSeen: Date.now(),
    suspect: { speed: 0, hit_rejected: 0 }, lastPos3: null, lastPosAt: 0, hp3: 100, emote: null, emoteUntil: 0, lastHit: 0,
    input: { dx: 0, dy: 0, aim: 0, shoot: false }, lastShot: 0, ws,
  };
  room.players.set(player.id, player);
  ws.send({ type: 'welcome', id: player.id, room: roomName, skin: finalSkin, role: finalRole, account: !!account, profile: account ? publicProfile(account) : null, roles: ROLES, emotes: EMOTES, world: WORLD, buildings: BUILDINGS, config: publicConfig() });
  broadcast(room, { type: 'chat', system: true, text: `👑 ${finalName} (${SKINS[finalSkin].label} • ${ROLES[finalRole].label}) masuk ke room ${roomName}` });
  console.log(`[+] ${finalName} (#${player.id}) room=${roomName} total=${room.players.size}`);

  ws.onmessage = (raw) => {
    let m; try { m = JSON.parse(raw); } catch (_) { return; }
    player.lastSeen = Date.now();
    if (m.type === 'input') {
      player.input.dx = Math.max(-1, Math.min(1, +m.dx || 0));
      player.input.dy = Math.max(-1, Math.min(1, +m.dy || 0));
      player.input.aim = +m.aim || 0;
      player.input.shoot = !!m.shoot;
    } else if (m.type === 'pos') {
      // Posisi 3D dari client Godot (APK). Client web 2D tidak mengirim ini.
      const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, +v || 0));
      const anims = ['idle', 'walk', 'run', 'aim', 'drive'];
      const vehFiles = ['car_sedan','suv','pickup_truck','sports_car','truck','police_car','mobil_kartel','heli','boat'];
      let veh = null;
      if (m.veh && vehFiles.includes(m.veh.file)) veh = {
        file: m.veh.file, x: +clamp(m.veh.x,-500,500).toFixed(2), y: +clamp(m.veh.y,-5,80).toFixed(2),
        z: +clamp(m.veh.z,-500,500).toFixed(2), ry: +clamp(m.veh.ry,-7,7).toFixed(3),
        speed: +clamp(m.veh.speed,-60,60).toFixed(1) };
      player.pos3 = {
        x: +clamp(m.x, -500, 500).toFixed(2), y: +clamp(m.y, -5, 80).toFixed(2),
        z: +clamp(m.z, -500, 500).toFixed(2), ry: +clamp(m.ry, -7, 7).toFixed(3),
        anim: anims.includes(m.anim) ? m.anim : 'idle',
        city: Math.max(0, Math.min(4, parseInt(m.city) || 0)),
        hp: Math.max(0, Math.min(100, +m.hp || 100)),
        weapon: Math.max(0, Math.min(4, parseInt(m.weapon) || 0)), veh,
      };
      // Flag curiga untuk panel dev: lompat jauh saat jalan kaki (bukan kendaraan).
      if (player.lastPos3 && player.lastPosAt && !veh && player.pos3.anim !== 'drive') {
        const dtS = (Date.now() - player.lastPosAt) / 1000;
        const distS = Math.hypot(player.pos3.x - player.lastPos3.x, player.pos3.z - player.lastPos3.z);
        if (dtS > 0.05 && dtS < 5 && distS > 30 && distS / dtS > 80) player.suspect.speed++;
      }
      player.lastPos3 = { x: player.pos3.x, z: player.pos3.z }; player.lastPosAt = Date.now();
      // HP lokal (heal/respawn) menyelaraskan HP server, tapi tidak bisa
      // naik di tengah baku tembak lebih cepat dari heal wajar: terima apa adanya
      // hanya bila selisih besar ke atas setelah mati (respawn) atau turun (damage lokal).
      if (player.pos3.hp < player.hp3 || player.hp3 <= 0) player.hp3 = player.pos3.hp;
    } else if (m.type === 'chat') {
      const text = sanitize(m.text, 160);
      if (!text) return;
      const scope = m.scope === 'near' ? 'near' : 'global';
      const msg = { type: 'chat', from: player.name, fromId: player.id, color: player.color, role: player.role, scope, text };
      if (scope === 'global' || !player.pos3) broadcast(room, msg);
      else for (const q of room.players.values()) {
        if (q.id === player.id || (q.pos3 && q.pos3.city === player.pos3.city &&
            Math.hypot(q.pos3.x-player.pos3.x, q.pos3.z-player.pos3.z) <= 40)) q.ws.send(msg);
      }
    } else if (m.type === 'emote') {
      const e = sanitize(m.emote, 16).toLowerCase();
      if (!Object.prototype.hasOwnProperty.call(EMOTES, e)) return;
      player.emote = e; player.emoteUntil = Date.now() + 3000;
      broadcast(room, { type:'emote', fromId: player.id, from: player.name, emote: e, label: EMOTES[e] });
    } else if (m.type === 'role') {
      const r = sanitize(m.role, 16).toLowerCase();
      if (!Object.prototype.hasOwnProperty.call(ROLES, r)) return;
      player.role = r;
      if (account) { account.role = r; account.updated_at = new Date().toISOString(); saveAccounts(); }
      broadcast(room, { type:'chat', system:true, text:`🎭 ${player.name} sekarang berperan sebagai ${ROLES[r].label}` });
    } else if (m.type === 'skin') {
      const sk = sanitize(m.skin, 16).toLowerCase();
      if (!Object.prototype.hasOwnProperty.call(SKINS, sk)) return;
      player.skin = sk; player.color = SKINS[sk].color;
      if (account) { account.skin = sk; account.updated_at = new Date().toISOString(); saveAccounts(); }
    } else if (m.type === 'shot') {
      const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,+v||0));
      const msg={type:'shot',fromId:player.id,from:player.name,weapon:Math.max(0,Math.min(4,parseInt(m.weapon)||0)),
        fx:+clamp(m.fx,-500,500).toFixed(2),fy:+clamp(m.fy,-5,80).toFixed(2),fz:+clamp(m.fz,-500,500).toFixed(2),
        tx:+clamp(m.tx,-500,500).toFixed(2),ty:+clamp(m.ty,-5,80).toFixed(2),tz:+clamp(m.tz,-500,500).toFixed(2),
        city: player.pos3?player.pos3.city:0};
      for (const q of room.players.values()) if (q.id!==player.id) q.ws.send(msg);
    } else if (m.type === 'hit') {
      // Klaim hit divalidasi server: kota sama, jarak <= range senjata,
      // rate limit, damage di-cap tabel senjata (headshot x1.8).
      const target = room.players.get(parseInt(m.target));
      const w = WEAPONS_MP[Math.max(0,Math.min(4,parseInt(m.weapon)||0))];
      const now = Date.now();
      if (!target || target.id===player.id || !player.pos3 || !target.pos3) return;
      if (player.pos3.city !== target.pos3.city) return;
      if (now - player.lastHit < w.ms) { player.suspect.hit_rejected++; return; }
      const dist = Math.hypot(target.pos3.x-player.pos3.x, target.pos3.z-player.pos3.z);
      if (dist > w.range + 5) { player.suspect.hit_rejected++; return; }
      player.lastHit = now;
      const dmg = Math.min(w.dmg * (m.head ? 1.8 : 1), Math.max(1, +m.dmg || w.dmg));
      target.hp3 = Math.max(0, target.hp3 - dmg);
      const dead = target.hp3 <= 0;
      broadcast(room, { type:'damage', fromId:player.id, from:player.name, targetId:target.id,
        target:target.name, dmg:Math.round(dmg), head:!!m.head, hp:Math.round(target.hp3), dead });
      if (dead) {
        player.score++;
        broadcast(room, { type:'chat', system:true, text:`💀 ${player.name} (${ROLES[player.role].label}) mengalahkan ${target.name} (${ROLES[target.role].label})` });
        target.hp3 = 100; // respawn di client korban
      }
    }
  };
  ws.onclose = () => {
    room.players.delete(player.id);
    broadcast(room, { type: 'chat', system: true, text: `${finalName} keluar` });
    console.log(`[-] ${finalName} room=${roomName} total=${room.players.size}`);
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
      players: [...room.players.values()].map(p => ({ id: p.id, name: p.name, x: Math.round(p.x), y: Math.round(p.y), angle: +p.angle.toFixed(2), hp: p.hp, score: p.score, color: p.color, skin: p.skin, role: p.role, hp3: Math.round(p.hp3), emote: (p.emote && Date.now()<p.emoteUntil)?p.emote:null, pos3: p.pos3 })),
      bullets: room.bullets.map(b => ({ x: Math.round(b.x), y: Math.round(b.y) })),
    });
  }
}, 50);

server.listen(PORT, '0.0.0.0', () => console.log(`CARTEL WAR multiplayer prototype: http://localhost:${PORT}`));
