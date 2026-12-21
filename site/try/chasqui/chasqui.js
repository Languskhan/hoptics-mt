// Chasqui simulator for the Try page: a made-up team on a simulated MeshCore mesh. MIT licence.
{
// ---------- world ----------
const W=1000,H=640,M=5,RANGE=380; // 1 unit = 5 m, radio range about 1.6 km
const LAT0=38.712,LON0=-121.215;
const ll=(x,y)=>[(LAT0-y*M/111000).toFixed(5),(LON0+x*M/86650).toFixed(5)];
const ST={OK:'--ok',MOVE:'--move',RALLY:'--rally',HELP:'--help',OUT:'--out'};
const COL={};const css=n=>getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const PRE=[['HERE',"I'm here"],['CP','At check\u00adpoint'],['WATER','Need water'],['MED','Need medic'],['HAZ','Hazard here'],['CLEAR','All clear'],['LATE','Running late'],['RTB','Heading back']];
const PRETXT=Object.fromEntries(PRE.map(p=>[p[0],p[1].replace('\u00ad','')]));
let S;
function fresh(){
  return {t:9*3600,play:true,air:0,msgs:0,seq:0,roll:null,sel:'Diego',rings:[],pend:[],
  nodes:[
    {id:'CP',name:'CP',role:'cp',x:120,y:520},
    {id:'R1',name:'R1 Hilltop',role:'rep',x:380,y:330,on:true},
    {id:'R2',name:'R2 Saddle',role:'rep',x:720,y:200,on:true},
    run('Ana',[[150,500],[300,430],[420,380],[520,420],[600,470],[480,520],[300,540],[160,520]],1.3),
    run('Diego',[[140,540],[260,470],[380,360],[470,250],[560,170],[640,120],[560,90],[440,140],[300,260],[180,420]],1.2),
    run('Rosa',[[160,500],[400,240],[620,140],[820,100],[920,220],[880,330],[760,300],[600,260],[400,320],[180,480]],1.5),
    run('Kai',[[130,510],[250,560],[420,590],[620,560],[780,480],[700,420],[500,470],[260,560],[140,520]],1.1),
    run('Lena',[[110,500],[200,380],[260,250],[330,140],[420,80],[360,60],[260,150],[180,330],[120,490]],1.0),
  ]};
}
function run(name,path,sp){return {id:name,name,role:'run',x:path[0][0],y:path[0][1],path,pi:1,sp,st:'OK',help:false,
  lastTx:-1e9,lastTxXY:[path[0][0],path[0][1]],ack:null,mates:{},rollSeen:0,helpTries:0,stopped:false,joined:true,cpHeard:false,nextAct:0}}
const N=id=>S.nodes.find(n=>n.id===id);
const runners=()=>S.nodes.filter(n=>n.role==='run'&&n.joined);
// console's picture
let CPV;
function freshCP(){CPV={team:{},alerts:[]}}

// ---------- mesh ----------
const d2=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
function transmit(from,line,isNew){
  const loss=+lossEl.value/100;
  const bytes=line.length+from.name.length+18;
  const ms=180+bytes*9; S.air+=ms/1000;S.msgs++;
  // flood: direct hearers, then repeaters pass it on once
  const got=new Map(),q=[[from,0,0]],done=new Set([from.id]);
  while(q.length){
    const [tx,hop,delay]=q.shift();
    S.rings.push({x:tx.x,y:tx.y,t0:S.t+delay,col:tx.role==='rep'?'#c79bff':'#ffd9a8'});
    for(const n of S.nodes){
      if(n===tx||n===from||(n.role==='run'&&!n.joined))continue;
      if(n.role==='rep'&&!n.on)continue;
      if(d2(n,tx)>RANGE||Math.random()<loss)continue;
      if(!got.has(n.id)||got.get(n.id).hop>hop)got.set(n.id,{hop,delay:delay+.6+hop*.2});
      if(n.role==='rep'&&!done.has(n.id)){done.add(n.id);q.push([n,hop+1,delay+1.2]);}
    }
  }
  let reached=0;
  for(const [id,g] of got){const n=N(id);if(n.role==='rep')continue;reached++;S.pend.push({at:S.t+g.delay,to:n,from,line,hop:g.hop});}
  const team=1+runners().length;
  logLine(from.name,line,isNew,`${reached}/${team-1} heard`,reached===0);
}
function deliver(p){
  const m=parse(p.line);if(!m)return;
  if(p.to.role==='cp')cpGet(p.from,m,p.hop);else if(p.to.role==='run')runGet(p.to,p.from,m,p.hop);
}
function parse(l){
  const t=l.split(' ');if(t[0][0]!=='^')return null;
  const k=t[0][1],pos=s=>s&&s.includes(',')?s.split(',').map(Number):null;
  if(k==='P')return{k,pos:pos(t[1]),st:t[2]};
  if(k==='S')return{k,st:t[1],note:t.slice(2).join(' ')};
  if(k==='H')return{k,pos:pos(t[1]),note:t.slice(2).join(' ')};
  if(k==='R')return{k,seq:+t[1],names:t[2]?t[2].split(','):null};
  if(k==='A')return{k,seq:+t[1],st:t[2],pos:pos(t[3])};
  if(k==='Q')return{k,pre:t[1],pos:pos(t[2])};
  if(k==='K')return{k,who:t[1],what:t[2]};
  return null;
}
const xy=pos=>pos?[(LON0-pos[1])/-M*86650,(LAT0-pos[0])/M*111000]:null;

// ---------- console ----------
function cpGet(from,m,hop){
  const r=CPV.team[from.name]||(CPV.team[from.name]={st:'OK',ts:S.t,hop,xy:null,note:'',ans:0});
  r.ts=S.t;r.hop=hop;
  if(m.pos)r.xy=xy(m.pos);
  if(m.k==='P'||m.k==='S'){r.st=m.st;if(m.note==='joined')toastCP(from.name+' joined the team');if(m.st!=='HELP')clearHelp(from.name)}
  if(m.k==='Q'){r.note=PRETXT[m.pre]||m.pre;if(m.pre==='MED'||m.pre==='HAZ')addAlert(from.name,PRETXT[m.pre],'q');}
  if(m.k==='H'){r.st='HELP';addAlert(from.name,m.note||'no note','h')}
  if(m.k==='A'&&S.roll&&m.seq===S.roll.seq){S.roll.ans.add(from.name);r.st=m.st}
  if(m.k==='K')noteAck(m.who,from.name,m.what);
  if(!from.cpHeard){from.cpHeard=true;}
  // the console answers a new runner so their radio knows it was heard (new)
  if(m.k==='S'&&m.note==='joined')later(3,()=>transmit(N('CP'),`^K ${from.name} HEARD`,true));
  drawCP();
}
function addAlert(name,note,kind){
  if(CPV.alerts.find(a=>a.name===name&&a.kind===kind&&!a.done))return;
  CPV.alerts.unshift({name,note,kind,done:false,acks:[]});drawCP();
}
function clearHelp(name){for(const a of CPV.alerts)if(a.name===name&&a.kind==='h')a.done=true}
function noteAck(who,by,what){const a=CPV.alerts.find(a=>a.name===who&&!a.done);if(a&&!a.acks.includes(by+' '+what))a.acks.push(by+(what==='ENRT'?' is on the way':' acknowledged'))}
let cpToast='';function toastCP(t){cpToast=t;setTimeout(()=>{cpToast='';drawCP()},6000)}

// ---------- runners ----------
function runGet(me,from,m,hop){
  const mt=me.mates[from.name]||(me.mates[from.name]={st:'OK',ts:S.t,hop,xy:null});
  mt.ts=S.t;mt.hop=hop;if(m.pos)mt.xy=xy(m.pos);
  if(m.st)mt.st=m.st;if(m.k==='H')mt.st='HELP';
  if(m.k==='R'&&(m.seq>me.rollSeen||m.names&&m.names.includes(me.name)&&!me.rollAns)){me.rollSeen=m.seq;me.rollAt=S.t;me.rollAns=false;
    if(me.id!==S.sel)later(8+Math.random()*50,()=>answerRoll(me));
    if(me.id===S.sel)banner('info',`Roll call #${m.seq} from the command post: tap a status to answer`);}
  if(m.k==='K'&&m.who===me.name){
    if(m.what==='HEARD'){me.cpHeard=true;if(me.id===S.sel)banner('good','✓ Command post heard you. You are on the team.')}
    else{me.ack=(me.ack||[]);me.ack.push(from.name==='CP'?'Command post acknowledged':from.name+' is on the way');
      if(me.id===S.sel)banner('good','Help is coming: '+me.ack.join(' · '));}
  }
  if(m.k==='H'&&me.id!==S.sel&&!me.help&&from.name!==me.name)maybeRespond(me,from);
  if(me.id===S.sel){if(m.k==='H')banner('bad',`${from.name} NEEDS HELP · ${dist(me,mt.xy)}`);drawDev()}
}
function maybeRespond(me,from){
  // the nearest free runner offers to go
  const cands=runners().filter(r=>r!==from&&!r.help&&r.id!==S.sel&&r.mates[from.name]);
  cands.sort((a,b)=>d2(a,from)-d2(b,from));
  if(cands[0]===me&&!from.responder){from.responder=me.name;later(20,()=>{transmit(me,`^K ${from.name} ENRT`,true);me.goTo=from;me.st='MOVE'})}
}
function answerRoll(me){if(me.rollAns||!me.joined)return;me.rollAns=true;const [la,lo]=ll(me.x,me.y);transmit(me,`^A ${me.rollSeen} ${me.st} ${la},${lo}`)}
function dist(me,p){if(!p)return'no position';const dx=p[0]-me.x,dy=p[1]-me.y,km=Math.hypot(dx,dy)*M/1000;
  const dir=['N','NE','E','SE','S','SW','W','NW'][Math.round(((Math.atan2(dx,-dy)*180/Math.PI)+360)%360/45)%8];
  return km<1?Math.round(km*1000)+' m '+dir:km.toFixed(1)+' km '+dir}
function later(s,f){S.pend.push({at:S.t+s,fn:f})}

// actions from a runner
function sendStatus(me,st){me.st=st;if(me.help&&st!=='HELP'){me.help=false;me.ack=null;me.stopped=false}
  if(me.rollSeen&&!me.rollAns){me.rollAns=true;const [la,lo]=ll(me.x,me.y);transmit(me,`^A ${me.rollSeen} ${st} ${la},${lo}`);banner('good','Roll call answered');return}
  const [la,lo]=ll(me.x,me.y);transmit(me,`^P ${la},${lo} ${st}`);me.lastTx=S.t;me.lastTxXY=[me.x,me.y]}
function sendPreset(me,k){const [la,lo]=ll(me.x,me.y);transmit(me,`^Q ${k} ${la},${lo}`,true);me.lastTx=S.t;me.lastTxXY=[me.x,me.y];banner('info',`Sent "${PRETXT[k]}" with your position`)}
function sendHelp(me,note){me.help=true;me.st='HELP';me.stopped=true;me.ack=null;me.helpTries=1;me.helpAt=S.t;me.responder=null;
  const [la,lo]=ll(me.x,me.y);transmit(me,`^H ${la},${lo} ${note||''}`.trim());
  if(me.id===S.sel)banner('bad','NEED HELP sent. Waiting for an answer…');}

// ---------- tick ----------
let last=performance.now();
function tick(now){
  const dt=Math.min(.1,(now-last)/1000);last=now;
  if(S.play){
    const step=dt*+spdEl.value;S.t+=step;
    for(const r of runners())move(r,step);
    S.pend.sort((a,b)=>a.at-b.at);
    while(S.pend.length&&S.pend[0].at<=S.t){const p=S.pend.shift();p.fn?p.fn():deliver(p)}
    for(const r of runners())auto(r);
    if(S.roll)drawTally();
  }
  draw();clockEl.textContent=hms(S.t);
  requestAnimationFrame(tick);
}
function move(r,step){
  if(r.stopped||r.st==='OUT')return;
  let tx,ty;
  if(r.goTo){tx=r.goTo.x+12;ty=r.goTo.y+8;if(Math.hypot(tx-r.x,ty-r.y)<4){r.x=tx;r.y=ty;return}}
  else{const p=r.path[r.pi];tx=p[0];ty=p[1]}
  const dx=tx-r.x,dy=ty-r.y,dd=Math.hypot(dx,dy),v=r.sp*step*.25;
  if(dd<=v){r.x=tx;r.y=ty;if(!r.goTo)r.pi=(r.pi+1)%r.path.length}else{r.x+=dx/dd*v;r.y+=dy/dd*v}
}
function auto(r){
  const smart=smartEl.checked;
  const moved=Math.hypot(r.x-r.lastTxXY[0],r.y-r.lastTxXY[1])*M;
  const due=smart?(moved>150&&S.t-r.lastTx>60)||S.t-r.lastTx>900:S.t-r.lastTx>300;
  if(due&&!r.help){const [la,lo]=ll(r.x,r.y);const st=r.st==='OK'&&!r.stopped&&r.id!==S.sel?'MOVE':r.st;
    if(r.id!==S.sel)r.st=st;transmit(r,`^P ${la},${lo} ${st}`);r.lastTx=S.t;r.lastTxXY=[r.x,r.y]}
  if(r.help&&!r.ack&&retryEl.checked&&r.helpTries<4&&S.t-r.helpAt>=30*r.helpTries){r.helpTries++;const [la,lo]=ll(r.x,r.y);transmit(r,`^H ${la},${lo} repeat ${r.helpTries-1}`,true)}
  if(r.id===S.sel&&r.rollSeen&&!r.rollAns&&autoAnsEl.checked&&S.t-r.rollAt>60){answerRoll(r);banner('info','Your radio answered the roll call for you')}
}
const hms=t=>{t=Math.floor(t)%86400;return[t/3600|0,(t/60|0)%60,t%60].map(v=>String(v).padStart(2,'0')).join(':')};

// ---------- map drawing ----------
const cv=document.getElementById('map'),cx=cv.getContext('2d');
const terr=document.createElement('canvas');
function hgt(x,y){return Math.sin(x/140)*Math.cos(y/110)*40+Math.exp(-((x-430)**2+(y-290)**2)/18000)*90+Math.exp(-((x-700)**2+(y-170)**2)/26000)*110+Math.sin((x+y)/90)*12-y*.06}
function paintTerrain(){
  const sc=cv.width/W;terr.width=cv.width;terr.height=cv.height;const t=terr.getContext('2d',{willReadFrequently:true});
  t.fillStyle='#211c15';t.fillRect(0,0,terr.width,terr.height);
  const img=t.getImageData(0,0,terr.width,terr.height),px=img.data;
  for(let j=0;j<terr.height;j++)for(let i=0;i<terr.width;i++){
    const h=hgt(i/sc,j/sc),f=((h%14)+14)%14,k=(j*terr.width+i)*4,shade=Math.max(0,Math.min(1,(h+40)/200));
    px[k]=30+shade*26;px[k+1]=26+shade*20;px[k+2]=19+shade*12;
    if(f<.9){px[k]+=38;px[k+1]+=30;px[k+2]+=18}
  }
  t.putImageData(img,0,0);
  // the river and its ford
  t.strokeStyle='#3d6b8a';t.lineWidth=7*sc;t.lineCap='round';t.beginPath();
  [[0,330],[150,360],[300,310],[380,330],[520,250],[600,230],[760,260],[1000,240]].forEach(([x,y],i)=>i?t.lineTo(x*sc,y*sc):t.moveTo(x*sc,y*sc));t.stroke();
  const dp=terr.width/(cv.clientWidth||W);t.fillStyle='#bcd6e8';t.font=`${13*dp}px Rubik,sans-serif`;t.fillText('ford',470*sc,262*sc);
  t.fillStyle='#a99a82';t.fillText('Hilltop',350*sc,305*sc);t.fillText('Saddle',735*sc,180*sc);
  // trails
  t.setLineDash([3*sc,6*sc]);t.strokeStyle='#6d5d44';t.lineWidth=1.5*sc;
  for(const n of S.nodes.filter(n=>n.role==='run')){t.beginPath();n.path.forEach(([x,y],i)=>i?t.lineTo(x*sc,y*sc):t.moveTo(x*sc,y*sc));t.closePath();t.stroke()}
  t.setLineDash([]);
  // scale
  t.fillStyle='#a99a82';t.fillRect(860*sc,610*sc,100*sc,3*sc);t.fillText('500 m',888*sc,604*sc);
}
function fit(){const r=cv.getBoundingClientRect(),d=Math.min(2,devicePixelRatio||1);cv.width=Math.round(r.width*d);cv.height=Math.round(r.width*d*H/W);paintTerrain()}
const ro=new ResizeObserver(fit);ro.observe(cv);
function draw(){
  const sc=cv.width/W,dp=cv.width/(cv.clientWidth||W);cx.drawImage(terr,0,0);
  // rings
  S.rings=S.rings.filter(g=>S.t-g.t0<4);
  for(const g of S.rings){const a=(S.t-g.t0)/4;if(a<0)continue;cx.strokeStyle=g.col;cx.globalAlpha=(1-a)*.8;cx.lineWidth=2*sc;cx.beginPath();cx.arc(g.x*sc,g.y*sc,a*RANGE*sc,0,7);cx.stroke()}
  cx.globalAlpha=1;
  // markers the console knows
  for(const [n,r] of Object.entries(CPV.team))if(r.note&&r.xy){cx.fillStyle='#c79bff';cx.font=`600 ${12*dp}px Rubik,sans-serif`;cx.fillText('▾ '+r.note,r.xy[0]*sc+8*sc,r.xy[1]*sc-10*sc)}
  for(const n of S.nodes){
    if(n.role==='run'&&!n.joined)continue;
    const X=n.x*sc,Y=n.y*sc;
    if(n.role==='cp'){cx.fillStyle='#ffd9a8';cx.fillRect(X-9*sc,Y-9*sc,18*sc,18*sc);cx.fillStyle='#15120e';cx.fillRect(X-4*sc,Y-4*sc,8*sc,8*sc)}
    else if(n.role==='rep'){cx.fillStyle=n.on?'#c79bff':'#5a4f60';cx.beginPath();cx.moveTo(X,Y-10*sc);cx.lineTo(X+9*sc,Y);cx.lineTo(X,Y+10*sc);cx.lineTo(X-9*sc,Y);cx.fill();if(!n.on){cx.strokeStyle='#ff4d3d';cx.lineWidth=2*sc;cx.beginPath();cx.moveTo(X-8*sc,Y-8*sc);cx.lineTo(X+8*sc,Y+8*sc);cx.stroke()}}
    else{cx.fillStyle=COL[n.st]||COL.OK;cx.beginPath();cx.arc(X,Y,(n.id===S.sel?9:7)*sc,0,7);cx.fill();
      if(n.id===S.sel){cx.strokeStyle='#fff';cx.lineWidth=2*sc;cx.stroke()}
      if(n.help&&(S.t*2|0)%2){cx.strokeStyle='#ff4d3d';cx.lineWidth=3*sc;cx.beginPath();cx.arc(X,Y,16*sc,0,7);cx.stroke()}}
    cx.fillStyle='#efe6d6';cx.font=`600 ${13*dp}px Rubik,sans-serif`;cx.fillText(n.name,X+8*sc+4*dp,Y+4*dp);
  }
  airEl.innerHTML=`airtime <b>${S.air.toFixed(1)} s</b> · ${S.msgs} msgs`;
}
cv.addEventListener('click',e=>{const r=cv.getBoundingClientRect(),x=(e.clientX-r.left)/r.width*W,y=(e.clientY-r.top)/r.height*H;
  const n=runners().sort((a,b)=>Math.hypot(a.x-x,a.y-y)-Math.hypot(b.x-x,b.y-y))[0];if(n&&Math.hypot(n.x-x,n.y-y)<30)select(n.id)});

// ---------- console panel ----------
const esc=s=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
function drawCP(){
  const rows=runners().map(r=>{const v=CPV.team[r.name];const st=v?v.st:'?';const age=v?Math.max(0,Math.round((S.t-v.ts)/60)):null;
    const miss=S.roll&&!S.roll.ans.has(r.name);
    return `<li data-id="${esc(r.id)}" class="${r.id===S.sel?'sel':''} ${st==='HELP'||miss&&S.t-S.roll.at>90?'hl':''}"><span class="dot" style="background:var(${ST[st]||'--out'})"></span>
    <span><span class="nm">${esc(r.name)}<em title="signed by their radio's key (new)">✓</em></span><br><span class="meta">${v?`${esc(st)}${v.note?' · '+esc(v.note):''} · ${age} min ago · ${v.hop} hop${v.hop===1?'':'s'}`:'not heard yet'}</span></span>
    <span class="meta">${S.roll?(S.roll.ans.has(r.name)?'answered':'waiting'):''}</span></li>`}).join('');
  rosterEl.innerHTML=(cpToast?`<li style="background:#12402a;cursor:default"><span></span><span>${esc(cpToast)}</span><span></span></li>`:'')+rows;
  alertsEl.innerHTML=CPV.alerts.filter(a=>!a.done).map((a,i)=>`<div class="alert"><h3>${a.kind==='h'?'NEED HELP':'Report'} · ${esc(a.name)}</h3>
    <p>${esc(a.note)}${a.acks.length?'<br>'+a.acks.map(esc).join(' · '):''}</p><div class="row">
    ${a.kind==='h'&&!a.acks.some(x=>x.startsWith('Command post'))?`<button data-ack="${esc(a.name)}">Acknowledge</button><button data-send="${esc(a.name)}">Send nearest runner</button>`:''}
    <button data-done="${esc(a.name)}|${a.kind}">Close</button></div></div>`).join('');
}
function drawTally(){
  const all=runners().length,got=S.roll.ans.size,el=tallyEl;el.hidden=false;
  el.innerHTML=`<div class="meta" style="font-size:15px">Roll call #${S.roll.seq}: <b>${got} of ${all}</b> answered · ${Math.round(S.t-S.roll.at)} s</div><div class="bar"><i style="width:${got/all*100}%"></i></div>`;
  cpReEl.hidden=got>=all||S.t-S.roll.at<45;
}
const rosterEl=document.getElementById('roster'),alertsEl=document.getElementById('alerts'),tallyEl=document.getElementById('tally'),cpReEl=document.getElementById('cpRe');
rosterEl.addEventListener('click',e=>{const li=e.target.closest('li[data-id]');if(li)select(li.dataset.id)});
alertsEl.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;
  if(b.dataset.ack){transmit(N('CP'),`^K ${b.dataset.ack} ACK`,true);noteAck(b.dataset.ack,'Command post','ACK')}
  if(b.dataset.send){const v=N(b.dataset.send);const c=runners().filter(r=>r!==v&&!r.help).sort((a,b)=>d2(a,v)-d2(b,v))[0];
    if(c){v.responder=c.name;later(4,()=>{transmit(c,`^K ${v.name} ENRT`,true);c.goTo=v;c.st='MOVE'})}}
  if(b.dataset.done){const [n,k]=b.dataset.done.split('|');CPV.alerts.forEach(a=>{if(a.name===n&&a.kind===k)a.done=true})}
  drawCP()});
