// Hoptics testers' page: Wi-Fi over USB and the log recorder (the builds are on the Download page's Testing tab). MIT licence.
"use strict";
const $=id=>document.getElementById(id),sleep=ms=>new Promise(r=>setTimeout(r,ms));
const el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e;};
// one USB serial port at a time
async function openPort(say){
  if(!("serial" in navigator)){say("This needs Chrome or Edge on a computer.");return null;}
  try{const p=await navigator.serial.requestPort();await p.open({baudRate:115200});return p;}
  catch(e){say("No board chosen, or its port is in use (close other serial tools and the installer window).");return null;}
}
// Wi-Fi over USB (Hoptics-MC Lite's "hx" commands). Only lines the board starts with "hx:" are shown, as text
const out=$("wfout");
// the node's page and PIN, from "hx status": a link only to the board's own address on this network (an IPv4
// address or its hoptics-xxxx.local name), never to anything else the serial line might say
const lk=$("wflink");
function showLink(lines){
  let addr="",pin="";
  for(const l of lines){
    const a=l.match(/^address https:\/\/((?:\d{1,3}\.){3}\d{1,3}|hoptics-[0-9a-f]{4,12}\.local)(?:\s|$)/);
    if(a&&(!/^\d/.test(a[1])||a[1].split(".").every(n=>+n<=255)))addr="https://"+a[1];
    const p=l.match(/^web pin (\d{6})$/);if(p)pin=p[1];
  }
  if(!addr)return false;
  const go=el("a","btn","Open the node's page");go.href=addr;go.target="_blank";go.rel="noopener noreferrer";
  const note=el("span","mono",(pin?"PIN "+pin+"  \u00b7  ":"")+addr);note.style.alignSelf="center";
  lk.replaceChildren(go,note);lk.hidden=false;return true;
}
async function hx(cmds,follow){
  lk.hidden=true;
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
    else{got.length=0;for(const c of cmds)await send(c,2500);await sleep(300);
      if(cmds.some(c=>c.startsWith("hx feed"))&&got.some(l=>/no such command/i.test(l)))got.push("The internet feed needs a newer build: install the latest from the Download page, then try again.");
      out.textContent=got.join("\n");
      if(!showLink(got)&&follow)for(let t=0;t<40&&!showLink(got);t++){await sleep(1500);if(t%4===3){got.length=0;await send("hx status",2500);out.textContent=got.join("\n");}}}
  }finally{try{await rd.cancel();}catch(e){}await closed;try{w.releaseLock();await port.close();}catch(e){}}
}
// this computer's time zone as minutes east of UTC, for the board's clock (the board checks the range itself)
const tzNow=()=>String(-new Date().getTimezoneOffset());
const bytes=s=>new TextEncoder().encode(s).length,ctl=s=>/[\x00-\x1f\x7f]/.test(s);
// the feed's commands: the server first when one is typed (a new radio has none), null when it can't be right
const feedCmds=need=>{const u=$("wfsrv").value.trim();
  if(u?!/^[\x21-\x7e]{1,95}$/.test(u):need){out.textContent="Enter your region's CoreScope server for the internet feed. Ask your local mesh group for its address.";return null;}
  return u?["hx feed server "+u,"hx feed on"]:["hx feed on"];};
$("wfsave").onclick=async()=>{
  const s=$("wfssid").value,pe=$("wfpass"),p=pe.value;
  if(!s||bytes(s)>32||ctl(s)){out.textContent="Enter the Wi-Fi name (up to 32 characters).";return;}
  if(ctl(p)||(p&&(bytes(p)<8||bytes(p)>63))){out.textContent="A Wi-Fi password is 8 to 63 characters (leave it empty for an open network).";return;}
  const fc=$("wffeed").checked?feedCmds(true):[];if(!fc)return;
  pe.value="";
  const c=["hx tz "+tzNow(),"hx ssid "+s,"hx pass"+(p?" "+p:""),"hx web on"].concat(fc);
  await hx(c.concat("hx status"),true);
};
$("wffeedon").onclick=()=>{const fc=feedCmds(false);if(fc)hx(fc.concat("hx status"));};
$("wffeedoff").onclick=()=>hx(["hx feed off","hx status"]);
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
