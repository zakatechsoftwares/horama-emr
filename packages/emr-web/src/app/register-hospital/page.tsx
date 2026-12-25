import { notFound, redirect } from "next/navigation";

export default function RegisterHospital() {
  if (process.env.NEXT_PUBLIC_CLOUD_MODE !== "on") notFound();
  redirect((process.env.CLOUD_OPERATOR_ORIGIN || "https://cloud-operator-staging.up.railway.app").replace(/\/+$/, "") + "/apply");
}
