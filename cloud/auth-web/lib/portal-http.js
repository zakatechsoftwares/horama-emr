import {getToken} from "next-auth/jwt";
import runtimeConfig from "./runtime.cjs";
import http from "../../server/portal-http.cjs";
export function portalHttp(){return http.createPortalHttp({origin:process.env.NEXTAUTH_URL,readToken:req=>getToken({req,secret:process.env.NEXTAUTH_SECRET,secureCookie:true}),getPortal:()=>runtimeConfig.configuration().portal,getClinical:()=>runtimeConfig.configuration().clinical,getImaging:()=>runtimeConfig.configuration().imaging});}
