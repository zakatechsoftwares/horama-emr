import prisma from "./prisma";
import { cloudMode, currentHospital } from "./tenant";

const cache = new Map<string, { name: string; at: number }>();

/**
 * The hospital name used in messages and documents: the Enterprise text as before, or in Zakatech EMR Cloud
 * the current hospital's own name (its Cloud profile display name), cached for five minutes.
 */
export async function hospitalBrand(enterprise: string): Promise<string> {
  if (!cloudMode) return enterprise;
  const h = currentHospital();
  if (!h) return "Zakatech EMR Cloud";
  const hit = cache.get(h);
  if (hit && Date.now() - hit.at < 300_000) return hit.name;
  try {
    const rows = await prisma.$queryRaw<{ name: string | null }[]>`SELECT cloud_core.horama_branding()->>'name' AS name`;
    const name = rows[0]?.name || "Zakatech EMR Cloud";
    cache.set(h, { name, at: Date.now() });
    return name;
  } catch {
    return "Zakatech EMR Cloud";
  }
}
