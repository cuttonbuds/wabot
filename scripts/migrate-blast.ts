import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

// Idempotent: safe to run more than once. Run BEFORE deploying the Blast Pesan code.
async function main() {
  console.log("Creating Blast Pesan tables...");

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS blast_campaigns (
      id SERIAL PRIMARY KEY,
      user_id TEXT NOT NULL,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      image_data BYTEA,
      image_mime TEXT,
      image_name TEXT,
      status TEXT NOT NULL DEFAULT 'RUNNING',
      pause_reason TEXT,
      delay_min_sec INT NOT NULL,
      delay_max_sec INT NOT NULL,
      window_start TEXT NOT NULL DEFAULT '08:00',
      window_end TEXT NOT NULL DEFAULT '20:00',
      daily_limit INT NOT NULL DEFAULT 50,
      total_count INT NOT NULL DEFAULT 0,
      sent_count INT NOT NULL DEFAULT 0,
      failed_count INT NOT NULL DEFAULT 0,
      consecutive_failures INT NOT NULL DEFAULT 0,
      next_send_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      started_at TIMESTAMPTZ,
      finished_at TIMESTAMPTZ
    );
  `);
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS blast_campaigns_user_id_idx ON blast_campaigns(user_id);`
  );
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS blast_campaigns_status_next_send_at_idx ON blast_campaigns(status, next_send_at);`
  );

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS blast_recipients (
      id SERIAL PRIMARY KEY,
      campaign_id INT NOT NULL REFERENCES blast_campaigns(id) ON DELETE CASCADE,
      contact_id BIGINT REFERENCES contacts(id) ON DELETE SET NULL,
      phone TEXT NOT NULL,
      name TEXT,
      position INT NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING',
      rendered_message TEXT,
      error TEXT,
      sent_at TIMESTAMPTZ
    );
  `);
  await prisma.$executeRawUnsafe(
    `CREATE UNIQUE INDEX IF NOT EXISTS blast_recipients_campaign_id_phone_key ON blast_recipients(campaign_id, phone);`
  );
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS blast_recipients_campaign_id_status_position_idx ON blast_recipients(campaign_id, status, position);`
  );
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS blast_recipients_status_sent_at_idx ON blast_recipients(status, sent_at);`
  );

  console.log("Blast Pesan tables ready.");
}

main()
  .catch((e) => {
    console.error("Migration error:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
