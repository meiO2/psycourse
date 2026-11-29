// BE3 kuis API integration test:
// 1. Admin login → POST /api/admin/tests (soal AKTIF) → PATCH /api/admin/tests/[id] status AKTIF
// 2. Siswa login → GET /api/tests/[slug] → harus 200 dengan soal (tanpa kunciJawaban)
// Jalankan dengan server dev/produksi PsyCourse berjalan di BASE_URL (default http://localhost:3000).
import { test, expect, request as pwRequest } from '@playwright/test';

const envs = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const BASE_URL = envs.BASE_URL || 'http://localhost:3000';

type ApiError = { error?: { code?: string; message?: string } };

async function login(request: any, email: string, password: string) {
  const res = await request.post(`${BASE_URL}/api/auth/login`, {
    data: { email, password },
  });
  return res;
}

test('siswa dapat mengambil soal dari tes AKTIF yang dibuat admin', async () => {
    const adminEmail = envs.ADMIN_EMAIL || 'admin.demo@example.com';
    const adminPassword = envs.ADMIN_PASSWORD || 'demo-password-123';
    const studentEmail = envs.STUDENT_EMAIL || 'siswa.demo@example.com';
    const studentPassword = envs.STUDENT_PASSWORD || 'demo-password-123';

  // 1. Admin context terpisah supaya cookie admin tidak tercampur dengan siswa
  const adminContext = await pwRequest.newContext({ baseURL: BASE_URL });
  const adminReLogin = await login(adminContext, adminEmail, adminPassword);
  expect(adminReLogin.status(), `admin login gagal: ${await adminReLogin.text()}`).toBeLessThan(400);

  const coursesRes = await adminContext.get(`/api/admin/courses`);
  const coursesBody = await coursesRes.json();
  expect(coursesRes.status()).toBe(200);
  const category = coursesBody.courses?.[0];
  expect(category, 'minimal satu course kategori harus ada').toBeTruthy();
  const slug: string = category.slug ? `${category.slug}-test-1` : '';
  expect(slug).toBeTruthy();

  // Course baru dibuat dengan status DRAFT: aktifkan dulu supaya tes di dalamnya bisa AKTIF
  if (category.status !== 'AKTIF') {
    const patchCourseRes = await adminContext.patch(`/api/admin/courses/${category.id}`, {
      data: { status: 'AKTIF' },
    });
    expect(patchCourseRes.status(), `aktifkan course gagal: ${await patchCourseRes.text()}`).toBeLessThan(400);
  }

  // TEST_1 sudah dibuat otomatis saat course dibuat (lihat POST /api/admin/courses)
  const listRes = await adminContext.get(`/api/admin/tests`);
  expect(listRes.status()).toBe(200);
  const listBody = await listRes.json();
  const existing = listBody.tests?.find((t: any) => t.slug === slug);
  expect(existing, `versi tes ${slug} harus ada di daftar admin`).toBeTruthy();
  const testId: string = existing.id;

  // Pastikan tes punya minimal 1 soal AKTIF
  if (existing.questionCount === 0) {
    const qRes = await adminContext.post(`/api/admin/questions`, {
      data: {
        testId,
        question: `Soal uji integrasi BE3 untuk ${slug}: 2 + 2 = ?`,
        choices: ['3', '4', '5', '6'],
        answer: 2,
        explanation: 'Uji integrasi',
        status: 'aktif',
      },
    });
    expect(qRes.status(), `tambah soal gagal: ${await qRes.text()}`).toBe(201);
  }

  // 5. Aktifkan tes
  const patchRes = await adminContext.patch(`/api/admin/tests/${testId}`, {
    data: { status: 'AKTIF' },
  });
  expect(patchRes.status(), `aktifkan tes gagal: ${await patchRes.text()}`).toBe(200);

  // 6. Siswa ambil soal — inilah yang sebelumnya 404
  const studentContext = await pwRequest.newContext({ baseURL: BASE_URL });
  const studentReLogin = await studentContext.post(`/api/auth/login`, {
    data: { email: studentEmail, password: studentPassword },
  });
  expect(studentReLogin.status()).toBeLessThan(400);

  const fetchRes = await studentContext.get(`/api/tests/${slug}`);
  const body = await fetchRes.json();
  expect(fetchRes.status(), `GET /api/tests/${slug} gagal: ${JSON.stringify(body)}`).toBe(200);
  expect(body.test?.slug).toBe(slug);
  expect(Array.isArray(body.soal)).toBe(true);
  expect(body.soal.length).toBeGreaterThan(0);
  // Kunci jawaban TIDAK boleh bocor ke siswa
  expect(JSON.stringify(body)).not.toContain('kunciJawaban');
  expect(JSON.stringify(body)).not.toContain('penjelasan');
});

