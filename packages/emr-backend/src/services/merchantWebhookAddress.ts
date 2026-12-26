import {isIP} from "node:net";

// Railway's public edge overwrites X-Real-IP. Outside Railway only the socket
// peer is trusted. Never derive the budget from a forwarded address chain.
export function webhookAddress(peer:string|undefined,realIP:string|undefined,railway:boolean):string {
  const address=railway?realIP:peer;
  if(!address||address.includes("%"))return "unknown";
  switch(isIP(address)){
    case 4:return address;
    case 6:return new URL("http://["+address+"]").hostname.slice(1,-1);
    default:return "unknown";
  }
}
