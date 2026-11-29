// Hoptics testers' page: the builds, Wi-Fi over USB and the log recorder. MIT licence.
"use strict";
const $=id=>document.getElementById(id),sleep=ms=>new Promise(r=>setTimeout(r,ms));
const el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e;};
// the builds: builds.json beside this page says what each role is and gives each image's SHA-256. The images themselves
// come from hoptics-mc, by board and role (both checked against the lists here), at one exact commit (builds.json's
// "images", the same one the manifests name): a later build can't take the place of the ones listed here
const REPO="https://raw.githubusercontent.com/Languskhan/hoptics-mc/",BOARDS=["v4","v4r8"],ROLES=["companion-ble","companion-usb","repeater","observer","kiss"];
fetch("builds.json",{cache:"no-store"}).then(r=>r.json()).then(d=>{
  const box=$("builds");box.textContent="";
  if(!/^[0-9a-f]{40}$/.test(d.images))throw new Error("images");
  const RAW=REPO+d.images+"/";
  for(const bid of BOARDS){
    const b=(d.boards||{})[bid];if(!b)continue;
    const c=el("article","card"),h=el("h3",null,b.title);h.append(el("span","tag mono","EXPERIMENTAL"));
    const lab=el("label","role","Role "),sel=document.createElement("select");
    for(const r of ROLES)if(d.roles[r]&&b.sha256[r]){const o=el("option",null,d.roles[r].name);o.value=r;sel.append(o);}
    lab.append(sel);
    const note=el("p","desc"),st=el("p","desc"),tryh=el("p","desc","Things to try:"),ul=el("ul");
    const acts=el("div","acts"),ins=document.createElement("esp-web-install-button"),btn=el("button","btn","Install");btn.slot="activate";ins.append(btn);acts.append(ins);
    const dl=el("p","dl"),a=el("a",null,"Download the file"),sha=document.createTextNode(""),up=el("a",null,"update file");dl.append(a,sha,document.createTextNode(" · For a board already on this firmware: "),up);
    c.append(h,el("p","ver mono","build "+String(d.commit).slice(0,7)+" · "+d.date),lab,note,st,tryh,ul,acts,dl);
    const set=()=>{const r=sel.value,R=d.roles[r];if(!ROLES.includes(r)||!R)return;
      note.textContent=R.note;st.textContent=R.status;ul.textContent="";for(const t of R.try||[])ul.append(el("li",null,t));
      ins.setAttribute("manifest",bid+"-"+r+".json");a.href=RAW+bid+"/"+r+".factory.bin";up.href=RAW+bid+"/"+r+".update.bin";
      sha.textContent=" (goes on at address 0x0) · SHA-256 "+b.sha256[r];};
    sel.onchange=set;set();box.append(c);
  }
  if(!box.children.length)box.append(el("p","sub","Nothing to test right now."));
}).catch(()=>{$("builds").textContent="The list didn't load. Reload the page.";});

