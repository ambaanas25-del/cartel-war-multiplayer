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

  const mk = (name) => new Promise((res, rej) => {
    const ws = new WebSocket(`ws://localhost:${PORT}/ws?room=test-room&name=${name}`);
    const c = { ws, msgs: [], states: [] };
    ws.onmessage = e => { const m = JSON.parse(e.data); c.msgs.push(m); if (m.type === 'state') c.states.push(m); };
    ws.onopen = () => res(c); ws.onerror = rej;
  });
  const a = await mk('Ardian'), b = await mk('Rival');
  await sleep(300);
  check('welcome diterima A', a.msgs.some(m => m.type === 'welcome'));
  check('A lihat 2 pemain', a.states.at(-1)?.players.length === 2);
  check('B lihat 2 pemain', b.states.at(-1)?.players.length === 2);
  const before = a.states.at(-1).players.find(p => p.name === 'Ardian');
  for (let i = 0; i < 10; i++) { a.ws.send(JSON.stringify({ type: 'input', dx: 1, dy: 0, aim: -Math.PI / 2, shoot: i > 5 })); await sleep(60); }
  const after = b.states.at(-1).players.find(p => p.name === 'Ardian');
  check(`gerak real-time terlihat di B (${before.x} -> ${after.x})`, after.x > before.x + 30);
  check('peluru muncul saat tembak', b.states.some(s => s.bullets.length > 0));
  a.ws.send(JSON.stringify({ type: 'chat', text: 'Halo dari Ardian!' }));
  await sleep(250);
  check('chat sampai ke B', b.msgs.some(m => m.type === 'chat' && m.text === 'Halo dari Ardian!'));
  b.ws.close(); await sleep(250);
  check('A lihat B keluar (sisa 1)', a.states.at(-1)?.players.length === 1);
  a.ws.close();
  srv.kill();
  console.log(failed ? 'HASIL: ADA YANG GAGAL' : 'HASIL: SEMUA PASS');
  process.exit(failed ? 1 : 0);
}
main().catch(e => { console.error(e); srv.kill(); process.exit(1); });
