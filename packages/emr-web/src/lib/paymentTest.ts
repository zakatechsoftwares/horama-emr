import Cookies from "js-cookie";

// The separate payment test hospital and API have been retired. Paystack TEST now runs inside
// each Cloud staging hospital that the owner switches on (see lib/paystackTest.ts).
export const TEST_CODE = "";
export const STAGING = false;
export const PAYMENT_TEST = false;
export const TEST_API = "";
export const staffSession = {
  get: (name: string) => Cookies.get(name),
  set: (name: string, value: string, options: Cookies.CookieAttributes) => Cookies.set(name, value, options),
  remove: (name: string, options: Cookies.CookieAttributes) => Cookies.remove(name, options),
};
