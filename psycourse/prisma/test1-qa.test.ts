import { describe, expect, it, vi } from "vitest";
import { getTest1QaDatabaseUrl, setupTest1QaFixture } from "./test1-qa";

const validUrl = "postgresql://psycourse_test:secret@127.0.0.1:55432/psycourse_test";

describe("Test 1 QA database guard", () => {
  it("rejects an empty TEST_DATABASE_URL without falling back to DATABASE_URL", () => {
    expect(() => getTest1QaDatabaseUrl({
      DATABASE_URL: "postgresql://prod-user:secret@production.example.com:5432/psycourse",
    })).toThrow("TEST_DATABASE_URL wajib diisi");
  });

  it("rejects malformed and non-PostgreSQL URLs", () => {
    expect(() => getTest1QaDatabaseUrl({ TEST_DATABASE_URL: "not a url" })).toThrow(
      "TEST_DATABASE_URL tidak valid",
    );
    expect(() => getTest1QaDatabaseUrl({ TEST_DATABASE_URL: "https://127.0.0.1:55432/psycourse_test" })).toThrow(
      "harus menggunakan PostgreSQL",
    );
  });

  it.each([
    ["production host", "postgresql://psycourse_test:secret@db.example.com:55432/psycourse_test"],
    ["wrong host", "postgresql://psycourse_test:secret@localhost:55432/psycourse_test"],
    ["wrong port", "postgresql://psycourse_test:secret@127.0.0.1:5432/psycourse_test"],
    ["wrong database", "postgresql://psycourse_test:secret@127.0.0.1:55432/psycourse"],
    ["wrong username", "postgresql://admin:secret@127.0.0.1:55432/psycourse_test"],
  ])("rejects a URL with %s", (_label, url) => {
    expect(() => getTest1QaDatabaseUrl({ TEST_DATABASE_URL: url })).toThrow(
      "harus menunjuk ke 127.0.0.1:55432/psycourse_test",
    );
  });

  it.each([
    ["host", "?host=example.invalid"],
    ["port", "?port=5432"],
    ["user", "?user=admin"],
    ["password", "?password=other"],
    ["database", "?database=production"],
    ["fragment", "#production"],
  ])("rejects a URL with a %s override", (_label, suffix) => {
    expect(() => getTest1QaDatabaseUrl({ TEST_DATABASE_URL: `${validUrl}${suffix}` })).toThrow(
      "tidak boleh memiliki query parameter atau fragment",
    );
  });

  it("accepts only the designated local testing URL without logging it", () => {
    expect(getTest1QaDatabaseUrl({ TEST_DATABASE_URL: validUrl })).toBe(validUrl);
  });

  it.each([
    ["database", { database_name: "production", current_user: "psycourse_test", server_port: 5432 }],
    ["user", { database_name: "psycourse_test", current_user: "admin", server_port: 5432 }],
    ["server port", { database_name: "psycourse_test", current_user: "psycourse_test", server_port: 55432 }],
  ])("rejects an incorrect PostgreSQL %s before fixture lookup or writes", async (_label, identity) => {
    const findTest1 = vi.fn(async () => ({ id: "test-1", tipe: "TEST_1", status: "AKTIF" }));
    const ensureFixture = vi.fn(async () => undefined);
    const db = {
      getIdentity: vi.fn(async () => identity),
      findTest1,
    };

    await expect(setupTest1QaFixture(db, ensureFixture)).rejects.toThrow(
      "Identitas PostgreSQL bukan database testing",
    );
    expect(findTest1).not.toHaveBeenCalled();
    expect(ensureFixture).not.toHaveBeenCalled();
  });

  it("requires the expected Test 1 record before fixture writes", async () => {
    const ensureFixture = vi.fn(async () => undefined);
    const db = {
      getIdentity: vi.fn(async () => ({
        database_name: "psycourse_test",
        current_user: "psycourse_test",
        server_port: 5432,
      })),
      findTest1: vi.fn(async () => ({ id: "wrong-test", tipe: "PRACTICE", status: "AKTIF" })),
    };

    await expect(setupTest1QaFixture(db, ensureFixture)).rejects.toThrow(
      "logika-test-1 bertipe TEST_1 tidak ditemukan",
    );
    expect(ensureFixture).not.toHaveBeenCalled();
  });

  it("runs the fixture only after the database and Test 1 checks pass", async () => {
    const ensureFixture = vi.fn(async () => undefined);
    const db = {
      getIdentity: vi.fn(async () => ({
        database_name: "psycourse_test",
        current_user: "psycourse_test",
        server_port: 5432,
      })),
      findTest1: vi.fn(async () => ({ id: "test-1", tipe: "TEST_1", status: "AKTIF" })),
    };

    await setupTest1QaFixture(db, ensureFixture);

    expect(db.getIdentity).toHaveBeenCalledOnce();
    expect(db.findTest1).toHaveBeenCalledOnce();
    expect(ensureFixture).toHaveBeenCalledWith("test-1");
  });
});
