"use client";
import {useEffect,useRef,useState} from "react";
let sdk:Promise<any>|undefined;
function script(file:string){
  return new Promise<void>((resolve,reject)=>{
    const tag=document.createElement("script");
    tag.src="/digitalpersona/"+file;
    tag.onload=()=>resolve();
    tag.onerror=()=>reject(Error("Reader software unavailable"));
    document.head.appendChild(tag);
  });
}
function loadReader(){
  return sdk ??= script("websdk.client.ui.js").then(()=>script("fingerprint.sdk.js"))
    .then(()=> (window as any).Fingerprint).catch(e=>{sdk=undefined;throw e});
}
export default function DigitalPersona({onCapture}:{onCapture:(image:string|null)=>void}){
  const cancel=useRef<null|(()=>void)>(null);
  const [state,set]=useState("Ready");
  useEffect(()=>()=>cancel.current?.(),[]);
  async function scan(){
    if(cancel.current)return;
    onCapture(null);
    set("Reading");
    let api:any,device:string|undefined,closed=false;
    function stop(){
      if(device && api) Promise.resolve(api.stopAcquisition(device)).catch(()=>{});
    }
    function finish(message?:string){
      if(closed)return;
      closed=true;
      clearTimeout(timer);
      cancel.current=null;
      if(api) api.onSamplesAcquired=api.onDeviceDisconnected=api.onErrorOccurred=api.onCommunicationFailed=undefined;
      stop();
      if(message)set(message);
    }
    cancel.current=()=>finish();
    const timer=setTimeout(()=>finish("Timed out. Try again."),30000);
    const failed=()=>finish("Check the HID driver, local agent and reader. Try again or use paper.");
    try{
      const hid=await loadReader();
      if(closed)return;
      api=new hid.WebApi();
      api.onCommunicationFailed=api.onDeviceDisconnected=api.onErrorOccurred=failed;
      const devices=await api.enumerateDevices();
      if(closed)return;
      if(devices.length!==1 || !devices[0])return finish("Connect exactly one DigitalPersona reader.");
      device=devices[0];
      api.onSamplesAcquired=(event:any)=>{
        if(closed || (event.deviceId && event.deviceId!==device))return;
        try {
          const raw=JSON.parse(event.samples)[0];
          if(typeof raw!=="string" || raw.length>1399900 || !raw.startsWith("iVBORw0KGgo"))return failed();
          const png=raw.replace(/-/g,"+").replace(/_/g,"/");
          const image="data:image/png;base64,"+png.padEnd(Math.ceil(png.length/4)*4,"=");
          finish("Captured");
          onCapture(image);
        }catch{failed()}
      };
      await api.startAcquisition(hid.SampleFormat.PngImage,device);
      if(closed)stop();
    }catch{failed()}
  }
  return <div>
    <button type="button" className="btn btn-secondary" disabled={state==="Reading"} onClick={scan}>Scan with DigitalPersona</button>
    <p role="status">{state==="Reading"?"Place thumb on reader":state}</p>
    {state==="Captured" && <button type="button" onClick={()=>{onCapture(null);set("Ready")}}>Discard scan</button>}
  </div>;
}
