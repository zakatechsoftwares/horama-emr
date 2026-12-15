// The clinical and department screens of this older Cloud site are retired: hospitals now use
// client-horama's own screens on Cloud (cloud-horama-web). This site keeps only what those screens
// don't have yet: Zakatech's platform overview, the hospital admin portal (profile, logo, plan),
// onboarding, and sign-in. Everything else goes to the Horama screens. Redirects are temporary (307)
// so this can be reverted by removing this file.
import { NextResponse } from "next/server";

const HORAMA = (process.env.NEXT_PUBLIC_HORAMA_WEB_URL || "https://cloud-horama-web-staging.up.railway.app").replace(/\/+$/, "");
const KEEP = ["/login", "/platform", "/hospital", "/setup", "/enroll", "/api", "/_next"];

export function middleware(req) {
  const { pathname } = req.nextUrl;
  if (pathname === "/" || KEEP.some((p) => pathname === p || pathname.startsWith(p + "/"))) return NextResponse.next();
  if (/\.[a-z0-9]+$/i.test(pathname)) return NextResponse.next(); // static files (icons, images)
  // An old hospital sign-in link (/h/<code>/login) becomes the same hospital's new sign-in link.
  const old = pathname.match(/^\/h\/([a-z0-9][a-z0-9-]{1,62})(\/.*)?$/);
  return NextResponse.redirect(old ? `${HORAMA}/h/${old[1]}` : `${HORAMA}/login`, 307);
}

export const config = { matcher: "/((?!_next/static|_next/image).*)" };
