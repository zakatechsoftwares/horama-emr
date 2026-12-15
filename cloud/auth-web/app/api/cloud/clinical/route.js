import {portalHttp} from "../../../../lib/portal-http.js";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function GET(req){return portalHttp().clinicalRead(req);}
export async function POST(req){return portalHttp().clinicalAction(req);}
