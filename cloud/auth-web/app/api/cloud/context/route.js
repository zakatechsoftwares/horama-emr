import {getToken} from "next-auth/jwt";
import runtimeConfig from "../../../../lib/runtime.cjs";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function GET(request){
 try{
  const token=await getToken({req:request,secret:process.env.NEXTAUTH_SECRET,secureCookie:true});
  if(typeof token?.cloudAccessToken!=="string"||token.cloudExpiresAt<=Math.floor(Date.now()/1000))return Response.json({error:"Sign-in required"},{status:401,headers:{"Cache-Control":"no-store"}});
  const data=await runtimeConfig.configuration().tenant.run({authorization:"Bearer "+token.cloudAccessToken,hospitalId:request.headers.get("x-hospital-id")},async(tx,scope)=>({hospitalId:scope.hospitalId,role:scope.role,status:scope.status}));
  return Response.json(data,{headers:{"Cache-Control":"no-store"}});
 }catch(e){return Response.json({error:"Hospital context unavailable"},{status:[400,401,403].includes(e.status)?e.status:500,headers:{"Cache-Control":"no-store"}});}
}
