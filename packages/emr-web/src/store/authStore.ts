"use client";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import Cookies from "js-cookie";
import { api } from "@/lib/api";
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
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  fetchMe: () => Promise<void>;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      user: null,
      isLoading: false,

      login: async (email, password) => {
        set({ isLoading: true });
        try {
          const { data } = await api.post("/auth/login", { email, password });
          Cookies.set("emr_access_token", data.accessToken, { expires: 1 });
          Cookies.set("emr_refresh_token", data.refreshToken, { expires: 7 });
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
        Cookies.remove("emr_access_token");
        Cookies.remove("emr_refresh_token");
        set({ user: null });
        window.location.href = "/login";
      },

      fetchMe: async () => {
        try {
          const { data } = await api.get("/auth/me");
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
