// Staging-only URL resolver. Never use for production or migration validation.
const projectId = "352c0475-0844-49d9-8e2f-a7130cfa86c5";
const environmentId = "8191156f-0889-4eac-b9ef-3872603d7832";
if (process.env.STAGING_MODE !== "true" ||
    process.env.DEPLOYMENT_MODE !== "SINGLE_TENANT" ||
    process.env.RAILWAY_PROJECT_ID !== projectId ||
    process.env.RAILWAY_ENVIRONMENT_ID !== environmentId) {
  throw new Error("Refusing staging schema bootstrap outside the isolated staging project");
}
const url = new URL(process.env.DATABASE_URL || "");
if (!["postgres:", "postgresql:"].includes(url.protocol) ||
    url.hostname !== "postgres.railway.internal") {
  throw new Error("Refusing staging schema bootstrap against an unexpected database host");
}
url.searchParams.set("schema", "staging_runtime");
process.stdout.write(url.toString());
