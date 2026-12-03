import { PrismaClient } from "@prisma/client";

export async function applyDdl(prisma: PrismaClient): Promise<void> {
  const statements = [
    `CREATE TABLE IF NOT EXISTS platform_settings (
      id TEXT PRIMARY KEY DEFAULT 'global',
      waha_base_url TEXT,
      waha_api_key TEXT,
      webhook_base_url TEXT,
      webhook_hmac_key TEXT,
      ai_provider_base_url TEXT,
      ai_api_key TEXT,
      ai_model_name TEXT,
      ai_temperature DOUBLE PRECISION,
      ai_max_tokens INTEGER,
      default_system_prompt TEXT,
      updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );`,
    `CREATE TABLE IF NOT EXISTS user_profiles (
      user_id TEXT PRIMARY KEY,
      business_name TEXT NOT NULL,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );`,
  ];

  for (const q of statements) {
    await prisma.$executeRawUnsafe(q);
  }
}

async function main() {
  const prisma = new PrismaClient();
  try {
    console.log("Applying admin/user split migration...");
    await applyDdl(prisma);
    console.log("Admin/user split migration completed.");
  } finally {
    await prisma.$disconnect();
  }
}

// Only run when executed directly (not when imported).
if (process.argv[1] && /migrate-admin-split\.[cm]?[jt]s$/.test(process.argv[1])) {
  main().catch((e) => {
    console.error("Migration error:", e);
    process.exit(1);
  });
}
