// Rob Run Mobile - MVP multiplayer. Rode: node server.js  (sem dependências)
const http = require('http'), crypto = require('crypto');
const PORT = process.env.PORT || 3000, MAXP = 40, DT = 0.05, SPEED = 170, CELL = 200, SIZE = 2000;

const blocks = [];
for (let i = 0; i < 10; i++) for (let j = 0; j < 10; j++) {
  if ((i === 0 && j === 0) || (i * 7 + j * 3) % 5 === 0) continue;
  blocks.push([i * CELL + 50, j * CELL + 50, 100, 100]);
}
const free = (x, y) => {
  if (x < 12 || y < 12 || x > SIZE - 12 || y > SIZE - 12) return false;
  for (const b of blocks) if (x > b[0] - 12 && x < b[0] + b[2] + 12 && y > b[1] - 12 && y < b[1] + b[3] + 12) return false;
  return true;
};
const spawn = () => { for (;;) { const x = Math.random() * SIZE, y = Math.random() * SIZE; if ((x > 230 || y > 230) && free(x, y)) return [x, y]; } };

const players = new Map(); let nextId = 1;
const ROLES = ['Civil', 'Ladrão', 'Polícia'];

function send(s, o) {
  if (s.destroyed) return;
  const b = Buffer.from(JSON.stringify(o)); let h;
  if (b.length < 126) h = Buffer.from([0x81, b.length]);
  else { h = Buffer.alloc(4); h[0] = 0x81; h[1] = 126; h.writeUInt16BE(b.length, 2); }
  s.write(Buffer.concat([h, b]));
}
const all = o => { for (const p of players.values()) send(p.s, o); };
const roster = () => all({ t: 'r', r: [...players.values()].map(p => [p.id, p.name, p.role]) });
const say = m => all({ t: 'e', m });

function onMsg(c, txt) {
  let m; try { m = JSON.parse(txt); } catch { return; }
  if (m.t === 'j' && !c.p) {
    if (players.size >= MAXP) { send(c.s, { t: 'full' }); return c.s.end(); }
    const [x, y] = spawn();
    const p = c.p = { id: nextId++, s: c.s, x, y, dx: 0, dy: 0, role: [0, 1, 2].includes(m.r) ? m.r : 0,
      name: String(m.n || 'Jogador').replace(/[<>]/g, '').slice(0, 12) || 'Jogador',
      cash: 100, jail: 0, imm: 0, acc: 0, cd: {} };
    players.set(p.id, p);
    send(c.s, { t: 'w', id: p.id });
    roster(); say(p.name + ' entrou como ' + ROLES[p.role]);
  } else if (m.t === 'i' && c.p) {
    let x = +m.x, y = +m.y; if (!isFinite(x) || !isFinite(y)) return;
    const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
    c.p.dx = x; c.p.dy = y;
  }
}

function parse(c, chunk) {
  c.buf = Buffer.concat([c.buf, chunk]);
  if (c.buf.length > 20000) return c.s.destroy();
  while (c.buf.length >= 2) {
    const b = c.buf, op = b[0] & 15; let len = b[1] & 127, o = 2;
    if (len === 126) { if (b.length < 4) return; len = b.readUInt16BE(2); o = 4; }
    else if (len === 127) return c.s.destroy();
    const masked = b[1] & 128;
    if (b.length < o + (masked ? 4 : 0) + len) return;
    const mask = masked ? b.slice(o, o + 4) : null; if (masked) o += 4;
    const d = Buffer.from(b.slice(o, o + len));
    if (mask) for (let i = 0; i < len; i++) d[i] ^= mask[i & 3];
    c.buf = b.slice(o + len);
    if (op === 8) return c.s.end();
    if (op === 9) { c.s.write(Buffer.from([0x8A, 0])); continue; }
    if (op === 1) onMsg(c, d.toString());
  }
}

const srv = http.createServer((q, r) => {
  if (q.url === '/health') { r.end('ok'); return; }
  r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); r.end(HTML);
});
srv.on('upgrade', (req, s) => {
  const key = req.headers['sec-websocket-key']; if (!key) return s.destroy();
  const acc = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  s.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + acc + '\r\n\r\n');
  const c = { s, buf: Buffer.alloc(0), p: null };
  s.setNoDelay(true);
  s.on('data', d => parse(c, d));
  const bye = () => { if (c.p && players.delete(c.p.id)) { say(c.p.name + ' saiu'); roster(); } };
  s.on('close', bye); s.on('error', bye);
});