document.getElementById('cpRoll').onclick=()=>{S.seq++;S.roll={seq:S.seq,at:S.t,ans:new Set()};transmit(N('CP'),`^R ${S.seq}`);drawCP()};
cpReEl.onclick=()=>{const miss=runners().filter(r=>!S.roll.ans.has(r.name)).map(r=>r.name);
  transmit(N('CP'),`^R ${S.roll.seq} ${miss.join(',')}`,true)};

// ---------- handheld ----------
const stsEl=document.getElementById('sts'),preEl=document.getElementById('pre'),matesEl=document.getElementById('mates'),banEl=document.getElementById('ban');
stsEl.innerHTML=['OK','MOVE','RALLY','OUT'].map(s=>`<button data-st="${s}">${s}</button>`).join('');
preEl.innerHTML=PRE.map(([k,t])=>`<button data-pre="${k}">${t}</button>`).join('');
stsEl.onclick=e=>{const b=e.target.closest('button');if(b){sendStatus(N(S.sel),b.dataset.st);drawDev()}};
preEl.onclick=e=>{const b=e.target.closest('button');if(b){sendPreset(N(S.sel),b.dataset.pre);drawDev()}};
let banT;function banner(k,t){banEl.className='banner on '+k;banEl.textContent=t;clearTimeout(banT);banT=setTimeout(()=>banEl.className='banner',9000)}
function drawDev(){
  const me=N(S.sel);document.getElementById('who').textContent=me.name+"'s T-Deck Plus";
  document.getElementById('sb1').textContent='MC '+me.name+' · Ridge-7';
  document.getElementById('sb2').textContent=ll(me.x,me.y).join(', ');
  for(const b of stsEl.children)b.classList.toggle('on',b.dataset.st===me.st);
  const mts=Object.entries(me.mates).filter(([n])=>n!=='CP');
  matesEl.innerHTML=mts.length?mts.map(([n,v])=>`<li><span class="dot" style="background:var(${ST[v.st]||'--out'})"></span><b>${esc(n)}</b><span>${esc(v.st)} · ${dist(me,v.xy)} · ${Math.round((S.t-v.ts)/60)} min</span></li>`).join(''):'<li>Nobody heard yet</li>';
}
function select(id){S.sel=id;banEl.className='banner';drawDev();drawCP()}
// hold-to-send NEED HELP
const helpEl=document.getElementById('help'),fill=helpEl.querySelector('i');let hold=null;
const startHold=e=>{e.preventDefault();const t0=performance.now();hold=setInterval(()=>{const p=(performance.now()-t0)/1500;fill.style.width=Math.min(100,p*100)+'%';
  if(p>=1){stopHold();sendHelp(N(S.sel),'pressed on handheld');drawDev()}},30)};
