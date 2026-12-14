"use client";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import Cookies from "js-cookie";
import { api } from "@/lib/api";
import { clearHospitalBranding, loadHospitalBranding } from "@/lib/hospital";
import { UserRole } from "@emr/shared";

interface AuthUser {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  role: UserRole;
  staffId: string;
  canApproveFinance?: boolean;
  isHeadOfCadre?: boolean;
}

interface AuthState {
  user: AuthUser | null;
  isLoading: boolean;
  login: (email: string, password: string, hospital?: string) => Promise<void>;
  logout: () => Promise<void>;
  fetchMe: () => Promise<void>;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      user: null,
      isLoading: false,

      login: async (email, password, hospital) => {
        set({ isLoading: true });
        try {
          // Zakatech EMR Cloud: the hospital code picks which hospital's staff list to sign in to.
          const { data } = await api.post("/auth/login", hospital ? { email, password, hospital } : { email, password });
          if (hospital) Cookies.set("emr_hospital_code", hospital, { expires: 365, path: "/", sameSite: "lax" });
          
          // Always set path: "/" so cookies are accessible across all dashboard pages
          Cookies.set("emr_access_token", data.accessToken, { expires: 1, path: "/", sameSite: "lax" });
          Cookies.set("emr_refresh_token", data.refreshToken, { expires: 7, path: "/", sameSite: "lax" });
          
          if (typeof window !== "undefined") {
            localStorage.setItem("emr_last_activity_timestamp", Date.now().toString());
          }

          await loadHospitalBranding();
          set({ user: data.user, isLoading: false });
        } catch (err) {
          set({ isLoading: false });
          throw err;
        }
      },

      logout: async () => {
        const refresh = Cookies.get("emr_refresh_token");
        try {
          await api.post("/auth/logout", { refreshToken: refresh });
        } catch {}
        
        Cookies.remove("emr_access_token", { path: "/" });
        Cookies.remove("emr_refresh_token", { path: "/" });
        if (typeof window !== "undefined") {
          localStorage.removeItem("emr_last_activity_timestamp");
        }
        clearHospitalBranding();

        set({ user: null });
        window.location.href = "/login";
      },

      fetchMe: async () => {
        try {
          const { data } = await api.get("/auth/me");
          await loadHospitalBranding();
          set({ user: data });
        } catch {
          set({ user: null });
        }
      },
    }),
    {
      name: "emr-auth",
      partialize: (s) => ({ user: s.user }),
    }
  )
);
