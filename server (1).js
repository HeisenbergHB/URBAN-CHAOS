// Rob Run Mobile 3D - node server.js (sem dependências)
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
const mk = o => { const [x, y] = spawn(); const p = Object.assign({ id: nextId++, x, y, dx: 0, dy: 0, ang: 0, sp: 0, role: 0, cash: 100, jail: 0, imm: 0, acc: 0, cd: {}, s: null, bot: 0, t: 0 }, o); players.set(p.id, p); return p; };
['Zé', 'Carla', 'Beto', 'Lia', 'Davi', 'Nina', 'Caio', 'Rita', 'Léo', 'Duda', 'Gil', 'Pri'].forEach(n => mk({ name: n, bot: 1 }));

function send(s, o) {
  if (!s || s.destroyed) return;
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
    if ([...players.values()].filter(p => !p.bot).length >= MAXP) { send(c.s, { t: 'full' }); return c.s.end(); }
    const p = c.p = mk({ s: c.s, role: [0, 1, 2].includes(m.r) ? m.r : 0,
      name: String(m.n || 'Jogador').replace(/[<>&]/g, '').slice(0, 12) || 'Jogador' });
    send(c.s, { t: 'w', id: p.id });
    roster(); say(p.name + ' entrou como ' + ROLES[p.role]);
  } else if (m.t === 'i' && c.p) {
    let x = +m.x, y = +m.y; if (!isFinite(x) || !isFinite(y)) return;
    const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
    c.p.dx = x; c.p.dy = y; c.p.sp = m.s ? 1 : 0;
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
      if (p.dx || p.dy) p.ang = Math.atan2(p.dx, p.dy);
      if (p.jail <= 0) { p.x = 260; p.y = 260; p.imm = 3; say(p.name + ' saiu da prisão'); }
      continue;
    }
    if (p.bot) { p.t -= DT; if (p.t <= 0) { p.t = 2 + Math.random() * 3; const a = Math.random() * 6.28, mv = Math.random() < 0.7; p.dx = mv ? Math.sin(a) : 0; p.dy = mv ? Math.cos(a) : 0; } }
    const sp = (p.bot ? 90 : SPEED) * (p.sp ? 1.6 : 1), ox = p.x, oy = p.y, nx = p.x + p.dx * sp * DT, ny = p.y + p.dy * sp * DT;
    if (free(nx, p.y)) p.x = nx; if (free(p.x, ny)) p.y = ny;
    if (p.bot && p.x === ox && p.y === oy && (p.dx || p.dy)) p.t = 0;
    if (p.dx || p.dy) p.ang = Math.atan2(p.dx, p.dy);
    if (p.role !== 1) { p.acc += DT; if (p.acc >= 1) { p.acc -= 1; p.cash += 1; } }
  }
  for (const a of list) for (const b of list) {
    if (a === b || a.jail > 0 || b.jail > 0 || Math.hypot(a.x - b.x, a.y - b.y) > 30) continue;
    if (a.role === 1 && b.role === 0 && (a.cd[b.id] || 0) < now && b.cash > 0) {
      const v = Math.min(b.cash, Math.floor(b.cash * 0.3) + 5);
      b.cash -= v; a.cash += v; a.cd[b.id] = now + 5000; say(a.name + ' roubou R$' + v + ' de ' + b.name);
    } else if (a.role === 2 && b.role === 1 && b.imm <= 0) {
      const bounty = 100 + Math.floor(b.cash / 2);
      a.cash += bounty; b.cash = Math.floor(b.cash / 2); b.jail = 8; b.x = 100; b.y = 100;
      say(a.name + ' prendeu ' + b.name + ' (+R$' + bounty + ')');
    }
  }
  all({ t: 's', p: list.map(p => [p.id, Math.round(p.x), Math.round(p.y), p.role, p.cash, p.jail > 0 ? 1 : 0, Math.round(p.ang * 100)]) });
}, DT * 1000);
srv.listen(PORT, () => console.log('Rob Run Mobile na porta ' + PORT));