// one USB serial port at a time
async function openPort(say){
  if(!("serial" in navigator)){say("This needs Chrome or Edge on a computer.");return null;}
  try{const p=await navigator.serial.requestPort();await p.open({baudRate:115200});return p;}
  catch(e){say("No board chosen, or its port is in use (close other serial tools and the installer window).");return null;}
}
// Wi-Fi over USB (Hoptics-MC Lite's "hx" commands). Only lines the board starts with "hx:" are shown, as text
const out=$("wfout");
async function hx(cmds){
  const port=await openPort(t=>out.textContent=t);if(!port)return;
  const dec=new TextDecoderStream(),closed=port.readable.pipeTo(dec.writable).catch(()=>{}),rd=dec.readable.getReader(),w=port.writable.getWriter(),enc=new TextEncoder();
  let buf="";const got=[];
  (async()=>{try{for(;;){const{value,done}=await rd.read();if(done)break;buf+=value;let i;
    while((i=buf.indexOf("\n"))>=0){const l=buf.slice(0,i).trim();buf=buf.slice(i+1);if(l.startsWith("hx:"))got.push(l.slice(3).trim());}
    if(buf.length>4096)buf="";}}catch(e){}})();
  const send=async(c,ms)=>{const n=got.length;await w.write(enc.encode(c+"\r"));for(let t=0;t<ms&&got.length===n;t+=100)await sleep(100);return got.length>n;};
  try{
    out.textContent="Talking to the board…";
    let there=false;
    for(let i=0;i<10&&!there;i++)there=await send("hx help",1500); // it may still be starting
    if(!there)out.textContent="The board didn't answer. Is it running Hoptics-MC Lite from this page?";
    else{got.length=0;for(const c of cmds)await send(c,2500);await sleep(300);out.textContent=got.join("\n");}
  }finally{try{await rd.cancel();}catch(e){}await closed;try{w.releaseLock();await port.close();}catch(e){}}
}
// this computer's time zone as minutes east of UTC, for the board's clock (the board checks the range itself)
const tzNow=()=>String(-new Date().getTimezoneOffset());
const bytes=s=>new TextEncoder().encode(s).length,ctl=s=>/[\x00-\x1f\x7f]/.test(s);
$("wfsave").onclick=async()=>{
  const s=$("wfssid").value,pe=$("wfpass"),p=pe.value;
  if(!s||bytes(s)>32||ctl(s)){out.textContent="Enter the Wi-Fi name (up to 32 characters).";return;}
  if(ctl(p)||(p&&(bytes(p)<8||bytes(p)>63))){out.textContent="A Wi-Fi password is 8 to 63 characters (leave it empty for an open network).";return;}
  await hx(["hx tz "+tzNow(),"hx ssid "+s,"hx pass"+(p?" "+p:"")]);pe.value="";
};
$("wfstat").onclick=()=>hx(["hx status"]);
$("wftz").onclick=()=>hx(["hx tz "+tzNow()]);

// the log: everything the board prints, kept in this page until Stop, then saved as a text file. Lines that could
// carry an address, a PIN, a password or a key are left out
const logout=$("logout"),SECRET=/^hx:|\b(pin|pass|password|pwd|secret|token|ssid|code|user|username|jwt|auth)\b|key|\b\d{1,3}(\.\d{1,3}){3}\b/i,MAX=4*1024*1024;
let log=null;
$("logstart").onclick=async()=>{
  const port=await openPort(t=>logout.textContent=t);if(!port)return;
  const dec=new TextDecoderStream(),closed=port.readable.pipeTo(dec.writable).catch(()=>{}),rd=dec.readable.getReader();
  log={port,rd,closed,lines:[],size:0,left:0,buf:"",t0:Date.now()};
  $("logstart").disabled=true;$("logstop").disabled=false;logout.textContent="Recording… 0 lines";
  const L=log;
  const add=l=>{if(SECRET.test(l)){L.left++;return;}if(L.size>MAX)return;const s=((Date.now()-L.t0)/1000).toFixed(1)+"s  "+l;L.lines.push(s);L.size+=s.length+1;};
  try{for(;;){const{value,done}=await rd.read();if(done)break;L.buf+=value;let i;
    while((i=L.buf.indexOf("\n"))>=0){add(L.buf.slice(0,i).replace(/[\x00-\x08\x0b-\x1f\x7f]/g,""));L.buf=L.buf.slice(i+1);}
    if(L.buf.length>2048){add(L.buf.replace(/[\x00-\x1f\x7f]/g,""));L.buf="";}
    if(log===L)logout.textContent="Recording… "+L.lines.length+" lines";}}
  catch(e){if(log===L)logout.textContent="The board went away ("+L.lines.length+" lines so far). Press Stop to save what there is.";}
};
$("logstop").onclick=async()=>{
  const L=log;if(!L)return;log=null;
  try{await L.rd.cancel();}catch(e){}await L.closed;try{await L.port.close();}catch(e){}
  const head=["Hoptics tester log, "+new Date().toISOString(),"Browser: "+navigator.userAgent,"Lines left out (addresses, PINs, passwords): "+L.left,""];
  const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([head.concat(L.lines).join("\n")+"\n"],{type:"text/plain"}));
  a.download="hoptics-log-"+new Date().toISOString().slice(0,19).replace(/[:T]/g,"-")+".txt";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),10000);
  $("logstart").disabled=false;$("logstop").disabled=true;
  logout.textContent="Saved "+L.lines.length+" lines"+(L.left?" ("+L.left+" left out)":"")+". Look through the file, then send it.";
};
