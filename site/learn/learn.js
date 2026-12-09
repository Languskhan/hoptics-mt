// Hoptics Learn page: calculators, simulator, decoder, glossary search.
(()=>{
const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
// calculator
const P=[["Meshtastic Long Fast",11,250,1],["Meshtastic Long Moderate",11,125,4],["Meshtastic Long Turbo",11,500,4],["Meshtastic Medium Slow",10,250,1],["Meshtastic Medium Fast",9,250,1],["Meshtastic Medium Turbo",9,500,1],["Meshtastic Short Slow",8,250,1],["Meshtastic Short Fast",7,250,1],["Meshtastic Short Turbo",7,500,1],["MeshCore USA/Canada",7,62.5,1,"mc"],["Custom",9,125,1]];
const SNR={7:-7.5,8:-10,9:-12.5,10:-15,11:-17.5,12:-20};
const pre=$('#pre'),sf=$('#sf'),bw=$('#bw'),cr=$('#cr'),pl=$('#pl'),fw=$('#fw');
P.forEach((p,i)=>pre.add(new Option(p[0],i)));
for(let s=7;s<=12;s++)sf.add(new Option('SF'+s,s));
function fmt(ms){return ms>=1000?(ms/1000).toFixed(2)+' s':ms.toFixed(ms<10?2:0)+' ms'}
function calc(){
 const S=+sf.value,B=+bw.value*1000,C=+cr.value,L=Math.max(1,Math.min(255,+pl.value||1));
 const ts=Math.pow(2,S)/B,de=ts>=0.01638?1:0;
 const n=8+Math.max(Math.ceil((8*L-4*S+28+16)/(4*(S-2*de)))*(C+4),0);
 // preamble: Meshtastic always sends 16 symbols; MeshCore 1.16+ sends 32 at SF8 and below, 16 above (RadioLibWrappers.h)
 const np=fw.value==='mc'&&S<=8?32:16;$('#o-pre').textContent='Preamble used: '+np+' symbols.';
 const toa=((np+4.25)+n)*ts*1000;
 const sens=-174+10*Math.log10(B)+6+SNR[S];
 $('#o-toa').textContent=fmt(toa);$('#o-sym').textContent=ts<0.1?(ts*1000).toFixed(2)+' ms':fmt(ts*1000);
 const r=S*B/Math.pow(2,S)*4/(4+C);$('#o-rate').textContent=r>=1000?(r/1000).toFixed(2)+' kbps':Math.round(r)+' bps';
 $('#o-sens').textContent=sens.toFixed(1)+' dBm';$('#o-lb').textContent=(22-sens).toFixed(1)+' dB';
 $('#o-hops').textContent=fmt(toa*4);const pc=toa*4/600;$('#o-bar').style.width=Math.max(1,Math.min(100,pc))+'%';$('#o-pct').textContent=pc.toFixed(1)+'% of a minute';
}
pre.onchange=()=>{const p=P[pre.value];sf.value=p[1];bw.value=String(p[2]);cr.value=p[3];if(+pre.value<P.length-1)fw.value=p[4]||'mt';calc()};
[sf,bw,cr,pl,fw].forEach(e=>e.oninput=()=>{pre.value=P.length-1;calc()});
pre.value=0;pre.onchange();
// glossary
let set='all';const q=$('#gq');
function filt(){const t=q.value.trim().toLowerCase();let any=0;
 $$('.lx-gset').forEach(g=>{const on=set==='all'||g.dataset.set===set;let c=0;
  g.querySelectorAll('.lx-g').forEach(d=>{const m=on&&(!t||d.dataset.k.includes(t));d.hidden=!m;c+=m});g.hidden=!c;any+=c});
 $('#gnone').hidden=!!any}
q.oninput=filt;$$('.lx-gtabs button').forEach(b=>b.onclick=()=>{set=b.dataset.g;$$('.lx-gtabs button').forEach(x=>x.setAttribute('aria-pressed',x===b));filt()});

// ---------- stack table labels ----------
document.querySelectorAll('table.lx-stack').forEach(t=>{const h=[...t.tHead.rows[0].cells].map(c=>c.textContent);[...t.tBodies[0].rows].forEach(r=>[...r.cells].forEach((c,i)=>{if(c.tagName==='TD')c.dataset.l=h[i]}))});
const num=id=>parseFloat(document.getElementById(id).value)||0, el=id=>document.getElementById(id);
const on=(ids,f)=>{ids.forEach(i=>el(i).addEventListener('input',f));f()};
// ---------- dB ----------
on(['db-r'],()=>{const d=num('db-r'),p=Math.pow(10,d/10),r=Math.pow(10,d/20);el('db-v').textContent=(d>0?'+':'')+d+' dB';
 el('db-p').textContent=(p>=10?p.toFixed(0):p.toFixed(2))+'×';el('db-d').textContent=r.toFixed(2)+'×';el('db-e').textContent='0.16 W → '+(0.1585*p).toFixed(p<1?3:2)+' W'});
// ---------- line of sight ----------
on(['l-d','l-f','l-h1','l-h2','l-o','l-p','l-tx','l-g'],()=>{
 const d=Math.max(.1,num('l-d')),f=num('l-f'),h1=num('l-h1'),h2=num('l-h2'),o=num('l-o'),sens=num('l-p'),tx=num('l-tx'),g=num('l-g');
 const bulge=d*d*1000/(8*8495), fz=17.32*Math.sqrt((d/2)*(d/2)/((f/1000)*d)), mid=(h1+h2)/2, clr=mid-bulge-o;
 const fspl=20*Math.log10(d)+20*Math.log10(f)+32.44, rx=tx+g-fspl, m=rx-sens, hz=4.12*(Math.sqrt(h1)+Math.sqrt(h2));
 el('l-clr').textContent=clr.toFixed(1)+' m';el('l-fz').textContent=fz.toFixed(1)+' m';el('l-m').textContent=(m>0?'+':'')+m.toFixed(1)+' dB';
 const need=0.6*fz; let s;
 if(d>hz) s='Beyond the radio horizon ('+hz.toFixed(0)+' km for these heights): the earth itself is in the way. Go higher.';
 else if(clr<0) s='Blocked: the obstacle and the earth\'s curve rise above the straight line. Raise an antenna or move it.';
 else if(clr<need) s='Partly blocked: the line is clear, but less than 60% of the Fresnel zone ('+need.toFixed(1)+' m) is. Expect several dB of extra loss.';
 else s='Clear: the line and 60% of the Fresnel zone are clear. Free-space received level about '+rx.toFixed(0)+' dBm.';
 if(d<=hz&&m<10) s+=' Margin is thin: rain, leaves and movement will make it come and go.';
 el('l-say').textContent=s;
 // drawing
 const W=600,H=240,base=196,top=Math.max(h1,h2,mid+fz,bulge+o)*1.12+1,Y=v=>base-v/top*176,X=t=>30+t*540;
 let g2='<defs><clipPath id="lclip"><rect x="0" y="0" width="600" height="'+base+'"/></clipPath></defs><g clip-path="url(#lclip)">';
 let fu='',fl='';for(let i=0;i<=40;i++){const t=i/40,lh=h1+(h2-h1)*t,r=17.32*Math.sqrt(d*t*d*(1-t)/((f/1000)*d));fu+=(i?' L':'M')+X(t).toFixed(1)+','+Y(lh+r).toFixed(1);fl=' L'+X(t).toFixed(1)+','+Y(lh-r).toFixed(1)+fl}
 g2+='<path d="'+fu+fl+' Z" fill="color-mix(in srgb,var(--cyan) 14%,transparent)" stroke="var(--cyan)" stroke-dasharray="4 4"/>';
 let p='M'+X(0)+','+base;for(let i=0;i<=40;i++){const t=i/40,b=4*t*(1-t)*bulge;p+=' L'+X(t).toFixed(1)+','+Y(b).toFixed(1)}p+=' L'+X(1)+','+base+' Z';
 g2+='<path d="'+p+'" fill="color-mix(in srgb,var(--mint) 25%,var(--panel))" stroke="var(--mint)"/>';
 const ob=bulge+o;if(o>0)g2+='<path d="M'+(X(.5)-40)+','+Y(bulge)+' Q'+X(.5)+','+(2*Y(ob)-Y(bulge))+' '+(X(.5)+40)+','+Y(bulge)+' Z" fill="color-mix(in srgb,var(--amber) 35%,var(--panel))" stroke="var(--amber)"/>';
 g2+='</g><line x1="0" y1="'+base+'" x2="600" y2="'+base+'" stroke="var(--line2)"/>';
 g2+='<line x1="'+X(0)+'" y1="'+Y(h1)+'" x2="'+X(1)+'" y2="'+Y(h2)+'" stroke="var(--cyan)" stroke-width="2"/>';
 g2+='<line x1="'+X(0)+'" y1="'+base+'" x2="'+X(0)+'" y2="'+Y(h1)+'" stroke="var(--text)" stroke-width="3"/><line x1="'+X(1)+'" y1="'+base+'" x2="'+X(1)+'" y2="'+Y(h2)+'" stroke="var(--text)" stroke-width="3"/>';
 g2+='<text x="'+(X(0)+6)+'" y="'+(Y(h1)-8)+'" fill="var(--soft)" font-size="12">A '+h1+' m</text><text x="'+(X(1)-6)+'" y="'+(Y(h2)-8)+'" text-anchor="end" fill="var(--soft)" font-size="12">B '+h2+' m</text>';
 g2+='<text x="300" y="222" text-anchor="middle" fill="var(--muted)" font-size="12">'+d+' km · earth curve '+bulge.toFixed(1)+' m at the middle · dashed: Fresnel zone</text>';
 el('l-svg').innerHTML=g2;
});
// ---------- chirp builder ----------
function chirp(){const sf=+el('c-sf').value,n=1<<sf,v=Math.min(+el('c-v').value,n-1);el('c-v').max=n-1;el('c-vv').textContent=v;
 const W=600,x0=50,x1=580,y0=20,y1=170,s=v/n;let d='',pen=false,prev=null;
 for(let i=0;i<=200;i++){const t=i/200,f=(s+t)%1,x=x0+t*(x1-x0),y=y1-f*(y1-y0);if(prev!==null&&f<prev)pen=false;d+=(pen?'L':'M')+x.toFixed(1)+','+y.toFixed(1);pen=true;prev=f}
 el('c-svg').innerHTML='<rect x="'+x0+'" y="'+y0+'" width="'+(x1-x0)+'" height="'+(y1-y0)+'" fill="var(--bg2)" stroke="var(--line2)"/>'+
 '<path d="'+d+'" fill="none" stroke="var(--cyan)" stroke-width="2.5"/><circle cx="'+x0+'" cy="'+(y1-s*(y1-y0))+'" r="5" fill="var(--amber)"/>'+
 '<text x="'+(x0-8)+'" y="'+(y0+10)+'" text-anchor="end" fill="var(--muted)" font-size="11">top</text><text x="'+(x0-8)+'" y="'+y1+'" text-anchor="end" fill="var(--muted)" font-size="11">bottom</text>'+
 '<text x="'+x1+'" y="190" text-anchor="end" fill="var(--muted)" font-size="12">one symbol: '+(n/125).toFixed(2)+' ms at 125 kHz →</text>';
 el('c-bits').textContent='Value '+v+' of '+n+' possible = bits '+v.toString(2).padStart(sf,'0')+' (starts '+(s*100).toFixed(0)+'% up the band)'}
el('c-sf').addEventListener('change',chirp);el('c-v').addEventListener('input',chirp);chirp();
// ---------- SNR ----------
const LIM={7:-7.5,8:-10,9:-12.5,10:-15,11:-17.5,12:-20};
on(['s-sf','s-v'],()=>{const sf=+el('s-sf').value,v=num('s-v'),m=v-LIM[sf];el('s-bar').style.left=Math.max(0,Math.min(100,(m+5)/25*100))+'%';
 el('s-say').innerHTML='<b>'+(m>=0?m.toFixed(1)+' dB of margin':'Below the limit by '+(-m).toFixed(1)+' dB')+'</b> (SF'+sf+' decodes down to '+LIM[sf]+' dB). '+
 (m<0?'Packets at this level mostly fail.':m<5?'Fragile: expect drop-outs when anything changes.':m<10?'Usable, with some room to spare.':'Solid. You could even try a faster preset on this link.')});
// ---------- simulator ----------
const N=[['You',60,330,'c'],['Ben',300,385,'c'],['Fay',170,150,'c'],['Gus',430,170,'c'],['Cal',480,360,'c'],['Dee',650,395,'c'],['Eve',770,300,'c'],['Ana',845,85,'c'],
 ['R1',200,265,'r'],['R2',380,255,'r'],['R3',560,225,'r'],['R4',720,170,'r'],['R5',575,90,'r']];
const EXTRA=[['R2b',405,275,'r'],['R3b',585,248,'r']];
let mode='mt',busy=false,lastPath=null;const RANGE=190;
const nodes=()=>el('sim-close').checked?N.concat(EXTRA):N;
const dist=(a,b)=>Math.hypot(a[1]-b[1],a[2]-b[2]);
function simulate(kind,hl,list,path){ // returns ordered tx events
 const L=list,src=0,dst=7,ev=[],q=[{t:0,n:src,h:hl,p:[],di:0}],seen=new Set([src]),sched=new Map(),cancel=new Set();let got=null;
 while(q.length){q.sort((a,b)=>a.t-b.t);const e=q.shift();if(cancel.has(e.n)&&e.n!==src)continue;ev.push(e);
  L.forEach((m,j)=>{if(j===e.n||dist(L[e.n],m)>RANGE)return;
   if(kind==='direct'){if(j===dst&&e.di>=path.length&&!got)got={t:e.t,h:path.length};
     if(path[e.di]===j)q.push({t:e.t+0.4,n:j,h:0,p:[],di:e.di+1});return}
   if(!seen.has(j)){seen.add(j);
     if(j===dst&&!got)got={t:e.t,h:kind==='mt'?hl-e.h:e.p.length,p:e.p};
     const rep=L[j][3]==='r';
     if(kind==='mt'&&e.h>0&&j!==dst){const snr=1-dist(L[e.n],m)/RANGE;q.push({t:e.t+0.15+Math.random()*(0.25+snr),n:j,h:e.h-1,p:[]});sched.set(j,1)}
     if(kind==='mc'&&rep)q.push({t:e.t+0.15+Math.random()*0.6,n:j,h:0,p:e.p.concat(j)});
   } else if(kind==='mt'&&sched.has(j)&&L[j][3]!=='r'&&!ev.some(x=>x.n===j))cancel.add(j);
  });
 }
 return{ev,got}}
const air={mt:682,mc:265};
function drawNet(lit){const L=nodes();let s='';
 L.forEach((a,i)=>L.forEach((b,j)=>{if(j>i&&dist(a,b)<=RANGE)s+='<line class="lx-lk" x1="'+a[1]+'" y1="'+a[2]+'" x2="'+b[1]+'" y2="'+b[2]+'"/>'}));
 s+='<g id="rings"></g>';
 L.forEach((a,i)=>{const r=a[3]==='r',c='lx-n'+(r?' lx-rp':'')+(mode==='mc'&&!r?'':'');
  s+=(r?'<rect class="'+c+'" id="nd'+i+'" x="'+(a[1]-14)+'" y="'+(a[2]-14)+'" width="28" height="28" rx="5"/>':'<circle class="'+c+(i===7?' lx-tgt':'')+'" id="nd'+i+'" cx="'+a[1]+'" cy="'+a[2]+'" r="15"/>')+
  '<text class="lx-nt" x="'+a[1]+'" y="'+(a[2]+(r?32:33))+'" text-anchor="middle">'+a[0]+'</text>'});
 el('sim-svg').innerHTML=s}
function play(res,kind){const L=nodes(),g=el('rings'),reduce=matchMedia('(prefers-reduced-motion:reduce)').matches,sc=reduce?0:900;busy=true;
 el('sim-tx').textContent='0';el('sim-ok').textContent='…';el('sim-hops').textContent='–';el('sim-air').textContent='–';let k=0;
 res.ev.forEach((e,i)=>setTimeout(()=>{k++;el('sim-tx').textContent=k;const a=L[e.n],nd=el('nd'+e.n);nd&&nd.classList.add('lx-on');
  L.forEach((b,j)=>{if(dist(a,b)<=RANGE){const x=el('nd'+j);x&&!x.classList.contains('lx-on')&&x.classList.add('lx-got')}});
  if(!reduce){const c=document.createElementNS('http://www.w3.org/2000/svg','circle');c.setAttribute('class','lx-ring');c.setAttribute('cx',a[1]);c.setAttribute('cy',a[2]);c.setAttribute('r',10);g.appendChild(c);
   c.animate([{r:10,opacity:1},{r:RANGE,opacity:0}],{duration:700,easing:'ease-out'}).onfinish=()=>c.remove()}
  if(kind==='mt'&&e.h!==undefined){const t=document.createElementNS('http://www.w3.org/2000/svg','text');t.setAttribute('class','lx-hl');t.setAttribute('x',a[1]+18);t.setAttribute('y',a[2]-16);t.textContent=e.h;el('sim-svg').appendChild(t)}
  if(i===res.ev.length-1)setTimeout(()=>finish(res,kind),reduce?0:700)},e.t*sc));
 if(!res.ev.length)finish(res,kind)}
function finish(res,kind){busy=false;const p=mode==='mt'?'mt':'mc';el('sim-ok').textContent=res.got?'Yes':'No';el('sim-hops').textContent=res.got?res.got.h:'–';
 const ms=res.ev.length*air[p];el('sim-air').textContent=(ms/1000).toFixed(1)+' s';
 let s;if(kind==='mt')s=res.got?'Delivered. Each label shows the hops left as that node sent it. Nodes that heard a neighbour relay first stayed quiet.':'Not delivered: the hop limit ran out before the message reached Ana. Raise the hop limit and send again.';
 else if(kind==='mc'){lastPath=res.got?res.got.p:null;s=res.got?'Flooded through every repeater. Ana\'s delivery report returns the path '+res.got.p.map(i=>nodes()[i][0]).join(' → ')+'. Now send again, direct.':'Not delivered.';el('sim-dir').hidden=!res.got}
 else s='Direct: only the '+lastPath.length+' repeaters on the learned path transmitted. Compare the count with the flood.';
 if(el('sim-close').checked&&mode==='mc'&&kind==='mc')s+=' The two extra repeaters each forwarded the flood too, adding transmissions without reaching anyone new.';
 el('sim-say').textContent=s}
el('sim-go').onclick=()=>{if(busy)return;drawNet();lastPath=null;el('sim-dir').hidden=true;play(simulate(mode,+el('sim-hl').value,nodes()),mode)};
el('sim-dir').onclick=()=>{if(busy||!lastPath)return;drawNet();play(simulate('direct',0,nodes(),lastPath),'direct')};
el('sim-hl').oninput=()=>el('sim-hlv').textContent=el('sim-hl').value;
el('sim-close').onchange=()=>{lastPath=null;el('sim-dir').hidden=true;drawNet()};
document.querySelectorAll('#t-sim .lx-seg button').forEach(b=>b.onclick=()=>{if(busy)return;mode=b.dataset.m;document.querySelectorAll('#t-sim .lx-seg button').forEach(x=>x.setAttribute('aria-pressed',x===b));
 el('sim-hl-w').hidden=mode!=='mt';el('sim-dir').hidden=true;lastPath=null;el('sim-go').textContent=mode==='mt'?'Send from You to Ana':'Send from You to Ana (flood)';drawNet()});
drawNet();
// ---------- compare ----------
el('cmp-go').onclick=()=>{const L=N,R=200;let a=[0,0],b=[0,0],c=[0,0];
 for(let i=0;i<R;i++){const x=simulate('mt',7,L);a[0]+=x.ev.length;a[1]+=!!x.got;const y=simulate('mc',0,L);b[0]+=y.ev.length;b[1]+=!!y.got;if(y.got){const z=simulate('direct',0,L,y.got.p);c[0]+=z.ev.length;c[1]+=!!z.got}}
 const row=(n,v,cl)=>'<tr><th class="'+cl+'">'+n+'</th><td class="lx-num">'+(v[0]/R).toFixed(1)+'</td><td class="lx-num">'+Math.round(v[1]/R*100)+'%</td></tr>';
 el('cmp-out').innerHTML=row('Meshtastic, managed flood',a,'lx-mtc')+row('MeshCore, first message (flood)',b,'lx-mcc')+row('MeshCore, after path learned (direct)',c,'lx-mcc')};
// ---------- MeshCore decoder ----------
const RT=['Transport flood','Flood','Direct','Transport direct'],PT=['REQ (request)','RESPONSE','TXT_MSG (text message)','ACK','ADVERT','GRP_TXT (group text)','GRP_DATA (group data)','ANON_REQ','PATH','TRACE','MULTIPART','CONTROL','reserved','reserved','reserved','RAW_CUSTOM'];
on(['d-hex'],()=>{const raw=el('d-hex').value.replace(/[^0-9a-f]/gi,''),b=[];for(let i=0;i+1<raw.length;i+=2)b.push(parseInt(raw.substr(i,2),16));
 const rows=[];const add=(k,v)=>rows.push([k,v]);
 if(!b.length){add('Error','Enter some hex bytes.')}else{let i=0;const h=b[i++];add('Header byte','0x'+h.toString(16).padStart(2,'0').toUpperCase()+' = '+h.toString(2).padStart(8,'0'));
  add('Route type (bits 0–1)',RT[h&3]);add('Payload type (bits 2–5)',PT[(h>>2)&15]);add('Version (bits 6–7)','v'+((h>>6)+1)+((h>>6)?' (future version)':''));
  if((h&3)===0||(h&3)===3){if(b.length<i+4){add('Error','Too short for transport codes.')}else{add('Transport codes',b.slice(i,i+4).map(x=>x.toString(16).padStart(2,'0')).join(' '));i+=4}}
  if(i<b.length){const pl=b[i++],hops=pl&63,hs=(pl>>6)+1;add('Path length byte',hops+' hop'+(hops===1?'':'s')+', '+(hs===4?'reserved size':hs+'-byte hashes'));
   if(hs<4){const n=hops*hs,p=b.slice(i,i+n);if(p.length<n)add('Error','Path is cut short.');else{const g=[];for(let k=0;k<p.length;k+=hs)g.push(p.slice(k,k+hs).map(x=>x.toString(16).padStart(2,'0').toUpperCase()).join(''));add('Path (repeater hashes)',g.join(' → ')||'(empty: no repeaters yet)');i+=n}}
   add('Payload',(b.length-i)+' bytes'+((b.length-i)>184?' (over the 184-byte limit)':''))}}
 el('d-out').querySelector('tbody').innerHTML=rows.map(r=>'<tr><th>'+r[0]+'</th><td class="lx-num">'+String(r[1]).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]))+'</td></tr>').join('')});
