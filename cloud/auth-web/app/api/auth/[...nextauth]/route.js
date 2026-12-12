import NextAuth from "next-auth";
import runtimeConfig from "../../../../lib/runtime.cjs";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const handler=(request,context)=>NextAuth(runtimeConfig.configuration().options)(request,context);
export {handler as GET,handler as POST};
