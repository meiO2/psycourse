# QZ-13: start-or-resume attempt

Endpoint tetap `POST /api/tests/[slug]/attempts`. User berasal dari autentikasi
server. Tidak ada perubahan frontend, schema, migration, scoring, atau validasi
jawaban dalam perbaikan ini.

## Perilaku dan kontrak

- Pemeriksaan test aktif, soal aktif, dan entitlement tetap dilakukan sebelum
  start/resume. Tidak ada pengecualian akses untuk attempt lama.
- Satu attempt `BERLANGSUNG` untuk user dan test yang sama: gunakan ID,
  `mulaiPada`, `deadlineAt`, `totalSoal`, dan jawaban existing.
- Tidak ada attempt `BERLANGSUNG`: buat attempt baru menggunakan aturan existing.
  Ini mempertahankan kemampuan mengulang Practice setelah attempt selesai.
- Lebih dari satu attempt `BERLANGSUNG`: HTTP 409 dengan
  `error.code = "ATTEMPT_RECOVERY_CONFLICT"` dan pesan
  `Ada beberapa percobaan berlangsung. Hubungi pengelola untuk memulihkan percobaan.`
  Tidak memilih, menghapus, menggabungkan, atau memfinalisasi duplikat. Kebijakan
  penolakan konflik ini telah disetujui pemilik tugas.
- Attempt yang ditemukan sudah lewat deadline: finalisasi melalui
  `finalizeLockedAttempt`, lalu kembalikan attempt itu sebagai `KEDALUWARSA`.
  Request yang sama tidak membuat pengganti atau memperbarui deadline.
- Jika submit/scheduler memfinalisasi attempt setelah lookup tetapi sebelum lock
  diperoleh, kembalikan status final attempt tersebut tanpa membuat pengganti.

Status sukses POST tetap **201** untuk create maupun resume demi kompatibilitas
route existing. Status ini tidak lagi dapat dipakai untuk menyimpulkan bahwa
record baru dibuat. Struktur existing dipertahankan dengan field tambahan
`answers`, menggunakan bentuk yang sama seperti GET attempt:

```ts
{
  attempt: {
    id: string;
    status: "BERLANGSUNG" | "SELESAI" | "KEDALUWARSA";
    mulaiPada: string; // tanggal ter-serialize sebagai ISO
    deadlineAt: string | null;
    totalSoal: number;
  };
  test: {
    id: string; slug: string;
    tipe: "TEST_1" | "TEST_2" | "PRACTICE";
    timerDetik: number | null;
    category: { slug: string; judul: string };
  };
  questions: Array<{ id: string; urutan: number; teks: string; pilihan: string[] }>;
  answers: Array<{ questionId: string; pilihan: number }>;
  serverNow: string;
}
```

Create mengembalikan `answers: []`; resume mengembalikan jawaban tersimpan,
termasuk indeks `0`. Kunci jawaban tidak dikirim. Respons final dari POST tidak
menambahkan skor: frontend mengambilnya melalui `GET /api/results/[id]` seperti
sebelumnya. `GET /api/attempts/[id]` tidak berubah.

## Transaksi dan pencegahan duplikasi

`startAttempt` memakai transaksi Prisma dengan isolation `ReadCommitted`:

1. `SELECT "id" FROM "User" WHERE "id" = userId FOR UPDATE`.
2. Setelah lock user didapat, cari maksimal dua attempt berlangsung milik user
   dan test yang diminta; lookup dan create berada pada transaksi yang sama.
3. Untuk resume, ambil row lock attempt melalui `lockAttempt`, lalu baca ulang
   status dan jawaban. Gunakan finalisasi existing jika expired.
4. Jika tidak ada kandidat, buat attempt baru dalam transaksi tersebut.

Lock user menyediakan baris stabil bahkan ketika belum ada attempt. Request
start kedua untuk user yang sama menunggu commit pertama; statement lookup
berikutnya pada ReadCommitted dapat melihat attempt yang baru dibuat.
Konsekuensinya, start untuk test berbeda milik user yang sama juga terserialisasi.

