import {isIP} from "node:net";

// Railway's public edge overwrites X-Real-IP. Outside Railway only the socket
// peer is trusted. Never derive the budget from a forwarded address chain.
export function webhookAddress(peer:string|undefined,realIP:string|undefined,railway:boolean):string {
  const address=railway?realIP:peer;
  if(!address||address.includes("%"))return "unknown";
  switch(isIP(address)){
    case 4:return address;
    case 6:{
      const canonical=new URL("http://["+address+"]").hostname.slice(1,-1);
      const mapped=/^::ffff:([a-f0-9]+):([a-f0-9]+)$/.exec(canonical);
      if(mapped)return mapped.slice(1).flatMap(v=>[parseInt(v,16)>>8,parseInt(v,16)&255]).join(".");
      const [left,right]=canonical.split("::");
      const first=left?left.split(":"):[],last=right?right.split(":"):[];
      const groups=[...first,...Array(8-first.length-last.length).fill("0"),...last];
      return groups.slice(0,4).join(":")+"::/64";
    }
    default:return "unknown";
  }
}