setInterval(() => {
  const now = Date.now(), list = [...players.values()];
  for (const p of list) {
    if (p.imm > 0) p.imm -= DT;
    if (p.jail > 0) {
      p.jail -= DT;
      p.x = Math.min(185, Math.max(15, p.x + p.dx * 80 * DT)); p.y = Math.min(185, Math.max(15, p.y + p.dy * 80 * DT));
      if (p.jail <= 0) { p.x = 260; p.y = 260; p.imm = 3; say(p.name + ' saiu da prisão'); }
      continue;
    }
    const nx = p.x + p.dx * SPEED * DT, ny = p.y + p.dy * SPEED * DT;
    if (free(nx, p.y)) p.x = nx; if (free(p.x, ny)) p.y = ny;
    if (p.role !== 1) { p.acc += DT; if (p.acc >= 1) { p.acc -= 1; p.cash += 1; } }
  }
  for (const a of list) for (const b of list) {
    if (a === b || a.jail > 0 || b.jail > 0 || Math.hypot(a.x - b.x, a.y - b.y) > 28) continue;
    if (a.role === 1 && b.role === 0 && (a.cd[b.id] || 0) < now && b.cash > 0) {
      const v = Math.min(b.cash, Math.floor(b.cash * 0.3) + 5);
      b.cash -= v; a.cash += v; a.cd[b.id] = now + 5000; say(a.name + ' roubou R$' + v + ' de ' + b.name);
    } else if (a.role === 2 && b.role === 1 && b.imm <= 0) {
      const bounty = 100 + Math.floor(b.cash / 2);
      a.cash += bounty; b.cash = Math.floor(b.cash / 2); b.jail = 8; b.x = 100; b.y = 100;
      say(a.name + ' prendeu ' + b.name + ' (+R$' + bounty + ')');
    }
  }
  all({ t: 's', p: list.map(p => [p.id, Math.round(p.x), Math.round(p.y), p.role, p.cash, p.jail > 0 ? 1 : 0]) });
}, DT * 1000);

srv.listen(PORT, () => console.log('Rob Run Mobile na porta ' + PORT));

