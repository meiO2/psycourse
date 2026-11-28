import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ContentStatus, TestType } from "../lib/generated/prisma/enums";
import { sampleQuestions } from "../lib/data";
import { assertLocalTestDatabaseIdentity, requireLocalTestDatabaseUrl } from "../lib/testing/test-database";
import {
  ensureTest1Fixture,
  type Test1FixtureDatabase,
  type Test1FixtureQuestionClient,
} from "./test1-fixture";

const configuredDatabaseUrl = process.env.TEST_DATABASE_URL;
const testDatabaseUrl = configuredDatabaseUrl
  ? requireLocalTestDatabaseUrl(configuredDatabaseUrl)
  : undefined;
const suite = describe.skipIf(!testDatabaseUrl);
const originalDatabaseUrl = process.env.DATABASE_URL;

if (!testDatabaseUrl) {
  console.warn("Skipping Test 1 fixture PostgreSQL integration tests: TEST_DATABASE_URL is not configured.");
}

suite("Test 1 fixture PostgreSQL integration", () => {
  let db: typeof import("../lib/db").db | undefined;
  const categoryIds: string[] = [];
  const testIds: string[] = [];

  beforeAll(async () => {
    process.env.DATABASE_URL = testDatabaseUrl;
    vi.resetModules();
    const prismaGlobal = globalThis as typeof globalThis & { prisma?: unknown };
    delete prismaGlobal.prisma;
    ({ db } = await import("../lib/db"));

    const identity = await db.$queryRaw<
      Array<{ database_name: string; current_user: string; server_port: number }>
    >`SELECT current_database() AS database_name, current_user, inet_server_port() AS server_port`;
    assertLocalTestDatabaseIdentity(identity[0]);
  });

  afterAll(async () => {
    const client = db;
    if (!client) return;
    try {
      if (testIds.length) await client.question.deleteMany({ where: { testId: { in: testIds } } });
      if (testIds.length) await client.test.deleteMany({ where: { id: { in: testIds } } });
      if (categoryIds.length) await client.category.deleteMany({ where: { id: { in: categoryIds } } });
    } finally {
      await client.$disconnect();
      const prismaGlobal = globalThis as typeof globalThis & { prisma?: unknown };
      delete prismaGlobal.prisma;
      if (originalDatabaseUrl === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = originalDatabaseUrl;
    }
  });

  async function createTemporaryTest(): Promise<string> {
    if (!db) throw new Error("Prisma test client belum diinisialisasi.");
    const suffix = `test1-fixture-${crypto.randomUUID()}`;
    const category = await db.category.create({
      data: {
        slug: `${suffix}-category`,
        judul: "Temporary Test 1 Fixture",
        subjudul: "Integration",
        ikon: "test",
        warna: "#000000",
        deskripsi: "Temporary QA fixture",
        status: ContentStatus.AKTIF,
      },
    });
    categoryIds.push(category.id);

    const test = await db.test.create({
      data: {
        categoryId: category.id,
        slug: `${suffix}-test`,
        tipe: TestType.TEST_1,
        timerDetik: null,
        status: ContentStatus.AKTIF,
      },
    });
    testIds.push(test.id);
    return test.id;
  }

  function fixtureData(testId: string, status: ContentStatus) {
    return sampleQuestions.map((question, index) => ({
      testId,
      urutan: index + 1,
      teks: question.question,
      pilihan: question.choices,
      kunciJawaban: question.answer,
      penjelasan: question.explanation,
      dibuatDengan: "Placeholder FE (lib/data.ts)",
      status,
    }));
  }

  it("creates five active fixture questions and remains idempotent", async () => {
    if (!db) throw new Error("Prisma test client belum diinisialisasi.");
    const testId = await createTemporaryTest();

    await ensureTest1Fixture(db, testId);
    const first = await db.question.findMany({
      where: { testId },
      orderBy: { urutan: "asc" },
    });
    await ensureTest1Fixture(db, testId);
    const second = await db.question.findMany({
      where: { testId },
      orderBy: { urutan: "asc" },
    });

    expect(first).toHaveLength(5);
    expect(first.every((question) => question.status === ContentStatus.AKTIF)).toBe(true);
    expect(first.map((question) => question.kunciJawaban)).toEqual(
      sampleQuestions.map((question) => question.answer),
    );
    expect(second.map((question) => question.id)).toEqual(first.map((question) => question.id));
    expect(second).toHaveLength(5);
  });

  it("activates only matching DRAFT fixtures without rewriting content", async () => {
    if (!db) throw new Error("Prisma test client belum diinisialisasi.");
    const testId = await createTemporaryTest();
    await db.question.createMany({ data: fixtureData(testId, ContentStatus.DRAFT) });
    const before = await db.question.findMany({
      where: { testId },
      orderBy: { urutan: "asc" },
    });

    await ensureTest1Fixture(db, testId);
    const after = await db.question.findMany({
      where: { testId },
      orderBy: { urutan: "asc" },
    });

    expect(after).toHaveLength(5);
    expect(after.every((question) => question.status === ContentStatus.AKTIF)).toBe(true);
    expect(after.map((question) => ({
      id: question.id,
      urutan: question.urutan,
      teks: question.teks,
      pilihan: question.pilihan,
      kunciJawaban: question.kunciJawaban,
      penjelasan: question.penjelasan,
      dibuatDengan: question.dibuatDengan,
    }))).toEqual(before.map((question) => ({
      id: question.id,
      urutan: question.urutan,
      teks: question.teks,
      pilihan: question.pilihan,
      kunciJawaban: question.kunciJawaban,
      penjelasan: question.penjelasan,
      dibuatDengan: question.dibuatDengan,
    })));
  });

  it.each([ContentStatus.AKTIF, ContentStatus.DRAFT])(
    "rejects a non-fixture admin question in %s status without adding rows",
    async (status) => {
      if (!db) throw new Error("Prisma test client belum diinisialisasi.");
      const testId = await createTemporaryTest();
      const adminQuestion = await db.question.create({
        data: {
          testId,
          urutan: 3,
          teks: "Admin-owned question",
          pilihan: ["A", "B"],
          kunciJawaban: 0,
          penjelasan: "Must not change",
          dibuatDengan: "admin",
          status,
        },
      });

      await expect(ensureTest1Fixture(db, testId)).rejects.toThrow("bukan fixture yang dikenali");
      await expect(db.question.findMany({ where: { testId } })).resolves.toEqual([adminQuestion]);
    },
  );

  it("leaves matching NONAKTIF fixtures inactive", async () => {
    if (!db) throw new Error("Prisma test client belum diinisialisasi.");
    const testId = await createTemporaryTest();
    await db.question.createMany({ data: fixtureData(testId, ContentStatus.NONAKTIF) });
    const before = await db.question.findMany({
      where: { testId },
      orderBy: { urutan: "asc" },
    });

    await ensureTest1Fixture(db, testId);
    const after = await db.question.findMany({
      where: { testId },
      orderBy: { urutan: "asc" },
    });

    expect(after).toEqual(before);
    expect(after.every((question) => question.status === ContentStatus.NONAKTIF)).toBe(true);
  });

  it("rolls back earlier fixture inserts when a later insert fails", async () => {
    if (!db) throw new Error("Prisma test client belum diinisialisasi.");
    const testId = await createTemporaryTest();
    let createCount = 0;
    const failingDatabase: Test1FixtureDatabase = {
      question: db.question,
      $transaction: (callback) => db!.$transaction((transaction) => {
        const transactionalClient: Test1FixtureQuestionClient = {
          question: {
            findUnique: (args) => transaction.question.findUnique(args),
            create: (args) => {
              createCount += 1;
              if (createCount === 2) throw new Error("Injected fixture operation failure.");
              return transaction.question.create(args);
            },
            updateMany: (args) => transaction.question.updateMany(args),
          },
        };
        return callback(transactionalClient);
      }),
    };

    await expect(ensureTest1Fixture(failingDatabase, testId)).rejects.toThrow(
      "Injected fixture operation failure",
    );
    expect(createCount).toBe(2);
    await expect(db.question.count({ where: { testId } })).resolves.toBe(0);
  });
});
