import {
  assertLocalTestDatabaseIdentity,
  requireLocalTestDatabaseUrl,
  type TestDatabaseIdentity,
} from "../lib/testing/test-database";
import { ContentStatus, Role, TestType } from "../lib/generated/prisma/enums";
import type { PrismaClient } from "../lib/generated/prisma/client";
import { categories } from "../lib/data";
import { hashPassword, validatePassword, verifyPassword } from "../lib/auth/password";
import { normalizeEmail, parseName } from "../lib/auth/validation";

type QaTest = { id: string; tipe: string; status: string };
type QaDatabaseAccess = {
  getIdentity(): Promise<TestDatabaseIdentity | null>;
  findTest1(): Promise<QaTest | null>;
};

export function getTest1QaDatabaseUrl(
  env: Record<string, string | undefined> = process.env,
): string {
  if (!env.TEST_DATABASE_URL) throw new Error("TEST_DATABASE_URL wajib diisi untuk fixture Test 1 QA.");
  return requireLocalTestDatabaseUrl(env.TEST_DATABASE_URL);
}

export async function setupTest1QaFixture(
  db: QaDatabaseAccess,
  ensureFixture: (testId: string) => Promise<void>,
): Promise<void> {
  const identity = await db.getIdentity();
  assertLocalTestDatabaseIdentity(identity);

  const test = await db.findTest1();
  if (!test || test.tipe !== "TEST_1" || test.status !== "AKTIF") {
    throw new Error("Test dengan slug logika-test-1 bertipe TEST_1 tidak ditemukan.");
  }

  await ensureFixture(test.id);
}

export async function ensureTest1QaRecords(
  db: PrismaClient,
  input: { email: string; name: string; password: string },
): Promise<string> {
  const logicCategory = categories.find((category) => category.slug === "logika");
  if (!logicCategory) throw new Error("Data kategori logika tidak ditemukan di lib/data.ts.");

  const email = normalizeEmail(input.email);
  const name = parseName(input.name);
  const passwordError = validatePassword(input.password);
  if (!email || !name || passwordError) {
    throw new Error("Data akun QA tidak valid.");
  }
  const passwordHash = await hashPassword(input.password);

  return db.$transaction(async (transaction) => {
    let category = await transaction.category.findUnique({
      where: { slug: "logika" },
    });
    let test = await transaction.test.findUnique({
      where: { slug: "logika-test-1" },
    });

    if (test && (
      !category
      || test.categoryId !== category.id
      || test.tipe !== TestType.TEST_1
      || test.status !== ContentStatus.AKTIF
    )) {
      throw new Error("Data logika-test-1 sudah ada tetapi konflik; record tidak diubah.");
    }

    if (category) {
      const testForType = await transaction.test.findUnique({
        where: {
          categoryId_tipe: {
            categoryId: category.id,
            tipe: TestType.TEST_1,
          },
        },
      });
      if (testForType && testForType.slug !== "logika-test-1") {
        throw new Error("Kategori logika sudah memiliki Test 1 dengan slug berbeda.");
      }
    }

    const existingUser = await transaction.user.findUnique({ where: { email } });
    if (existingUser) {
      if (existingUser.role !== Role.USER || !existingUser.emailVerified) {
        throw new Error("Email QA sudah digunakan akun yang bukan USER terverifikasi.");
      }
      if (!(await verifyPassword(input.password, existingUser.passwordHash))) {
        throw new Error("Password tidak cocok dengan akun QA yang sudah ada; akun tidak diubah.");
      }
    }

    if (!category) {
      category = await transaction.category.create({
        data: {
          slug: logicCategory.slug,
          judul: logicCategory.title,
          subjudul: logicCategory.subtitle,
          ikon: logicCategory.icon,
          warna: logicCategory.color,
          deskripsi: logicCategory.description,
        },
      });
    }

    if (!test) {
      test = await transaction.test.create({
        data: {
          categoryId: category.id,
          slug: "logika-test-1",
          tipe: TestType.TEST_1,
          timerDetik: null,
          status: ContentStatus.AKTIF,
        },
      });
    }

    if (!existingUser) {
      await transaction.user.create({
        data: {
          email,
          nama: name,
          passwordHash,
          role: Role.USER,
          emailVerified: new Date(),
        },
      });
    }

    return test.id;
  });
}
