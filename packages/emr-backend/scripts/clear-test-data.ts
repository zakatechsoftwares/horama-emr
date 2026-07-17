import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function clearTestData() {
  console.log("⚠️  WARNING: Beginning test data wipe in 5 seconds...");
  console.log("This will permanently delete all transactional data but preserve users, catalog settings, and proprietor configurations.");
  
  // Wait 5 seconds just in case the user wants to cancel
  await new Promise(resolve => setTimeout(resolve, 5000));
  
  console.log("\nStarting cleanup...");
  
  try {
    // We use TRUNCATE ... CASCADE because Postgres will automatically wipe any related child tables.
    // Be very careful to only include root transactional tables and NOT catalogs/settings.
    
    const tablesToTruncate = [
      "patients",
      "family_profiles",
      "purchase_requisitions",
      "expenses",
      "payrolls",
      "stock_receipts",
      "stock_transfers",
      "supplier_purchase_orders",
      "suppliers",
      "audit_logs",
      "notifications",
      "appointments",
      "refresh_tokens",
      "invoices",
      "visits",
      "encounters",
      "admissions",
      "insurance_claims"
    ];

    for (const table of tablesToTruncate) {
      console.log(`Truncating ${table} CASCADE...`);
      await prisma.$executeRawUnsafe(`TRUNCATE TABLE "${table}" CASCADE;`);
    }

    console.log("\n✅ All test data has been successfully wiped.");
    console.log("Users, investigations, procedures, services, admin settings, and proprietor settings have been preserved.");
    
  } catch (error) {
    console.error("\n❌ Error wiping test data:", error);
  } finally {
    await prisma.$disconnect();
  }
}

clearTestData();
