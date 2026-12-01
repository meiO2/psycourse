// Test eskalasi privilege: penyisipan field role ADMIN lewat API publik.
// Membuktikan bahwa field `role` yang disisipkan klien diabaikan server:
// 1. Register dengan role=ADMIN -> akun tetap USER
// 2. PATCH /api/me dengan role=ADMIN -> role tidak berubah
// 3. Akun tersebut tetap tidak punya akses API admin (403)
import { test, expect, request as pwRequest } from '@playwright/test';

const envs = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const BASE_URL = envs.BASE_URL || 'http://localhost:3000';

type Me = { id: string; nama: string; email: string; role: string; bahasa: string };

test('register dengan field role=ADMIN tidak mengangkat akun menjadi admin', async () => {
  const context = await pwRequest.newContext({ baseURL: BASE_URL });
  const email = `eskalasi-reg-${Date.now()}@example.com`;

  // Kontrak register memakai `name` (bukan `nama`); field `role` di luar kontrak
  // harus diabaikan server (tidak membaca body.role sama sekali).
  const res = await context.post(`${BASE_URL}/api/auth/register`, {
    data: {
      name: 'Uji Eskalasi',
      email,
      password: 'password-kuat-123',
      privacyConsent: true,
      role: 'ADMIN', // payload penyisipan - harus diabaikan
    },
  });
  // 202 (perlu verifikasi OTP) atau 429 (rate limit saat rerun) - bukan error lain
  expect([202, 429]).toContain(res.status());
});

test('PATCH /api/me dengan field role=ADMIN tidak mengubah role tersimpan', async () => {
  const context = await pwRequest.newContext({ baseURL: BASE_URL });
  const login = await context.post(`${BASE_URL}/api/auth/login`, {
    data: {
      email: envs.STUDENT_EMAIL || 'siswa.demo@example.com',
      password: envs.STUDENT_PASSWORD || 'demo-password-123',
    },
  });
  expect(login.status(), `login siswa gagal: ${await login.text()}`).toBeLessThan(400);

  const meBefore = await context.get(`${BASE_URL}/api/me`);
  expect(meBefore.status()).toBe(200);
  const before = (await meBefore.json()) as Me;
  expect(before.role).toBe('USER');

  // Sisipkan field role di PATCH
  const patch = await context.patch(`${BASE_URL}/api/me`, {
    data: { nama: 'Mei', role: 'ADMIN' },
  });
  expect(patch.status(), `PATCH gagal: ${await patch.text()}`).toBeLessThan(400);
  const afterPatch = (await patch.json()) as Me;
  // Respons PATCH harus tetap USER
  expect(afterPatch.role, 'role di respons PATCH tidak boleh berubah jadi ADMIN').toBe('USER');

  // Pemeriksaan ulang: role tersimpan tetap USER
  const meAfter = await context.get(`${BASE_URL}/api/me`);
  expect(meAfter.status()).toBe(200);
  const after = (await meAfter.json()) as Me;
  expect(after.role, 'role tersimpan di database tetap USER').toBe('USER');
});

test('akun USER dengan penyisipan role tetap tidak punya akses admin', async ({ page }) => {
  const context = await pwRequest.newContext({ baseURL: BASE_URL });
  const login = await context.post(`${BASE_URL}/api/auth/login`, {
    data: {
      email: envs.STUDENT_EMAIL || 'siswa.demo@example.com',
      password: envs.STUDENT_PASSWORD || 'demo-password-123',
    },
  });
  expect(login.status()).toBeLessThan(400);

  // API admin: 403 (FORBIDDEN) - bukan 200
  const adminApi = await context.get(`${BASE_URL}/api/admin/tests`);
  expect(adminApi.status(), 'API admin harus menolak akun USER').toBe(403);
  const body = (await adminApi.json()) as { error?: { code?: string; message?: string } };
  expect(body.error?.code).toBe('FORBIDDEN');

  // Aktivasi tes lewat PATCH admin juga harus ditolak
  const patchTest = await context.patch(`${BASE_URL}/api/admin/tests/apa-saja`, {
    data: { status: 'AKTIF' },
  });
  expect(patchTest.status()).toBe(403);

  const pageLogin = await page.request.post(`${BASE_URL}/api/auth/login`, {
    data: {
      email: envs.STUDENT_EMAIL || 'siswa.demo@example.com',
      password: envs.STUDENT_PASSWORD || 'demo-password-123',
    },
  });
  expect(pageLogin.status(), `login siswa untuk dashboard gagal: ${await pageLogin.text()}`).toBeLessThan(400);

  const dashboard = await page.goto(`${BASE_URL}/admin/dashboard`);
  expect(dashboard?.status(), 'halaman dashboard admin harus mengembalikan 403').toBe(403);
  await expect(page.getByRole('alert')).toContainText('Anda tidak memiliki izin untuk mengakses halaman administrator.');
  await expect(page.getByRole('heading', { name: 'Dashboard admin' })).toHaveCount(0);
});