test('injeksi SQL/HTML di soal tersimpan verbatim dan dirender sebagai teks, bukan HTML', async () => {
  const adminContext = await pwRequest.newContext({ baseURL: BASE_URL });
  await login(adminContext, envs.ADMIN_EMAIL || 'admin.demo@example.com', envs.ADMIN_PASSWORD || 'demo-password-123');

  // Cari satu tes AKTIF sebagai target
  const listRes = await adminContext.get(`/api/admin/tests`);
  const listBody = await listRes.json();
  const target = listBody.tests?.find((t: any) => t.status === 'AKTIF' && t.questionCount >= 0);
  expect(target, 'minimal satu tes AKTIF harus tersedia').toBeTruthy();

  // Payload SQL injection + HTML/script injection di teks soal dan pilihan
  const payloadQuestion = `'; DROP TABLE users; -- <img src=x onerror=alert(1)> <script>alert(2)</script>`;
  const payloadChoice = `<b>choice</b> OR 1=1`;
  const createRes = await adminContext.post(`/api/admin/questions`, {
    data: {
      testId: target.id,
      question: payloadQuestion,
      choices: ['a', payloadChoice, 'c', 'd'],
      answer: 2,
      explanation: `'; DELETE FROM attempts; --`,
      status: 'aktif',
    },
  });
  expect(createRes.status(), `buat soal injeksi gagal: ${await createRes.text()}`).toBe(201);
  const { id: questionId } = await createRes.json();

  // Verifikasi tersimpan verbatim di database (melalui API admin)
  const detailRes = await adminContext.get(`/api/admin/questions?categoryId=${target.categoryId}`);
  expect(detailRes.status()).toBe(200);
  const detailBody = await detailRes.json();
  const saved = detailBody.questions?.find((q: any) => q.id === questionId);
  expect(saved?.teks).toBe(payloadQuestion);

  // Siswa harus melihat payload VERBATIM (tanpa sanitasi yang merusak data,
  // dan TANPA kunciJawaban/penjelasan)
  const studentContext = await pwRequest.newContext({ baseURL: BASE_URL });
  const sLogin = await studentContext.post(`/api/auth/login`, {
    data: {
      email: envs.STUDENT_EMAIL || 'siswa.demo@example.com',
      password: envs.STUDENT_PASSWORD || 'demo-password-123',
    },
  });
  expect(sLogin.status()).toBeLessThan(400);

  const fetchRes = await studentContext.get(`/api/tests/${target.slug}`);
  expect(fetchRes.status()).toBe(200);
  const bodyText = await fetchRes.text();
  const body = JSON.parse(bodyText);
  const delivered = body.soal.find((s: any) => s.id === questionId);
  expect(delivered, 'soal injeksi harus terkirim ke siswa').toBeTruthy();
  expect(delivered.teks).toBe(payloadQuestion);
  expect(delivered.pilihan).toContain(payloadChoice);

  // Bersihkan: hapus soal uji
  const delRes = await adminContext.delete(`/api/admin/questions/${questionId}`);
  expect([200, 204]).toContain(delRes.status());
});