const HTML = String.raw`<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<title>Rob Run Mobile</title><style>
html,body{margin:0;height:100%;background:#111;overflow:hidden;touch-action:none;font-family:system-ui,sans-serif;color:#fff;user-select:none;-webkit-user-select:none}
canvas{display:block}
#hud div{position:fixed;pointer-events:none;text-shadow:0 1px 3px #000;white-space:pre}
#cash{left:14px;top:10px;font:bold 22px system-ui}#lb{right:12px;top:10px;font:13px system-ui;text-align:right}
#ms{left:14px;bottom:130px;font:13px system-ui;color:#fffd}#jl{left:0;right:0;top:40%;text-align:center;font:bold 30px system-ui;color:#ff6b6b}
#sp{position:fixed;right:22px;bottom:34px;width:92px;height:92px;border-radius:50%;background:#ffffff40;border:3px solid #fff9;color:#fff;font:bold 15px system-ui;touch-action:none}
#jy{position:fixed;width:110px;height:110px;margin:-55px;border-radius:50%;background:#ffffff30;display:none;pointer-events:none}
#jk{position:absolute;left:31px;top:31px;width:48px;height:48px;border-radius:50%;background:#ffffffaa}
#menu{position:fixed;inset:0;background:#000d;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:20px;text-align:center}
#menu h1{margin:0;font-size:28px}#menu p{margin:0;color:#bbb;font-size:14px;max-width:320px}
input{font-size:18px;padding:12px;border-radius:10px;border:0;width:240px;text-align:center}
button.r{font-size:17px;padding:12px 18px;border:0;border-radius:10px;color:#fff;width:260px}
</style></head><body>
<div id="hud"><div id="cash"></div><div id="lb"></div><div id="ms"></div><div id="jl"></div></div>
<div id="jy"><div id="jk"></div></div><button id="sp">CORRER</button>
<div id="menu"><h1>Rob Run Mobile</h1><p id="msg">Esquerda da tela: andar. Direita: girar a câmera. Botão CORRER: sprint. Ladrão encosta em civil para roubar; polícia encosta em ladrão para prender.</p>
<input id="nm" maxlength="12" placeholder="Seu nome">
<button class="r" style="background:#16a34a" onclick="go(0)">Civil</button>
<button class="r" style="background:#dc2626" onclick="go(1)">Ladrão</button>
<button class="r" style="background:#2563eb" onclick="go(2)">Polícia</button></div>
<script src="https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js"></script>
<script>
var T=THREE,R=new T.WebGLRenderer({antialias:false});R.setPixelRatio(Math.min(devicePixelRatio,1.5));document.body.prepend(R.domElement);
var S=new T.Scene();S.background=new T.Color(0x8ec5ff);S.fog=new T.Fog(0x8ec5ff,250,950);
var cam=new T.PerspectiveCamera(65,1,1,1600);
function rs(){R.setSize(innerWidth,innerHeight);cam.aspect=innerWidth/innerHeight;cam.updateProjectionMatrix();}rs();onresize=rs;
S.add(new T.HemisphereLight(0xffffff,0x556677,.95));var DL=new T.DirectionalLight(0xffffff,.55);DL.position.set(300,500,200);S.add(DL);
function box(w,h,d,c,x,y,z){var m=new T.Mesh(new T.BoxGeometry(w,h,d),new T.MeshLambertMaterial({color:c}));m.position.set(x,y,z);return m;}
function plane(w,d,c,x,y,z){var m=new T.Mesh(new T.PlaneGeometry(w,d),new T.MeshLambertMaterial({color:c}));m.rotation.x=-Math.PI/2;m.position.set(x,y,z);return m;}
S.add(plane(8000,8000,0x4a7c3a,1000,-.2,1000));S.add(plane(2000,2000,0x34363c,1000,0,1000));
var cv=document.createElement('canvas');cv.width=cv.height=64;var g=cv.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,64,64);
for(var a=0;a<4;a++)for(var b=0;b<4;b++){g.fillStyle=(a*3+b*5)%7<3?'#ffe9a0':'#6b7b90';g.fillRect(a*16+4,b*16+4,8,9);}
var WT=new T.CanvasTexture(cv);WT.wrapS=WT.wrapT=T.RepeatWrapping;WT.repeat.set(3,4);
var B=[],PAL=[0xc9b79c,0x9fb4c7,0xd4a5a5,0xa8c4a2,0xe0d08a,0xb8a6d0];
for(var i=0;i<10;i++)for(var j=0;j<10;j++){if((i==0&&j==0)||(i*7+j*3)%5==0)continue;var k=B.length;B.push([i*200+50,j*200+50]);
  var h=60+((k*37)%100)*1.6;S.add(box(120,2,120,0x8a8a90,i*200+100,1,j*200+100));
  var bm=new T.Mesh(new T.BoxGeometry(100,h,100),new T.MeshLambertMaterial({color:PAL[k%6],map:WT}));bm.position.set(i*200+100,h/2+2,j*200+100);S.add(bm);}
S.add(plane(200,200,0x5a2b2b,100,.3,100));
[[100,0,200,3],[100,200,200,3],[0,100,3,200],[200,100,3,200]].forEach(function(f){S.add(box(f[2],16,f[3],0xd98c2b,f[0],8,f[1]));});
function lbl(txt,col){var c=document.createElement('canvas');c.width=256;c.height=64;var x=c.getContext('2d');x.font='bold 34px sans-serif';x.textAlign='center';x.lineWidth=6;x.strokeStyle='#000';x.strokeText(txt,128,44);x.fillStyle=col;x.fillText(txt,128,44);
  var s=new T.Sprite(new T.SpriteMaterial({map:new T.CanvasTexture(c),depthTest:false,transparent:true}));s.scale.set(44,11,1);s.position.y=42;s.renderOrder=9;return s;}
function limb(w,h,c,x,y){var gr=new T.Group();gr.position.set(x,y,0);gr.add(box(w,h,w,c,0,-h/2,0));return gr;}
var SH=[0x3fb950,0xd33a3a,0x2563eb],NC=['#6dff8f','#ff8a8a','#8ab8ff'];
function mkChar(role){var g=new T.Group(),sh=SH[role];g.add(box(10,13,6,sh,0,19,0));g.add(box(8,8,8,0xf2c9a0,0,29,0));
  var L=limb(4,12,0x2b2f3a,-2.5,13),Rg=limb(4,12,0x2b2f3a,2.5,13),A=limb(3.5,11,sh,-6.8,25),Bm=limb(3.5,11,sh,6.8,25);g.add(L,Rg,A,Bm);g.userData={L:L,R:Rg,A:A,B:Bm,t:0};
  if(role==2){g.add(box(9,3,9,0x112266,0,34,0));g.add(box(9,1,4,0x112266,0,32.5,5));}
  else if(role==1){g.add(box(8.4,2.5,8.4,0x111111,0,30,0));g.add(box(8.4,3,8.4,0x222222,0,33.5,0));}
  else g.add(box(8.4,2.5,8.4,0x5a3a1a,0,33.5,0));return g;}
var ws,me=0,P={},names={},msgs=[],yaw=0,sprint=0,joy=null,cdrag=null,keys={},last='',lastT=0,cp=new T.Vector3(1000,300,1500),lastF=performance.now();
function go(r){connect(document.getElementById('nm').value.trim()||'Jogador',r);}
function connect(n,r){ws=new WebSocket((location.protocol=='https:'?'wss://':'ws://')+location.host);
  ws.onopen=function(){ws.send(JSON.stringify({t:'j',n:n,r:r}));document.getElementById('menu').style.display='none';};
  ws.onmessage=function(e){var m=JSON.parse(e.data);
    if(m.t=='w')me=m.id;
    else if(m.t=='r'){names={};m.r.forEach(function(a){names[a[0]]=a[1]});}
    else if(m.t=='e')msgs.push([m.m,Date.now()]);
    else if(m.t=='full')document.getElementById('msg').textContent='Servidor cheio, tente de novo.';
    else if(m.t=='s'){var seen={};m.p.forEach(function(a){seen[a[0]]=1;var o=P[a[0]];
      if(!o){o=P[a[0]]={x:a[1],y:a[2],ang:a[6]/100,g:mkChar(a[3])};S.add(o.g);}
      o.tx=a[1];o.ty=a[2];o.role=a[3];o.cash=a[4];o.jail=a[5];o.ta=a[6]/100;});
      for(var k in P)if(!seen[k]){S.remove(P[k].g);delete P[k];}}};
  ws.onclose=function(){for(var k in P){S.remove(P[k].g);}P={};setTimeout(function(){connect(n,r)},1500);};}
var jyEl=document.getElementById('jy'),jk=document.getElementById('jk');
R.domElement.addEventListener('pointerdown',function(e){
  if(e.clientX<innerWidth/2){if(joy)return;joy={id:e.pointerId,ox:e.clientX,oy:e.clientY,dx:0,dy:0};jyEl.style.display='block';jyEl.style.left=e.clientX+'px';jyEl.style.top=e.clientY+'px';}
  else{if(cdrag)return;cdrag={id:e.pointerId,x:e.clientX};}
  R.domElement.setPointerCapture(e.pointerId);});
R.domElement.addEventListener('pointermove',function(e){
  if(joy&&joy.id==e.pointerId){var dx=e.clientX-joy.ox,dy=e.clientY-joy.oy,l=Math.hypot(dx,dy),m=50;if(l>m){dx=dx/l*m;dy=dy/l*m;}joy.dx=dx/m;joy.dy=dy/m;jk.style.left=(31+dx)+'px';jk.style.top=(31+dy)+'px';}
  if(cdrag&&cdrag.id==e.pointerId){yaw-=(e.clientX-cdrag.x)*0.008;cdrag.x=e.clientX;}});
function up(e){if(joy&&joy.id==e.pointerId){joy=null;jyEl.style.display='none';jk.style.left=jk.style.top='31px';}if(cdrag&&cdrag.id==e.pointerId)cdrag=null;}
R.domElement.addEventListener('pointerup',up);R.domElement.addEventListener('pointercancel',up);
var sb=document.getElementById('sp');sb.addEventListener('pointerdown',function(){sprint=1});sb.addEventListener('pointerup',function(){sprint=0});sb.addEventListener('pointercancel',function(){sprint=0});
onkeydown=function(e){keys[e.key.toLowerCase()]=1;if(e.key=='Shift')sprint=1};onkeyup=function(e){keys[e.key.toLowerCase()]=0;if(e.key=='Shift')sprint=0};
function vec(){var x=joy?joy.dx:0,y=joy?joy.dy:0;if(keys.a)x-=1;if(keys.d)x+=1;if(keys.w)y-=1;if(keys.s)y+=1;if(keys.q)yaw+=.03;if(keys.e)yaw-=.03;
  var l=Math.hypot(x,y);if(l>1){x/=l;y/=l;}return [Math.round((Math.sin(yaw)*y+Math.cos(yaw)*x)*100)/100,Math.round((Math.cos(yaw)*y-Math.sin(yaw)*x)*100)/100];}
function fr(x,z){for(var i=0;i<B.length;i++){var b=B[i];if(x>b[0]-6&&x<b[0]+106&&z>b[1]-6&&z<b[1]+106)return false;}return true;}
function hud(){var m=P[me],now=Date.now();
  document.getElementById('cash').textContent=m?'R$ '+m.cash+' · '+['Civil','Ladrão','Polícia'][m.role]:'';
  document.getElementById('jl').textContent=m&&m.jail?'PRESO!':'';
  var l=[];for(var k in P)l.push([names[k]||'?',P[k].cash]);l.sort(function(a,b){return b[1]-a[1]});
  document.getElementById('lb').textContent=l.slice(0,5).map(function(a){return a[0]+'  R$'+a[1]}).join('\n');
  msgs=msgs.filter(function(a){return now-a[1]<6000});document.getElementById('ms').textContent=msgs.slice(-4).map(function(a){return a[0]}).join('\n');}
var hT=0;
function frame(){requestAnimationFrame(frame);var now=performance.now(),dt=Math.min(.1,(now-lastF)/1000);lastF=now;
  var v=vec(),s=v.join()+','+sprint,t=Date.now();
  if(ws&&ws.readyState==1&&(s!=last||t-lastT>300)){ws.send(JSON.stringify({t:'i',x:v[0],y:v[1],s:sprint}));last=s;lastT=t;}
  for(var k in P){var o=P[k],mv=Math.hypot(o.tx-o.x,o.ty-o.y);o.x+=(o.tx-o.x)*.3;o.y+=(o.ty-o.y)*.3;
    var da=o.ta-o.ang;da=Math.atan2(Math.sin(da),Math.cos(da));o.ang+=da*.25;
    var u=o.g.userData;u.t+=dt*(mv>.6?11:0);var sw=mv>.6?Math.sin(u.t)*.8:0;u.L.rotation.x=sw;u.R.rotation.x=-sw;u.A.rotation.x=-sw;u.B.rotation.x=sw;
    o.g.position.set(o.x,0,o.y);o.g.rotation.y=o.ang;
    if(names[k]&&o.nm!==names[k]){if(u.lb)o.g.remove(u.lb);u.lb=lbl(names[k],NC[o.role]);o.g.add(u.lb);o.nm=names[k];}
    var jl=!!o.jail;if(o.jj!==jl){o.jj=jl;o.g.traverse(function(c){if(c.material&&!c.isSprite){c.material.transparent=jl;c.material.opacity=jl?.45:1;}});}}
  var m=P[me];
  if(m){var d=90,cx,cz;for(;d>20;d-=8){cx=m.x+Math.sin(yaw)*d;cz=m.y+Math.cos(yaw)*d;if(fr(cx,cz))break;}
    cp.x+=(cx-cp.x)*.25;cp.y+=(52-cp.y)*.25;cp.z+=(cz-cp.z)*.25;cam.position.copy(cp);cam.lookAt(m.x,22,m.y);}
  else{cam.position.set(1000,500,2100);cam.lookAt(1000,0,1000);}
  R.render(S,cam);if(now-hT>200){hT=now;hud();}}
frame();
</script></body></html>`;
