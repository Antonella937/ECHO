"use strict";
const status=document.getElementById("status"), list=document.getElementById("kins"), refresh=document.getElementById("refresh");
let pending=null;
function render(message){
  list.replaceChildren();
  if(message.ok!==true || !Array.isArray(message.kins)){status.textContent="Could not read the attached Kins. Try again.";return;}
  const rows=message.kins.filter(k=>k && typeof k.name==="string");
  status.textContent=rows.length ? rows.length+" attached Kin"+(rows.length===1?"":"s") : "No Kins attached. Select Kins in this app's settings.";
  for(const k of rows){const li=document.createElement("li");li.textContent=k.name;list.appendChild(li);}
}
function request(){
  if(pending!==null)clearTimeout(pending);
  status.textContent="Checking this app's attached Kins…";
  refresh.disabled=true;
  if(window.parent===window){status.textContent="Open this preview inside Kindroid Apps to see attached Kins.";refresh.disabled=false;return;}
  pending=setTimeout(()=>{pending=null;refresh.disabled=false;status.textContent="Kindroid did not respond. Try refreshing.";},6000);
  window.parent.postMessage({kin:"kins"},"*");
}
window.addEventListener("message",event=>{
  if(event.source!==window.parent || !event.data || event.data.kin!=="kins")return;
  if(pending!==null){clearTimeout(pending);pending=null;}
  refresh.disabled=false;
  render(event.data);
});
refresh.addEventListener("click",request);
request();
