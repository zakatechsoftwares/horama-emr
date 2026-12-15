import NextAuth from "next-auth";
import runtimeConfig from "../../../../lib/runtime.cjs";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const handler=async(request,context)=>{
  const options=runtimeConfig.configuration().options;
  const cookie="__Host-zak-invitation";
  const invite=request.nextUrl.pathname==="/api/auth/callback/google" && request.cookies.get(cookie)?.value;
  if(!invite)return NextAuth(options)(request,context);
  const callbacks={...options.callbacks,jwt:args=>options.callbacks.jwt(args,invite)};
  const response=await NextAuth({...options,callbacks})(request,context);
  response.headers.append("Set-Cookie",cookie+"=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0");
  return response;
};
export {handler as GET,handler as POST};
