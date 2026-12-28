import axios from "axios";
import { staffSession as Cookies, PAYMENT_TEST, TEST_API } from "@/lib/paymentTest";
import toast from "react-hot-toast";
import { noteHospitalAccess } from "./hospitalAccess";

const BASE_URL = PAYMENT_TEST ? TEST_API : process.env.NEXT_PUBLIC_API_URL || (typeof window !== "undefined" ? `${window.location.protocol}//${window.location.hostname}:4001` : "http://localhost:4001");

export const api = axios.create({
  baseURL: `${BASE_URL}/api`,
  headers: { "Content-Type": "application/json" },
});

export const WS_URL = PAYMENT_TEST ? TEST_API.replace("https:", "wss:") + "/ws" : process.env.NEXT_PUBLIC_WS_URL || (typeof window !== "undefined" ? `${window.location.protocol === "https:" ? "wss:" : "ws:"}//${window.location.hostname}:4001/ws` : "ws://localhost:4001/ws");

// Attach access token to every request
api.interceptors.request.use((config) => {
  const token = Cookies.get("emr_access_token");
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

let isRefreshing = false;
let failedQueue: Array<{ resolve: (token: string) => void; reject: (err: any) => void }> = [];

const processQueue = (error: any, token: string | null = null) => {
  failedQueue.forEach((prom) => {
    if (error) {
      prom.reject(error);
    } else {
      prom.resolve(token!);
    }
  });
  failedQueue = [];
};

// Auto-refresh on 401
api.interceptors.response.use(
  (r) => {
    if (process.env.NEXT_PUBLIC_CLOUD_MODE === "on")
      noteHospitalAccess(r.headers["x-hospital-access"], r.headers["x-renewal-notice"]);
    return r;
  },
  async (error) => {
    const original = error.config;
    if (process.env.NEXT_PUBLIC_CLOUD_MODE === "on" && error.response) {
      noteHospitalAccess(error.response.headers?.["x-hospital-access"], error.response.headers?.["x-renewal-notice"]);
      // Read-only hospital: the change was refused; say why and stay on the page.
      if (error.response.data?.code === "HOSPITAL_READ_ONLY") {
        toast.error(error.response.data.error, { id: "hospital-read-only", duration: 6000 });
        return Promise.reject(error);
      }
      // A module outside the hospital's plan: say which plan includes it.
      if (error.response.data?.code === "PLAN_UPGRADE_REQUIRED") {
        toast.error(error.response.data.error + " An administrator can change the plan in Settings.", { id: "plan-upgrade", duration: 7000 });
        return Promise.reject(error);
      }
    }
    if (process.env.NEXT_PUBLIC_CLOUD_MODE === "on" && typeof window !== "undefined" &&
        error.response?.data?.code === "HOSPITAL_ACCESS_RESTRICTED" &&
        !original?.url?.endsWith("/auth/login") && !window.location.pathname.startsWith("/login")) {
      Cookies.remove("emr_access_token", { path: "/" });
      Cookies.remove("emr_refresh_token", { path: "/" });
      window.location.replace("/login?renew=1");
    }
    if (error.response?.status === 401 && !original._retry) {
      if (isRefreshing) {
        return new Promise((resolve, reject) => {
          failedQueue.push({ resolve, reject });
        })
          .then((token) => {
            original.headers.Authorization = `Bearer ${token}`;
            return api(original);
          })
          .catch((err) => Promise.reject(err));
      }

      original._retry = true;
      isRefreshing = true;

      try {
        const refresh = Cookies.get("emr_refresh_token");
        if (!refresh) throw new Error("No refresh token");
        const { data } = await axios.post(`${BASE_URL}/api/auth/refresh`, { refreshToken: refresh });
        
        Cookies.set("emr_access_token", data.accessToken, { expires: 1, path: "/", sameSite: "lax" });
        Cookies.set("emr_refresh_token", data.refreshToken, { expires: 7, path: "/", sameSite: "lax" });
        
        original.headers.Authorization = `Bearer ${data.accessToken}`;
        processQueue(null, data.accessToken);
        return api(original);
      } catch (refreshErr) {
        processQueue(refreshErr, null);
        Cookies.remove("emr_access_token", { path: "/" });
        Cookies.remove("emr_refresh_token", { path: "/" });
        if (typeof window !== "undefined") {
          (PAYMENT_TEST ? sessionStorage : localStorage).removeItem(PAYMENT_TEST ? "payment-test-activity" : "emr_last_activity_timestamp");
        }
        window.location.href = "/login";
        return Promise.reject(refreshErr);
      } finally {
        isRefreshing = false;
      }
    }

    return Promise.reject(error);
  }
);
