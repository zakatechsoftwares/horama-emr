import {portalHttp} from "../../../../../lib/portal-http.js";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function POST(req){return portalHttp().imagingIngest(req);}
