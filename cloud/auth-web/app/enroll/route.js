import {NextResponse} from "next/server";
import {hospitalSignInPath,isHospitalSlug} from "../../lib/hospital-sign-in.mjs";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"no-store","Referrer-Policy":"same-origin","Content-Security-Policy":"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'"};
export function GET(){
 return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Accept invitation | Zakatech EMR Cloud</title>
<style>body{font:17px/1.6 system-ui;background:#eff6f6;color:#12343d}main{margin:10vh auto;max-width:440px;background:white;border-radius:20px;padding:32px}input,button{display:block;padding:14px;width:100%;box-sizing:border-box;margin:12px 0;border-radius:8px;border:1px solid #789}button{background:#106862;color:white;font-weight:bold;cursor:pointer}</style>
<main>Zakatech EMR Cloud<h1>Accept your invitation</h1><p>Enter your single-use invitation, then sign in with the Google account your hospital invited.</p><form method="post" autocomplete="off"><label>Invitation code<input type="password" name="invite" required maxlength="43" minlength="43" autocomplete="off"></label><button>Continue to sign in</button></form></main></html>`,{headers:{...headers,"Content-Type":"text/html; charset=utf-8"}});
}
export async function POST(request){
 const origin=new URL(process.env.NEXTAUTH_URL).origin;
 if(!origin||request.headers.get("origin")!==origin||request.headers.get("content-type")?.split(";")[0]!=="application/x-www-form-urlencoded")return new Response(null,{status:403,headers});
 const invite=(await request.formData()).get("invite");
 if(typeof invite!=="string"||!/^[A-Za-z0-9_-]{43}$/.test(invite))return new Response("Invalid invitation format",{status:400,headers});
 const site=new URL(request.url).searchParams.get("site");
 const path=isHospitalSlug(site)?hospitalSignInPath(site):"/api/auth/signin?callbackUrl=%2Fhospital";
 const response=NextResponse.redirect(new URL(path,origin),303);
 response.headers.set("Cache-Control","no-store");
 response.cookies.set("__Host-zak-invitation",invite,{secure:true,httpOnly:true,sameSite:"lax",path:"/",maxAge:900});
 return response;
}
