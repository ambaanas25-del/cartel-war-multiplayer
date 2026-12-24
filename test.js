// Test otomatis: 2 client WebSocket masuk room sama, gerak, chat, tembak.
const { spawn } = require('child_process');
const PORT = 18790;
const srv = spawn('node', ['server.js'], { env: { ...process.env, PORT, ADMIN_TOKEN: 'token-test-saja', AUTH_DEV_CODE: '1', ACCOUNTS_FILE: '/tmp/cartel-accounts-test.json' }, stdio: 'pipe' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let failed = false;
function check(name, cond) { console.log((cond ? 'PASS' : 'FAIL') + ' ' + name); if (!cond) failed = true; }

async function main() {
  await sleep(600);
  const health = await (await fetch(`http://localhost:${PORT}/health`)).json();
  check('health ok', health.ok === true);
  const page = await (await fetch(`http://localhost:${PORT}/`)).text();
  check('halaman client ter-serve', page.includes('CARTEL WAR'));
  check('picker skin tampil', page.includes('Pilih skin karaktermu') && page.includes('Emas Mahkota') && page.includes('Don Santiago'));

  const mk = (name, skin='adrian', role='warga') => new Promise((res, rej) => {
    const ws = new WebSocket(`ws://localhost:${PORT}/ws?room=test-room&name=${name}&skin=${skin}&role=${role}`);
    const c = { ws, msgs: [], states: [] };
    ws.onmessage = e => { const m = JSON.parse(e.data); c.msgs.push(m); if (m.type === 'state') c.states.push(m); };
    ws.onopen = () => res(c); ws.onerror = rej;
  });
  const a = await mk('Ardian', 'emas', 'kartel'), b = await mk('Rival', 'santiago', 'polisi');
  await sleep(300);
  check('welcome diterima A', a.msgs.some(m => m.type === 'welcome'));
  check('A lihat 2 pemain', a.states.at(-1)?.players.length === 2);
  check('B lihat 2 pemain', b.states.at(-1)?.players.length === 2);
  check('skin Ardian (emas) terlihat oleh B', b.states.at(-1)?.players.find(p => p.name === 'Ardian')?.skin === 'emas');
  check('skin Rival (santiago) terlihat oleh A', a.states.at(-1)?.players.find(p => p.name === 'Rival')?.skin === 'santiago');
  const before = a.states.at(-1).players.find(p => p.name === 'Ardian');
  for (let i = 0; i < 10; i++) { a.ws.send(JSON.stringify({ type: 'input', dx: 1, dy: 0, aim: -Math.PI / 2, shoot: i > 5 })); await sleep(60); }
  const after = b.states.at(-1).players.find(p => p.name === 'Ardian');
  check(`gerak real-time terlihat di B (${before.x} -> ${after.x})`, after.x > before.x + 30);
  check('peluru muncul saat tembak', b.states.some(s => s.bullets.length > 0));
  a.ws.send(JSON.stringify({ type: 'chat', text: 'Halo dari Ardian!' }));
  await sleep(250);
  check('chat sampai ke B', b.msgs.some(m => m.type === 'chat' && m.text === 'Halo dari Ardian!'));
  const c = await mk('Penyusup', 'skin-ngawur'); await sleep(250);
  check('skin tidak valid fallback ke adrian', a.states.at(-1)?.players.find(p => p.name === 'Penyusup')?.skin === 'adrian');
  a.ws.send(JSON.stringify({ type: 'pos', x: 12.5, y: 0.2, z: 24, ry: 3.14, anim: 'run', city: 0 }));
  await sleep(250);
  const p3 = b.states.at(-1)?.players.find(p => p.name === 'Ardian')?.pos3;
  check('pos3 Godot terlihat di B', !!p3 && p3.x === 12.5 && p3.z === 24 && p3.anim === 'run');
  // --- GTA RP: role, kendaraan, emote, chat proximity, hit/HP ---
  check('role Ardian kartel terlihat B', b.states.at(-1)?.players.find(p=>p.name==='Ardian')?.role==='kartel');
  check('role Rival polisi terlihat A', a.states.at(-1)?.players.find(p=>p.name==='Rival')?.role==='polisi');
  a.ws.send(JSON.stringify({type:'pos',x:0,y:0.2,z:0,ry:0,anim:'drive',city:0,hp:100,weapon:2,veh:{file:'sports_car',x:0,y:0.2,z:0,ry:1.2,speed:18}}));
  b.ws.send(JSON.stringify({type:'pos',x:10,y:0.2,z:0,ry:0,anim:'idle',city:0,hp:100,weapon:0}));
  await sleep(300);
  const veh=b.states.at(-1)?.players.find(p=>p.name==='Ardian')?.pos3?.veh;
  check('kendaraan remote terlihat B', !!veh && veh.file==='sports_car' && veh.speed===18);
  a.ws.send(JSON.stringify({type:'emote',emote:'dance'})); await sleep(250);
  check('emote sampai B', b.msgs.some(m=>m.type==='emote'&&m.emote==='dance'&&m.from==='Ardian'));
  check('emote di state', b.states.at(-1)?.players.find(p=>p.name==='Ardian')?.emote==='dance');
  a.ws.send(JSON.stringify({type:'chat',scope:'near',text:'Halo dekat!'})); await sleep(250);
  check('chat proximity dekat sampai B (10m)', b.msgs.some(m=>m.type==='chat'&&m.text==='Halo dekat!'&&m.scope==='near'));
  b.ws.send(JSON.stringify({type:'pos',x:300,y:0.2,z:0,ry:0,anim:'idle',city:0,hp:100,weapon:0}));
  await sleep(200);
  a.ws.send(JSON.stringify({type:'chat',scope:'near',text:'Halo jauh!'})); await sleep(250);
  check('chat proximity jauh TIDAK sampai B (300m)', !b.msgs.some(m=>m.type==='chat'&&m.text==='Halo jauh!'));
  b.ws.send(JSON.stringify({type:'pos',x:10,y:0.2,z:0,ry:0,anim:'idle',city:0,hp:100,weapon:0}));
  await sleep(200);
  const ardId=b.states.at(-1).players.find(p=>p.name==='Ardian').id;
  const rivId=a.states.at(-1).players.find(p=>p.name==='Rival').id;
  a.ws.send(JSON.stringify({type:'shot',weapon:2,fx:0,fy:1.4,fz:0,tx:10,ty:1.2,tz:0})); await sleep(200);
  check('shot tracer sampai B', b.msgs.some(m=>m.type==='shot'&&m.from==='Ardian'));
  a.ws.send(JSON.stringify({type:'hit',target:rivId,weapon:2,dmg:9999,head:false}));
  a.ws.send(JSON.stringify({type:'hit',target:rivId,weapon:2,dmg:60})); await sleep(300);
  const dmgMsg=b.msgs.find(m=>m.type==='damage'&&m.target==='Rival');
  check('hit valid damage di-cap server (<=60)', !!dmgMsg && dmgMsg.dmg<=60 && dmgMsg.hp===100-dmgMsg.dmg);
  check('HP Rival turun di state A', a.states.at(-1)?.players.find(p=>p.name==='Rival')?.hp3===dmgMsg.hp);
  check('hit rate-limit ditolak (spam)', b.msgs.filter(m=>m.type==='damage').length===1);
  await sleep(200);
  a.ws.send(JSON.stringify({type:'hit',target:rivId,weapon:2,dmg:60,head:true})); await sleep(300);
  check('hit kedua mematikan + skor', b.msgs.some(m=>m.type==='damage'&&m.dead===true) && a.states.at(-1)?.players.find(p=>p.name==='Ardian')?.score>=1);
  b.ws.send(JSON.stringify({type:'role',role:'mekanik'})); await sleep(250);
  check('ganti role mekanik terlihat A', a.states.at(-1)?.players.find(p=>p.name==='Rival')?.role==='mekanik');
  c.ws.close(); await sleep(250);
  b.ws.close(); await sleep(250);
  check('A lihat B keluar (sisa 1)', a.states.at(-1)?.players.length === 1);
  // --- Sistem update & maintenance (v1.5.9) ---
  const cfg = await (await fetch(`http://localhost:${PORT}/api/config`)).json();
  check('config versi tampil', cfg.ok && cfg.latest_version === '1.6.2' && cfg.latest_code === 41 && cfg.maintenance === false && cfg.download_url.startsWith('https://'));
  check('welcome membawa config', a.msgs.some(m => m.type === 'welcome' && m.config && m.config.latest_code === 41));
  const noAuth = await fetch(`http://localhost:${PORT}/admin/config`, { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({maintenance:true}) });
  check('admin tanpa token ditolak 401', noAuth.status === 401);
  const badUrl = await fetch(`http://localhost:${PORT}/admin/config`, { method: 'POST', headers: {'Content-Type':'application/json', Authorization:'Bearer token-test-saja'}, body: JSON.stringify({download_url:'javascript:alert(1)'}) });
  check('admin download_url non-https ditolak 400', badUrl.status === 400);
  const upd = await (await fetch(`http://localhost:${PORT}/admin/config`, { method: 'POST', headers: {'Content-Type':'application/json', Authorization:'Bearer token-test-saja'}, body: JSON.stringify({latest_version:'9.9.9', latest_code:999, min_code:999, message:'Update wajib!', changelog:'tes'}) })).json();
  check('admin ubah versi berhasil', upd.latest_code === 999 && upd.min_code === 999);
  await sleep(250);
  check('pemain online dapat broadcast config', a.msgs.some(m => m.type === 'config' && m.config.latest_code === 999));
  await fetch(`http://localhost:${PORT}/admin/config`, { method: 'POST', headers: {'Content-Type':'application/json', Authorization:'Bearer token-test-saja'}, body: JSON.stringify({maintenance:true, maintenance_message:'Maintenance tes'}) });
  await sleep(600);
  check('maintenance broadcast ke pemain', a.msgs.some(m => m.type === 'maintenance' && m.message === 'Maintenance tes'));
  let wsRejected = false;
  await new Promise(res => { const w = new WebSocket(`ws://localhost:${PORT}/ws?room=test-room&name=Telat`);
    w.onopen = () => { w.close(); res(); }; w.onerror = () => { wsRejected = true; res(); }; setTimeout(res, 1500); });
  check('koneksi WS baru ditolak saat maintenance', wsRejected);
  // pulihkan config default agar file runtime tidak mengotori run berikutnya
  await fetch(`http://localhost:${PORT}/admin/config`, { method: 'POST', headers: {'Content-Type':'application/json', Authorization:'Bearer token-test-saja'}, body: JSON.stringify({maintenance:false, latest_version:'1.6.2', latest_code:41, min_code:0, message:'', maintenance_message:'Server sedang maintenance untuk update. Coba lagi sebentar ya!', download_url:'https://ambaanas25-del.itch.io/cartel-war', changelog:'Login akun opsional via kode email; guest tetap bisa main. Profil, skin, dan role tersimpan.'}) });
  const cfg2 = await (await fetch(`http://localhost:${PORT}/api/config`)).json();
  check('config pulih default', cfg2.maintenance === false && cfg2.latest_code === 41 && cfg2.min_code === 0);

  // --- Akun opsional email OTP + profil + guest ---
  const reqCode = await (await fetch(`http://localhost:${PORT}/auth/request-code`, {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:'Tester@Example.com'})})).json();
  check('kode email diminta (dev)', reqCode.ok && /^\d{6}$/.test(reqCode.dev_code||''));
  const badVerify = await fetch(`http://localhost:${PORT}/auth/verify`, {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:'tester@example.com',code:'000000'})});
  check('kode salah ditolak', badVerify.status===401);
  const verified = await (await fetch(`http://localhost:${PORT}/auth/verify`, {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:'tester@example.com',code:reqCode.dev_code})})).json();
  check('login kode benar dapat token+profil', verified.ok && !!verified.token && verified.profile.email==='tester@example.com');
  const authH={Authorization:'Bearer '+verified.token,'Content-Type':'application/json'};
  const prof = await (await fetch(`http://localhost:${PORT}/auth/profile`, {method:'PUT',headers:authH,body:JSON.stringify({name:'ArdianRP',skin:'emas',role:'kartel'})})).json();
  check('profil nama/skin/role tersimpan', prof.ok && prof.profile.name==='ArdianRP' && prof.profile.skin==='emas' && prof.profile.role==='kartel');
  const me = await (await fetch(`http://localhost:${PORT}/auth/me`, {headers:authH})).json();
  check('sesi /auth/me valid', me.ok && me.profile.name==='ArdianRP');
  const d = await new Promise((res,rej)=>{ const ws=new WebSocket(`ws://localhost:${PORT}/ws?room=test-room&name=GuestName&token=${verified.token}`);
    const c={ws,msgs:[],states:[]}; ws.onmessage=e=>{const m=JSON.parse(e.data);c.msgs.push(m);if(m.type==='state')c.states.push(m);}; ws.onopen=()=>res(c); ws.onerror=rej; });
  await sleep(300);
  check('WS akun memakai profil tersimpan', d.states.at(-1)?.players.some(p=>p.name==='ArdianRP'&&p.skin==='emas'&&p.role==='kartel'));
  check('guest tetap bisa main', a.states.at(-1)?.players.some(p=>p.name==='Ardian'));
  await fetch(`http://localhost:${PORT}/auth/logout`, {method:'POST',headers:authH});
  const meAfter = await fetch(`http://localhost:${PORT}/auth/me`, {headers:authH});
  check('logout mencabut sesi', meAfter.status===401);
  srv.kill();
  console.log(failed ? 'HASIL: ADA YANG GAGAL' : 'HASIL: SEMUA PASS');
  process.exit(failed ? 1 : 0);
}
main().catch(e => { console.error(e); srv.kill(); process.exit(1); });