// ---------- coax ----------
const CAB=[['LMR-600',450,1.7,900,2.5],['LMR-400',450,2.7,900,3.9],['LMR-240',450,5.3,900,7.6],['LMR-195',450,7.8,900,11.1],['RG-8X (Belden 9258)',400,6.6,900,10.7],['RG-58 (Belden 8240)',400,8.4,900,13.7],['RG-174 (Belden 7805)',450,15.2,900,22.0]];
CAB.forEach((c,i)=>el('x-cab').add(new Option(c[0],i)));el('x-cab').value=1;
on(['x-cab','x-len','x-u','x-f','x-tx','x-c','x-cl','x-a','x-g'],()=>{const c=CAB[+el('x-cab').value],f=num('x-f'),k=Math.log(c[4]/c[2])/Math.log(c[3]/c[1]),per100=c[4]*Math.pow(f/c[3],k);
 const ft=el('x-u').value==='m'?num('x-len')*3.2808:num('x-len'),cable=per100*ft/100,tot=cable+num('x-c')*num('x-cl')+num('x-a'),left=Math.pow(10,-tot/10),eirp=num('x-tx')-tot+num('x-g');
 el('x-loss').textContent=tot.toFixed(2)+' dB';el('x-left').textContent=Math.round(left*100)+'%';el('x-eirp').textContent=eirp.toFixed(1)+' dBm';el('x-bar').style.width=(left*100)+'%';
 el('x-say').textContent=c[0]+': '+per100.toFixed(1)+' dB per 100 ft at '+f+' MHz, so '+cable.toFixed(2)+' dB for this run. EIRP '+(Math.pow(10,eirp/10)/1000).toFixed(2)+' W. The same '+tot.toFixed(1)+' dB is lost from every signal the repeater hears.'});
