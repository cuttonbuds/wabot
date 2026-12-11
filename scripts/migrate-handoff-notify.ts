import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

// Idempotent: safe to run more than once. Run BEFORE deploying the handoff notification code.
async function main() {
  console.log("Adding user_profiles.handoff_notify_phone...");
  await prisma.$executeRawUnsafe(
    `ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS handoff_notify_phone TEXT;`
  );
  console.log("handoff_notify_phone ready.");
}

main()
  .catch((e) => {
    console.error("Migration error:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