const stopHold=()=>{clearInterval(hold);hold=null;fill.style.width='0'};
helpEl.addEventListener('pointerdown',startHold);['pointerup','pointerleave','pointercancel'].forEach(x=>helpEl.addEventListener(x,stopHold));
helpEl.addEventListener('keydown',e=>{if((e.key===' '||e.key==='Enter')&&!hold&&!e.repeat)startHold(e)});helpEl.addEventListener('keyup',stopHold);

// ---------- log ----------
const logEl=document.getElementById('log');
function logLine(who,line,isNew,reach,lost){
  const li=document.createElement('li');
  li.innerHTML=`<span class="t">${hms(S.t)}</span><span class="w">${esc(who)}</span><span class="l ${isNew?'nw':''} ${line.startsWith('^H')?'h':''}">${esc(line)}${isNew?' · new':''}</span><span class="r ${lost?'lost':''}">${esc(reach)}</span>`;
  logEl.prepend(li);while(logEl.children.length>200)logEl.lastChild.remove();
}

// ---------- scenarios ----------
document.querySelector('.scen').onclick=e=>{const b=e.target.closest('button');if(!b)return;const s=b.dataset.s;
  if(s==='reset'){start();return}
  if(s==='fall'){const d=N('Diego');d.x=470;d.y=258;d.pi=4;select('Lena');later(2,()=>sendHelp(d,'fell at the ford'))}
  if(s==='roll')document.getElementById('cpRoll').click();
  if(s==='rep'){const r=N('R2');r.on=!r.on;b.textContent=r.on?'Knock out repeater R2':'Bring back repeater R2'}
  if(s==='join'&&!N('Mia')){const m=run('Mia',[[125,525],[220,600],[360,610],[240,570]],1.2);S.nodes.push(m);select('Mia');
    banner('info','Mia typed one code: HXR7-K2QF-9MZD-TLW4… (the team name rides inside it)');
    later(3,()=>{transmit(m,'^S OK joined');m.lastTx=S.t})}
  drawCP()};
