export type TestDatabaseIdentity = {
  database_name: string;
  current_user: string;
  server_port: number;
};

const expectedHost = "127.0.0.1";
const expectedPort = "55432";
const expectedDatabase = "psycourse_test";
const expectedUsername = "psycourse_test";

export function requireLocalTestDatabaseUrl(raw: string | undefined): string {
  if (!raw) throw new Error("TEST_DATABASE_URL wajib diisi.");

  let parsed: URL;
  let database: string;
  let username: string;
  try {
    parsed = new URL(raw);
    database = decodeURIComponent(parsed.pathname.slice(1));
    username = decodeURIComponent(parsed.username);
  } catch {
    throw new Error("TEST_DATABASE_URL tidak valid.");
  }

  if (raw.includes("?") || raw.includes("#") || parsed.search || parsed.hash) {
    throw new Error("TEST_DATABASE_URL tidak boleh memiliki query parameter atau fragment.");
  }
  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    throw new Error("TEST_DATABASE_URL harus menggunakan PostgreSQL.");
  }
  if (
    !parsed.pathname.startsWith("/")
    || parsed.pathname.startsWith("//")
    || parsed.hostname !== expectedHost
    || parsed.port !== expectedPort
    || database !== expectedDatabase
    || username !== expectedUsername
  ) {
    throw new Error(
      "TEST_DATABASE_URL harus menunjuk ke 127.0.0.1:55432/psycourse_test sebagai user psycourse_test.",
    );
  }
  return raw;
}

export function assertLocalTestDatabaseIdentity(
  identity: TestDatabaseIdentity | null | undefined,
): asserts identity is TestDatabaseIdentity {
  if (
    identity?.database_name !== expectedDatabase
    || identity.current_user !== expectedUsername
    || identity.server_port !== 5432
  ) {
    throw new Error("Identitas PostgreSQL bukan database testing PsyCourse yang diizinkan.");
  }
}
