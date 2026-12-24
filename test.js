// Test otomatis: 2 client WebSocket masuk room sama, gerak, chat, tembak.
const { spawn } = require('child_process');
const PORT = 18790;
const srv = spawn('node', ['server.js'], { env: { ...process.env, PORT }, stdio: 'pipe' });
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

  const mk = (name, skin='adrian') => new Promise((res, rej) => {
    const ws = new WebSocket(`ws://localhost:${PORT}/ws?room=test-room&name=${name}&skin=${skin}`);
    const c = { ws, msgs: [], states: [] };
    ws.onmessage = e => { const m = JSON.parse(e.data); c.msgs.push(m); if (m.type === 'state') c.states.push(m); };
    ws.onopen = () => res(c); ws.onerror = rej;
  });
  const a = await mk('Ardian', 'emas'), b = await mk('Rival', 'santiago');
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
  c.ws.close(); await sleep(250);
  b.ws.close(); await sleep(250);
  check('A lihat B keluar (sisa 1)', a.states.at(-1)?.players.length === 1);
  a.ws.close();
  srv.kill();
  console.log(failed ? 'HASIL: ADA YANG GAGAL' : 'HASIL: SEMUA PASS');
  process.exit(failed ? 1 : 0);
}
main().catch(e => { console.error(e); srv.kill(); process.exit(1); });
