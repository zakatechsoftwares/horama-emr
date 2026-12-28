import Cookies from "js-cookie";

// Only the named fictional hospital on the EMR Cloud staging host has a separate
// payment ledger. URLs never supply an API host, credentials or an access grant.
export const TEST_CODE = "payment-pilot-a";
export const STAGING = process.env.NEXT_PUBLIC_CLOUD_MODE === "on" &&
  typeof window !== "undefined" && window.location.origin === "https://cloud-horama-web-staging.up.railway.app";
const tab = "zakatech.payment-test";
function selected() {
  if (!STAGING) return false;
  const {pathname,search} = window.location;
  const code = new URLSearchParams(search).get("hospital")?.toLowerCase();
  if (pathname === "/login") {
    if (code === TEST_CODE) sessionStorage.setItem(tab, "on");
    else sessionStorage.removeItem(tab);
  }
  return sessionStorage.getItem(tab) === "on";
}
export const PAYMENT_TEST = selected();
export const TEST_API = "https://pilot-api-payment-pilot.up.railway.app";

// Keep the test session out of other staging tabs, including token refresh.
export const staffSession = {
  get(name: string) {
    if (!PAYMENT_TEST) return Cookies.get(name);
    if (name === "emr_hospital_code") return TEST_CODE;
    return sessionStorage.getItem(tab + "." + name) || undefined;
  },
  set(name: string,value: string,options: Cookies.CookieAttributes){
    if (!PAYMENT_TEST) return Cookies.set(name,value,options);
    sessionStorage.setItem(tab + "." + name,value);
  },
  remove(name: string,options: Cookies.CookieAttributes){
    if (!PAYMENT_TEST) return Cookies.remove(name,options);
    sessionStorage.removeItem(tab + "." + name);
  }
};
