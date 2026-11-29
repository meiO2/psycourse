// Test tulis-ditolak: POST/PATCH/DELETE API admin dengan sesi siswa.
// Membuktikan per operasi:
// - Respons HTTP 403 dengan kode FORBIDDEN
// - Database tidak berubah (jumlah tes, soal, course, dan status tes tetap sama)
// Referensi kontrol: operasi yang sama dengan sesi ADMIN berhasil.
import { test, expect, request as pwRequest } from '@playwright/test';

const envs = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const BASE_URL = envs.BASE_URL || 'http://localhost:3000';

async function loginAs(context: any, email: string, password: string) {
  const res = await context.post(`${BASE_URL}/api/auth/login`, {
    data: { email, password },
  });
  expect(res.status(), `login ${email} gagal: ${await res.text()}`).toBeLessThan(400);
}

async function adminState(context: any) {
  const [tests, courses, questions] = await Promise.all([
    context.get(`${BASE_URL}/api/admin/tests`),
    context.get(`${BASE_URL}/api/admin/courses`),
    context.get(`${BASE_URL}/api/admin/questions`),
  ]);
  const t = await tests.json();
  const c = await courses.json();
  const q = await questions.json();
  const activeTest = t.tests?.find((x: any) => x.status === 'AKTIF');
  return {
    testCount: t.tests?.length ?? -1,
    questionCount: q.questions?.length ?? -1,
    courseCount: c.courses?.length ?? -1,
    activeTestId: activeTest?.id ?? null,
    activeTestStatus: activeTest?.status ?? null,
  };
}

test('POST/PATCH/DELETE API admin dengan sesi siswa: 403 dan database tidak berubah', async () => {
  // Konteks admin sebagai kontrol (state awal & verifikasi database)
  const admin = await pwRequest.newContext({ baseURL: BASE_URL });
  await loginAs(admin, envs.ADMIN_EMAIL || 'admin.demo@example.com', envs.ADMIN_PASSWORD || 'demo-password-123');
  const before = await adminState(admin);

  // Konteks siswa
  const siswa = await pwRequest.newContext({ baseURL: BASE_URL });
  await loginAs(siswa, envs.STUDENT_EMAIL || 'siswa.demo@example.com', envs.STUDENT_PASSWORD || 'demo-password-123');
  const me = (await (await siswa.get(`${BASE_URL}/api/me`)).json()) as { role: string };
  expect(me.role).toBe('USER');

  // --- POST: buat course ---
  const postCourse = await siswa.post(`${BASE_URL}/api/admin/courses`, {
    data: { judul: 'Siswa Illegal', slug: `siswa-illegal-${Date.now()}`, ikon: 'brain', warna: '#123456', subjudul: '', deskripsi: '' },
  });
  expect(postCourse.status(), 'POST course siswa harus 403').toBe(403);
  expect(((await postCourse.json()) as any).error?.code).toBe('FORBIDDEN');

  // --- POST: buat versi tes ---
  const categoryId = (await (await admin.get(`${BASE_URL}/api/admin/courses`)).json()).courses?.[0]?.id;
  const postTest = await siswa.post(`${BASE_URL}/api/admin/tests`, {
    data: { categoryId, type: 'TEST_1', status: 'DRAFT' },
  });
  expect(postTest.status(), 'POST tes siswa harus 403').toBe(403);
  expect(((await postTest.json()) as any).error?.code).toBe('FORBIDDEN');

  // --- POST: buat soal ---
  const testId = categoryId
    ? ((await (await admin.get(`${BASE_URL}/api/admin/tests`)).json()).tests?.find((t: any) => t.categoryId === categoryId && t.type === 'TEST_1')?.id)
    : null;
  const postQuestion = await siswa.post(`${BASE_URL}/api/admin/questions`, {
    data: { testId, question: 'soal illegal', choices: ['a', 'b', 'c', 'd'], answer: 1, explanation: '', status: 'aktif' },
  });
  expect(postQuestion.status(), 'POST soal siswa harus 403').toBe(403);
  expect(((await postQuestion.json()) as any).error?.code).toBe('FORBIDDEN');

  // --- PATCH: ubah status tes ---
  const patchTest = await siswa.patch(`${BASE_URL}/api/admin/tests/${before.activeTestId ?? 'cari-ga-ada'}`, {
    data: { status: 'NONAKTIF' },
  });
  expect(patchTest.status(), 'PATCH tes siswa harus 403').toBe(403);
  expect(((await patchTest.json()) as any).error?.code).toBe('FORBIDDEN');

  // --- PATCH: ubah course ---
  const patchCourse = await siswa.patch(`${BASE_URL}/api/admin/courses/${categoryId ?? 'cari-ga-ada'}`, {
    data: { judul: 'Diganti Siswa' },
  });
  expect(patchCourse.status(), 'PATCH course siswa harus 403').toBe(403);
  expect(((await patchCourse.json()) as any).error?.code).toBe('FORBIDDEN');

  // --- PATCH: ubah soal ---
  const patchQuestion = await siswa.patch(`${BASE_URL}/api/admin/questions/${testId ?? 'cari-ga-ada'}`, {
    data: { question: 'diganti siswa' },
  });
  expect(patchQuestion.status(), 'PATCH soal siswa harus 403').toBe(403);
  expect(((await patchQuestion.json()) as any).error?.code).toBe('FORBIDDEN');

  // --- DELETE: hapus soal ---
  const delQuestion = await siswa.delete(`${BASE_URL}/api/admin/questions/${testId ?? 'cari-ga-ada'}`);
  expect(delQuestion.status(), 'DELETE soal siswa harus 403').toBe(403);
  expect(((await delQuestion.json()) as any).error?.code).toBe('FORBIDDEN');

  // --- DELETE: hapus tes ---
  const delTest = await siswa.delete(`${BASE_URL}/api/admin/tests/${before.activeTestId ?? 'cari-ga-ada'}`);
  expect(delTest.status(), 'DELETE tes siswa harus 403').toBe(403);
  expect(((await delTest.json()) as any).error?.code).toBe('FORBIDDEN');

  // --- DELETE: hapus course ---
  const delCourse = await siswa.delete(`${BASE_URL}/api/admin/courses/${categoryId ?? 'cari-ga-ada'}`);
  expect(delCourse.status(), 'DELETE course siswa harus 403').toBe(403);
  expect(((await delCourse.json()) as any).error?.code).toBe('FORBIDDEN');

  // Verifikasi database: tidak ada perubahan
  const after = await adminState(admin);
  expect(after.testCount, 'jumlah versi tes tidak boleh berubah').toBe(before.testCount);
  expect(after.questionCount, 'jumlah soal tidak boleh berubah').toBe(before.questionCount);
  expect(after.courseCount, 'jumlah course tidak boleh berubah').toBe(before.courseCount);
  expect(after.activeTestId, 'tes aktif yang sama tetap ada').toBe(before.activeTestId);
  expect(after.activeTestStatus, 'status tes aktif tidak boleh berubah').toBe(before.activeTestStatus);

  // Kontrol: operasi yang sama dengan sesi ADMIN diizinkan (membuktikan 403 karena role, bukan bug lain)
  const adminPost = await admin.post(`${BASE_URL}/api/admin/questions`, {
    data: { testId, question: 'kontrol admin', choices: ['a', 'b', 'c', 'd'], answer: 1, explanation: '', status: 'draft' },
  });
  expect(adminPost.status()).toBe(201);
  const { id: ctrlId } = await adminPost.json();
  await admin.delete(`${BASE_URL}/api/admin/questions/${ctrlId}`); // bersihkan
});
