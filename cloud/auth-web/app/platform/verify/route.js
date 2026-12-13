import {getToken} from "next-auth/jwt";
import runtime from "../../../lib/runtime.cjs";
import {createHmac,randomUUID} from "node:crypto";
export const dynamic="force-dynamic";
export async function POST(req){
 const origin="https://cloud-operator-staging.up.railway.app";
 const t=await getToken({req,secret:process.env.NEXTAUTH_SECRET,secureCookie:true});
 if(req.headers.get("origin")!==process.env.NEXTAUTH_URL||t?.method!=="GOOGLE"||!t.cloudAccessToken||!process.env.GOOGLE_HANDOFF)return new Response("Fresh Google sign-in required",{status:403});
 const p=runtime.configuration().tenant.authenticate("Bearer "+t.cloudAccessToken);
 const proof=Buffer.from(JSON.stringify({id:p.identityId,sid:p.sessionId,nonce:randomUUID(),exp:Date.now()+45000,aud:origin})).toString('base64url');
 const signature=createHmac("sha256",process.env.GOOGLE_HANDOFF).update(proof).digest('hex');
 const nonce=randomUUID();
 return new Response(`<!doctype html><meta name="referrer" content="origin"><form method="post" action="${origin}/begin"><input type="hidden" name="proof" value="${proof}.${signature}"><button>Continue to verification</button></form><script nonce="${nonce}">document.forms[0].submit()</script>`,{headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","Content-Security-Policy":`default-src 'none'; frame-ancestors 'none'; script-src 'nonce-${nonce}'; form-action ${origin}`}})
}