// ---------- SWR ----------
on(['w-s','w-rl'],()=>{const s=Math.max(1,num('w-s')),g=(s-1)/(s+1),rl=g>0?-20*Math.log10(g):Infinity,ml=-10*Math.log10(1-g*g);
 el('w-ret').textContent=isFinite(rl)?rl.toFixed(1)+' dB':'∞';el('w-pct').textContent=(g*g*100).toFixed(1)+'%';el('w-ml').textContent=ml.toFixed(2)+' dB';
 const r=parseFloat(el('w-rl').value);el('w-cab').textContent=r>0?'Cable test: '+r+' dB return loss with the far end open means about '+(r/2).toFixed(2)+' dB of cable loss one way.':'Tip: enter an open-ended cable reading to get its one-way loss (half the return loss).'});
// ---------- problem picker ----------
document.querySelectorAll('.lx-pick button').forEach(b=>b.onclick=()=>{document.querySelectorAll('.lx-pick button').forEach(x=>x.setAttribute('aria-pressed',x===b));const p=b.dataset.p;
 document.querySelectorAll('.lx-prob').forEach(a=>a.hidden=!(p==='all'||a.dataset.p.split(' ').includes(p)))});

el('go-mc').onclick=()=>{document.querySelector('#t-sim .lx-seg button[data-m=mc]').click();el('t-sim').scrollIntoView({behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth'})};
})();
