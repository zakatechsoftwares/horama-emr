import { PrismaClient } from "@prisma/client";
import { cloudMode, currentHospital, isHospitalId, runInHospital, setHospitalCodeResolver } from "./tenant";

const globalForPrisma = globalThis as unknown as { prisma: PrismaClient };

// Cap the connection pool size so multi-core hosts don't spawn 90+ connections per instance
const getDatabaseUrl = () => {
  let url = process.env.DATABASE_URL;
  if (url && !url.includes("connection_limit")) {
    const separator = url.includes("?") ? "&" : "?";
    url = `${url}${separator}connection_limit=10`;
  }
  return url;
};

const databaseUrl = getDatabaseUrl();
const log: ("query" | "warn" | "error")[] = process.env.NODE_ENV === "development" ? ["query", "warn", "error"] : ["error"];

function enterpriseClient(): PrismaClient {
  return (
    globalForPrisma.prisma ||
    new PrismaClient({ datasources: databaseUrl ? { db: { url: databaseUrl } } : undefined, log })
  );
}

// ── Zakatech EMR Cloud ───────────────────────────────────────────────────────
// One small pool per hospital. Every connection in a hospital's pool starts with zakatech.hospital_id set
// (a libpq startup option), so all queries, transactions and nested writes see only that hospital's rows
// and new rows are stamped with it by the database. Code that runs without a hospital gets an error.
const POOL_PER_HOSPITAL = Math.max(1, Number(process.env.CLOUD_POOL_PER_HOSPITAL || 3));
const MAX_HOSPITAL_POOLS = Math.max(1, Number(process.env.CLOUD_MAX_HOSPITAL_POOLS || 50));
const pools = new Map<string, { client: PrismaClient; used: number }>();
let lookupClient: PrismaClient | undefined;

function urlFor(hospitalId: string | null) {
  const base = process.env.DATABASE_URL;
  if (!base) throw new Error("DATABASE_URL is required");
  const u = new URL(base);
  u.searchParams.set("connection_limit", String(hospitalId ? POOL_PER_HOSPITAL : 1));
  if (hospitalId) u.searchParams.set("options", `-c zakatech.hospital_id=${hospitalId}`);
  else u.searchParams.delete("options");
  return u.toString();
}

function hospitalClient(hospitalId: string): PrismaClient {
  if (!isHospitalId(hospitalId)) throw new Error("Invalid hospital id");
  const hit = pools.get(hospitalId);
  if (hit) {
    hit.used = Date.now();
    return hit.client;
  }
  if (pools.size >= MAX_HOSPITAL_POOLS) {
    // Close the least recently used pool; it reconnects on its next request.
    const [oldest] = [...pools.entries()].sort((a, b) => a[1].used - b[1].used)[0];
    const old = pools.get(oldest)!;
    pools.delete(oldest);
    old.client.$disconnect().catch(() => {});
  }
  const client = new PrismaClient({ datasources: { db: { url: urlFor(hospitalId) } }, log });
  pools.set(hospitalId, { client, used: Date.now() });
  return client;
}

function tenantClient(): PrismaClient {
  const h = currentHospital();
  if (!h) {
    const err: any = new Error("No hospital selected for this request");
    err.status = 401;
    throw err;
  }
  return hospitalClient(h);
}

if (cloudMode) {
  // Sign-in and public links name a hospital by its code; this connection sees no hospital's rows.
  lookupClient = new PrismaClient({ datasources: { db: { url: urlFor(null) } }, log });
  setHospitalCodeResolver(async (code) => {
    const rows = await lookupClient!.$queryRaw<{ id: string; name: string }[]>`SELECT id::text AS id, name FROM cloud_core.horama_hospital(${code})`;
    return rows[0] || null;
  });
}

/**
 * Start-up check for Cloud mode: a hospital pool must really carry its hospital id, and the sign-in
 * connection must carry none. The server refuses to start otherwise.
 */
export async function verifyTenantConnections() {
  if (!cloudMode) return;
  const probe = "00000000-0000-4000-8000-000000000000";
  const c = new PrismaClient({ datasources: { db: { url: urlFor(probe) } }, log });
  try {
    const [a] = await c.$queryRaw<{ h: string | null }[]>`SELECT current_setting('zakatech.hospital_id', true) AS h`;
    const [b] = await lookupClient!.$queryRaw<{ h: string | null }[]>`SELECT nullif(current_setting('zakatech.hospital_id', true), '') AS h`;
    if (a?.h !== probe) throw new Error("Hospital pool does not carry its hospital id");
    if (b?.h) throw new Error("Sign-in connection unexpectedly carries a hospital id");
  } finally {
    await c.$disconnect();
  }
  console.log("🏥 Cloud tenant mode: hospital isolation check passed");
}

/** Cloud: runs a background job once inside each active hospital, one after another. */
export async function forEachHospital(name: string, job: () => Promise<unknown>) {
  if (!cloudMode) return job();
  const rows = await lookupClient!.$queryRaw<{ id: string }[]>`SELECT h::text AS id FROM cloud_core.horama_active_hospitals() h`;
  for (const { id } of rows) {
    try {
      await runInHospital(id, job);
    } catch (err) {
      console.error(`[${name}] failed for hospital ${id}:`, err);
    }
  }
}

export const prisma: PrismaClient = cloudMode
  ? (new Proxy({} as PrismaClient, {
      get(_t, prop) {
        const client = tenantClient() as any;
        const v = client[prop];
        return typeof v === "function" ? v.bind(client) : v;
      },
    }) as PrismaClient)
  : enterpriseClient();

if (!cloudMode && process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;

export default prisma;

export async function allowMerchantWebhook(client:string,endpoint:string){
  if(!cloudMode||!lookupClient)return false;
  const [row]=await lookupClient.$queryRaw<{allowed:boolean}[]>`
    SELECT cloud_core.merchant_webhook_allow(${client},${endpoint}::uuid) AS allowed`;
  return row?.allowed===true;
}
