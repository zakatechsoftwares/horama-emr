"use client";

import { useEffect } from "react";
import { STAGING } from "@/lib/paymentTest";
import Cookies from "js-cookie";
import { useParams, useRouter } from "next/navigation";

// Zakatech EMR Cloud: a hospital's own sign-in link, e.g. /h/zakatech-demo.
// It remembers the hospital on this device, then opens the sign-in page, so staff only type
// their staff ID (or email) and password.
export default function HospitalLink() {
  const params = useParams<{ code: string }>();
  const router = useRouter();
  useEffect(() => {
    const code = String(params?.code || "").toLowerCase();
    if (/^[a-z0-9][a-z0-9-]{1,62}$/.test(code)) {
      if (STAGING) { window.location.replace("/login?hospital="+encodeURIComponent(code)); return; }
      Cookies.set("emr_hospital_code", code, { expires: 365, path: "/", sameSite: "lax" });
      router.replace(`/login?hospital=${encodeURIComponent(code)}`);
    } else {
      router.replace("/login");
    }
  }, [params, router]);
  return null;
}