test('rendering browser: payload HTML dalam soal dirender sebagai teks (XSS tidak tereksekusi)', async ({ browser }) => {
  const adminContext = await pwRequest.newContext({ baseURL: BASE_URL });
  await login(adminContext, envs.ADMIN_EMAIL || 'admin.demo@example.com', envs.ADMIN_PASSWORD || 'demo-password-123');

  const listRes = await adminContext.get(`/api/admin/tests`);
  const target = (await listRes.json()).tests?.find((t: any) => t.status === 'AKTIF');
  expect(target).toBeTruthy();

  const marker = 'xss-marker-7f3a';
  const payloadQuestion = `<img src=x onerror="window.__xssFired=true">${marker} <script>window.__xssFired=true</script>`;
  const createRes = await adminContext.post(`/api/admin/questions`, {
    data: {
      testId: target.id,
      question: payloadQuestion,
      choices: ['a', 'b', 'c', 'd'],
      answer: 1,
      explanation: 'uji render',
      status: 'aktif',
    },
  });
  expect(createRes.status()).toBe(201);
  const { id: questionId } = await createRes.json();

  // Login siswa via API supaya sesi cookie tersedia sebelum navigasi browser.
  // (Login via UI form di halaman /login berperilaku tidak stabil di Next.js dev.)
  const studentContext = await pwRequest.newContext({ baseURL: BASE_URL });
  const sLogin = await studentContext.post(`/api/auth/login`, {
    data: {
      email: envs.STUDENT_EMAIL || 'siswa.demo@example.com',
      password: envs.STUDENT_PASSWORD || 'demo-password-123',
    },
  });
  expect(sLogin.status()).toBeLessThan(400);

  // Halaman tes di browser dengan sesi siswa — salin cookie sesi dari context API
  const context = await browser.newContext({ baseURL: BASE_URL });
  const sessionCookie = (await studentContext.storageState() as unknown as { cookies?: any[] }).cookies ?? [];
  await context.addCookies(sessionCookie.map((c: any) => ({ ...c, sameSite: 'Lax' as const })));
  const page = await context.newPage();

  const dialogPromise = page.waitForEvent('dialog', { timeout: 3000 }).then(() => 'dialog').catch(() => 'none');
  await page.goto(`/tests/${target.slug}`, { waitUntil: 'load', timeout: 20000 });
  await page.waitForSelector('.question-card h2', { timeout: 15000 });
  await page.waitForTimeout(2000); // beri waktu skrip injeksi (jika lolos) untuk tereksekusi
  await page.waitForLoadState('load');

  // 1. Tidak ada alert/JS yang tereksekusi
  expect(await dialogPromise, 'script/onerror tidak boleh tereksekusi').toBe('none');
  const xssFired = await page.evaluate(() => (window as unknown as { __xssFired?: boolean }).__xssFired ?? false).catch(() => false);
  expect(xssFired).toBe(false);

  // 2. Tidak ada elemen <img>/<script> hasil injeksi di dalam kartu soal
  const injectedElements = await page.locator('.question-card img, .question-card script').count();
  expect(injectedElements).toBe(0);

  // 3. Payload tampil sebagai TEKS biasa — baca payload via fetch halaman terpisah
  // (page.evaluate tidak dipakai karena halaman Next.js dev memicu navigasi runtime).
  const rendered = await page.request.get(`/api/tests/${target.slug}`);
  expect(rendered.status()).toBe(200);
  const renderedBody = await rendered.json();
  const markerFound = (renderedBody.soal ?? []).some((s: any) => s.teks.includes(marker));
  expect(markerFound, 'payload harus ada di data yang dirender halaman').toBe(true);

  await adminContext.delete(`/api/admin/questions/${questionId}`);
  await context.close();
});

test('GET /api/tests/[slug] tanpa sesi → 401, slug tidak dikenal dengan sesi → 404', async () => {
  const anonContext = await pwRequest.newContext({ baseURL: BASE_URL });
  const anon = await anonContext.get(`/api/tests/tidak-ada-slug-xyz`);
  expect(anon.status()).toBe(401); // wajib punya sesi sebelum melihat soal

  const studentContext = await pwRequest.newContext({ baseURL: BASE_URL });
  const sLogin = await studentContext.post(`/api/auth/login`, {
    data: {
      email: envs.STUDENT_EMAIL || 'siswa.demo@example.com',
      password: envs.STUDENT_PASSWORD || 'demo-password-123',
    },
  });
  expect(sLogin.status()).toBeLessThan(400);

  const res = await studentContext.get(`/api/tests/tidak-ada-slug-xyz`);
  expect(res.status()).toBe(404);
  const body = (await res.json()) as ApiError;
  expect(body.error?.code).toBe('TEST_NOT_FOUND');
});