const HTML = String.raw`<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<title>Rob Run Mobile</title><style>
html,body{margin:0;height:100%;background:#111;overflow:hidden;touch-action:none;font-family:system-ui,sans-serif;color:#fff;user-select:none;-webkit-user-select:none}
canvas{display:block;width:100%;height:100%}
#menu{position:fixed;inset:0;background:#000d;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:20px;text-align:center}
#menu h1{margin:0;font-size:28px}#menu p{margin:0;color:#aaa;font-size:14px;max-width:320px}
input{font-size:18px;padding:12px;border-radius:10px;border:0;width:240px;text-align:center}
button{font-size:17px;padding:12px 18px;border:0;border-radius:10px;color:#fff;width:260px}
</style></head><body><canvas id="c"></canvas>
<div id="menu"><h1>Rob Run Mobile</h1><p id="msg">Escolha um nome e um papel. Ladrão rouba civis, polícia prende ladrões, civil junta dinheiro.</p>
<input id="nm" maxlength="12" placeholder="Seu nome">
<button style="background:#16a34a" onclick="go(0)">Civil</button>
<button style="background:#dc2626" onclick="go(1)">Ladrão</button>
<button style="background:#2563eb" onclick="go(2)">Polícia</button></div>
<script>
var C=document.getElementById('c'),X=C.getContext('2d'),W,H;
function rs(){W=C.width=innerWidth;H=C.height=innerHeight}rs();onresize=rs;
var B=[];for(var i=0;i<10;i++)for(var j=0;j<10;j++){if((i==0&&j==0)||(i*7+j*3)%5==0)continue;B.push([i*200+50,j*200+50,100,100]);}
var COL=['#4ade80','#f87171','#60a5fa'],RN=['Civil','Ladrão','Polícia'];
var ws,me=0,P={},names={},msgs=[],joy=null,keys={},last='',lastT=0,myRole=0;
function go(r){var n=document.getElementById('nm').value.trim()||'Jogador';myRole=r;connect(n,r);}
function connect(n,r){
  ws=new WebSocket((location.protocol=='https:'?'wss://':'ws://')+location.host);
  ws.onopen=function(){ws.send(JSON.stringify({t:'j',n:n,r:r}));document.getElementById('menu').style.display='none';};
  ws.onmessage=function(e){var m=JSON.parse(e.data);
    if(m.t=='w')me=m.id;
    else if(m.t=='r'){names={};m.r.forEach(function(a){names[a[0]]=a[1]});}
    else if(m.t=='e')msgs.push([m.m,Date.now()]);
    else if(m.t=='full'){document.getElementById('msg').textContent='Servidor cheio, tente de novo.';}
    else if(m.t=='s'){var seen={};m.p.forEach(function(a){seen[a[0]]=1;var o=P[a[0]];if(!o){o=P[a[0]]={x:a[1],y:a[2]};}
      o.tx=a[1];o.ty=a[2];o.role=a[3];o.cash=a[4];o.jail=a[5];});
      for(var k in P)if(!seen[k])delete P[k];}};
  ws.onclose=function(){P={};setTimeout(function(){connect(n,r)},1500);};
}
function vec(){var x=0,y=0;if(joy){x=joy.dx;y=joy.dy;}
  if(keys.ArrowLeft||keys.a)x-=1;if(keys.ArrowRight||keys.d)x+=1;if(keys.ArrowUp||keys.w)y-=1;if(keys.ArrowDown||keys.s)y+=1;
  var l=Math.hypot(x,y);if(l>1){x/=l;y/=l;}return [Math.round(x*10)/10,Math.round(y*10)/10];}
onkeydown=function(e){keys[e.key]=1};onkeyup=function(e){keys[e.key]=0};
C.addEventListener('pointerdown',function(e){if(joy)return;joy={id:e.pointerId,ox:e.clientX,oy:e.clientY,x:e.clientX,y:e.clientY,dx:0,dy:0};C.setPointerCapture(e.pointerId);});
C.addEventListener('pointermove',function(e){if(!joy||joy.id!=e.pointerId)return;var dx=e.clientX-joy.ox,dy=e.clientY-joy.oy,l=Math.hypot(dx,dy),m=55;
  if(l>m){dx=dx/l*m;dy=dy/l*m;}joy.x=joy.ox+dx;joy.y=joy.oy+dy;joy.dx=dx/m;joy.dy=dy/m;});
function up(e){if(joy&&joy.id==e.pointerId)joy=null;}
C.addEventListener('pointerup',up);C.addEventListener('pointercancel',up);
function frame(){
  var v=vec(),s=v.join(),now=Date.now();
  if(ws&&ws.readyState==1&&(s!=last||now-lastT>300)){ws.send(JSON.stringify({t:'i',x:v[0],y:v[1]}));last=s;lastT=now;}
  X.fillStyle='#1c1c20';X.fillRect(0,0,W,H);
  var m=P[me],cx=m?m.x:1000,cy=m?m.y:1000,ox=W/2-cx,oy=H/2-cy;
  X.save();X.translate(ox,oy);
  X.fillStyle='#2b2b31';X.fillRect(0,0,2000,2000);
  X.fillStyle='#4a1d1d';X.fillRect(0,0,200,200);X.fillStyle='#fff6';X.font='bold 16px sans-serif';X.textAlign='center';X.fillText('PRISÃO',100,104);
  B.forEach(function(b){X.fillStyle='#4b4b55';X.fillRect(b[0],b[1],b[2],b[3]);X.fillStyle='#62626e';X.fillRect(b[0]+6,b[1]+6,b[2]-12,b[3]-12);});
  X.strokeStyle='#f5c542';X.lineWidth=4;X.strokeRect(0,0,2000,2000);
  var list=[];
  for(var k in P){var o=P[k];o.x+=(o.tx-o.x)*0.3;o.y+=(o.ty-o.y)*0.3;list.push([k,o]);
    X.globalAlpha=o.jail?0.45:1;X.fillStyle=COL[o.role];X.beginPath();X.arc(o.x,o.y,12,0,7);X.fill();
    if(k==me){X.strokeStyle='#fff';X.lineWidth=3;X.stroke();}
    X.globalAlpha=1;X.fillStyle='#fff';X.font='12px sans-serif';X.textAlign='center';X.fillText(names[k]||'',o.x,o.y-18);}
  X.restore();
  X.textAlign='left';X.font='bold 18px sans-serif';X.fillStyle='#fff';
  if(m){X.fillText('R$ '+m.cash,14,28);X.font='14px sans-serif';X.fillStyle=COL[m.role];X.fillText(RN[m.role]+(m.jail?' - PRESO':''),14,48);}
  list.sort(function(a,b){return b[1].cash-a[1].cash});X.textAlign='right';X.font='13px sans-serif';
  list.slice(0,5).forEach(function(a,i){X.fillStyle=COL[a[1].role];X.fillText((names[a[0]]||'?')+'  R$'+a[1].cash,W-12,22+i*17);});
  msgs=msgs.filter(function(a){return now-a[1]<6000});msgs.slice(-4).forEach(function(a,i,r){X.textAlign='left';X.fillStyle='#fffd';X.font='13px sans-serif';X.fillText(a[0],14,H-110+i*17);});
  if(joy){X.globalAlpha=.35;X.fillStyle='#fff';X.beginPath();X.arc(joy.ox,joy.oy,55,0,7);X.fill();X.globalAlpha=.7;X.beginPath();X.arc(joy.x,joy.y,24,0,7);X.fill();X.globalAlpha=1;}
  requestAnimationFrame(frame);}
frame();
</script></body></html>`;