Urutan lock adalah user lalu attempt. Save/submit dan auto-submit existing hanya
mengunci attempt, sehingga tidak menambahkan urutan lock terbalik pada jalur
tersebut. Jawaban yang disimpan sebelum lock attempt diperoleh ikut terbaca.
Pencegahan ini berlaku untuk request melalui startAttempt; bukan constraint
database yang melarang semua penulis lain membuat duplikasi.

## Batasan dan keputusan lanjutan

- Entitlement expired tetap ditolak oleh pemeriksaan akses start existing.
  Apakah pemilik attempt boleh lanjut setelah entitlement habis memerlukan
  keputusan terpisah; perbaikan ini tidak memperlonggar akses.
- Jika scheduler telah memfinalisasi attempt **sebelum lookup**, tidak ada lagi
  kandidat BERLANGSUNG: POST mempertahankan perilaku membuat attempt baru.
  Recovery hasil lama tanpa ID versus niat mulai baru belum dapat dibedakan
  oleh kontrak sekarang. Tidak ditambahkan flag atau endpoint baru secara sepihak.
- POST menggunakan kembali Practice yang masih BERLANGSUNG sesuai mekanisme
  umum; setelah selesai tetap dapat membuat baru. Kebijakan abandon/restart
  sengaja di tengah attempt memerlukan keputusan produk terpisah.
- Konflik data lama dilaporkan melalui 409; pemilihan/perbaikan data duplikat
  memerlukan penanganan terpisah, bukan penghapusan otomatis.
- Soal/kunci tidak disnapshot oleh perbaikan ini. Perubahan bank soal di tengah
  attempt dan test yang tidak lagi aktif tetap merupakan batasan existing.
- Jawaban yang belum berhasil disimpan sebelum browser ditutup tidak dapat
  dipulihkan dari database.

## Integrasi frontend

Frontend saat ini sudah membaca `payload.answers` pada hasil POST maupun GET,
dan mengarahkan status non-BERLANGSUNG ke halaman hasil. Karena itu kehilangan
sessionStorage dapat dipulihkan melalui fallback POST yang sudah ada, selama
terdapat satu attempt berlangsung yang dapat diakses.

Tindak lanjut frontend: perlakukan storage hanya sebagai cache; tampilkan pesan
409 konflik; jangan menganggap semua kegagalan GET sebagai alasan memulai baru;
bedakan auth, jaringan, dan server error. Untuk aksi sengaja mulai baru/ulang,
sepakati kebijakan dengan backend terlebih dahulu. Mengganti sessionStorage
dengan localStorage saja tidak menyelesaikan masalah recovery.

## Verifikasi dan handover BE2

Regression unit test mencakup reuse pada ketiga mode, jawaban indeks 0,
pelestarian waktu/totalSoal, pemisahan user/test, akses ditolak, expired recovery,
finalisasi saat menunggu lock, konflik duplikat, Practice selesai lalu diulang,
serta dua start konkuren dengan mutex transaksi simulasi. Test terakhir memeriksa
satu create dan urutan pemanggilan lock/lookup, **bukan bukti locking PostgreSQL
nyata**. Tidak ada operasi database aktual selama verifikasi developer.

Setelah integrasi, BE2 dapat retest di lingkungan QA yang disetujui:

1. Simpan sebagian jawaban, catat ID dan waktu attempt, tutup browser/hilangkan
   cache sesi browser, login akun sama, buka test yang sama. Pastikan ID, jawaban,
   mulaiPada, deadlineAt, dan totalSoal tetap sama.
2. Periksa akun berbeda tidak memperoleh jawaban/attempt pengguna pertama.
3. Untuk Test 2 yang masih berjalan, timer tidak direset. Jika attempt masih
   BERLANGSUNG tetapi deadline terlewati saat recovery, pastikan dikembalikan
   sebagai expired tanpa record pengganti dari request itu.
4. Kirim dua start bersamaan pada user/test tanpa attempt berlangsung; verifikasi
   pada PostgreSQL QA hanya satu attempt baru. Ini verifikasi lanjutan BE2.
5. Periksa 409 pada duplikasi lama, entitlement ditolak, serta Practice bisa
   diulang sesudah selesai. Bedakan skenario scheduler sudah memfinalisasi
   sebelum lookup dari expired recovery pada langkah 3.

Formal retesting Katalon tetap tanggung jawab BE2.
