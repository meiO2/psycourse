// BE3: pengambilan soal oleh siswa. GET /api/tests/[slug]
// Mengembalikan soal dari satu versi tes AKTIF tanpa membocorkan kunciJawaban
// (aturan di schema.prisma). Siswa wajib punya sesi (requireUser).
import { requireUser } from "@/lib/auth";
import { apiError, withErrors } from "@/lib/api";
import { ContentStatus } from "@/lib/generated/prisma/enums";
import { db } from "@/lib/db";

type RouteContext = { params: Promise<{ slug: string }> };

export const GET = withErrors(async (request, { params }: RouteContext) => {
  if (!request.headers.has("cookie")) {
    return apiError("UNAUTHENTICATED", "Silakan masuk terlebih dahulu.", 401);
  }
  const user = await requireUser();

  const { slug } = await params;
  const test = await db.test.findUnique({
    where: { slug },
    select: {
      id: true,
      slug: true,
      tipe: true,
      timerDetik: true,
      status: true,
      category: {
        select: {
          slug: true,
          judul: true,
          status: true,
        },
      },
      questions: {
        orderBy: { urutan: "asc" },
        select: {
          id: true,
          urutan: true,
          teks: true,
          pilihan: true,
        },
      },
    },
  });

  // 404: slug tidak ada, tes tidak AKTIF, kategori tidak AKTIF, atau tidak ada soal.
  if (
    !test ||
    test.status !== ContentStatus.AKTIF ||
    test.category.status !== ContentStatus.AKTIF ||
    test.questions.length === 0
  ) {
    return apiError("TEST_NOT_FOUND", "Tes tidak ditemukan atau belum tersedia.", 404);
  }

  // Soal untuk siswa: hanya field aman, tidak ada kunciJawaban / penjelasan.
  return Response.json(
    {
      test: {
        id: test.id,
        slug: test.slug,
        tipe: test.tipe,
        timerDetik: test.timerDetik,
        kategori: {
          slug: test.category.slug,
          judul: test.category.judul,
        },
      },
      siswa: { id: user.id, nama: user.nama },
      soal: test.questions.map((question) => ({
        id: question.id,
        urutan: question.urutan,
        teks: question.teks,
        pilihan: question.pilihan,
      })),
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
});
