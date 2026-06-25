import { PrismaClient } from '@prisma/client';
import * as dotenv from 'dotenv';
import path from 'path';
// Load the .env file from packages/emr-backend/.env
dotenv.config({ path: path.join(__dirname, '../packages/emr-backend/.env') });

const prisma = new PrismaClient();

async function main() {
  console.log("Loading WhatsApp config...");
  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;

  console.log("WHATSAPP_ACCESS_TOKEN:", token ? `${token.substring(0, 15)}...` : "not set");
  console.log("WHATSAPP_PHONE_NUMBER_ID:", phoneId);

  // Let's check HMO companies in DB
  const companies = await prisma.hmoCompany.findMany();
  console.log("\nRegistered HMO Companies in Database:");
  if (companies.length === 0) {
    console.log("No HMO companies found in the database.");
  } else {
    companies.forEach(c => {
      console.log(`- ID: ${c.id}, Name: ${c.name}, WhatsApp Number: ${c.whatsappNumber}`);
    });
  }

  // Let's also check if we can test sending a direct message if a number is provided
  const testNumber = process.argv[2];
  if (testNumber) {
    console.log(`\nAttempting to send a direct test WhatsApp message to ${testNumber}...`);
    if (!token || !phoneId) {
      console.error("Missing token or phone number ID in env!");
      return;
    }
    const cleanNumber = testNumber.replace(/\D/g, "");
    try {
      const res = await fetch(`https://graph.facebook.com/v18.0/${phoneId}/messages`, {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${token}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: cleanNumber,
          type: "text",
          text: {
            body: "Hello! This is a test message from your EMR WhatsApp integration."
          }
        })
      });
      const text = await res.text();
      console.log("Response Status:", res.status);
      console.log("Response Body:", text);
    } catch (err) {
      console.error("Error sending message:", err);
    }
  } else {
    console.log("\nTo test sending a message, run: npm run test:whatsapp -- <your-whatsapp-number>");
  }
}

main()
  .catch(e => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
