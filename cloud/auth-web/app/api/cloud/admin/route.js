import {portalHttp} from "../../../../lib/portal-http.js";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function GET(request){return portalHttp().overview(request);}
export async function POST(request){return portalHttp().action(request);}
