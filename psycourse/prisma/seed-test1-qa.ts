import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../lib/generated/prisma/client";
import { assertLocalTestDatabaseIdentity } from "../lib/testing/test-database";
import { ensureTest1Fixture } from "./test1-fixture";
import { getTest1QaDatabaseUrl, ensureTest1QaRecords, setupTest1QaFixture } from "./test1-qa";

async function main(): Promise<void> {
  const connectionString = getTest1QaDatabaseUrl();
  const email = process.env.TEST_QA_USER_EMAIL;
  const name = process.env.TEST_QA_USER_NAME;
  const password = process.env.TEST_QA_USER_PASSWORD;
  if (!email || !name || !password) {
    throw new Error("TEST_QA_USER_EMAIL, TEST_QA_USER_NAME, dan TEST_QA_USER_PASSWORD wajib diisi.");
  }
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });

  try {
    const [identity] = await db.$queryRaw<
      Array<{ database_name: string; current_user: string; server_port: number }>
    >`SELECT current_database() AS database_name, current_user, inet_server_port() AS server_port`;
    assertLocalTestDatabaseIdentity(identity);

    const testId = await ensureTest1QaRecords(db, { email, name, password });
    await setupTest1QaFixture(
      {
        getIdentity: async () => {
          const [currentIdentity] = await db.$queryRaw<
            Array<{ database_name: string; current_user: string; server_port: number }>
          >`SELECT current_database() AS database_name, current_user, inet_server_port() AS server_port`;
          return currentIdentity ?? null;
        },
        findTest1: () => db.test.findUnique({
          where: { slug: "logika-test-1" },
          select: { id: true, tipe: true, status: true },
        }),
      },
      async (id) => {
        if (id !== testId) throw new Error("Identitas Test 1 berubah selama persiapan QA.");
        await ensureTest1Fixture(db, id);
      },
    );
    console.log("Data akun dan fixture QA Test 1 berhasil disiapkan.");
  } finally {
    await db.$disconnect();
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "Seed fixture QA Test 1 gagal.";
  console.error(message.replace(/(?:postgres(?:ql)?):\/\/[^\s"'`]+/gi, "[redacted]"));
  process.exitCode = 1;
});