const playEl=document.getElementById('play'),spdEl=document.getElementById('spd'),lossEl=document.getElementById('loss'),clockEl=document.getElementById('clock'),airEl=document.getElementById('air'),smartEl=document.getElementById('smart'),autoAnsEl=document.getElementById('autoAns'),retryEl=document.getElementById('retry');
playEl.onclick=()=>{S.play=!S.play;playEl.textContent=S.play?'Pause':'Play';playEl.setAttribute('aria-pressed',S.play)};
lossEl.oninput=()=>document.getElementById('lossv').textContent=lossEl.value+'%';
function start(){S=fresh();freshCP();logEl.innerHTML='';paintTerrain();
  // everyone checks in at the start
  runners().forEach((r,i)=>later(1+i*4,()=>{const [la,lo]=ll(r.x,r.y);transmit(r,`^P ${la},${lo} OK`);r.lastTx=S.t;r.lastTxXY=[r.x,r.y]}));
  select('Diego');document.querySelector('[data-s=rep]').textContent='Knock out repeater R2';tallyEl.hidden=true;}
for(const k in ST)COL[k]=css(ST[k]);
setInterval(()=>{drawCP();drawDev()},1000);
start();fit();requestAnimationFrame(tick);
document.fonts&&document.fonts.ready.then(paintTerrain);
}
