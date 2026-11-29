import Link from "next/link";

export default function ForbiddenPage() {
  return (
    <main className="app-main">
      <div className="container">
        <div className="notice warning" role="alert">
          Anda tidak memiliki izin untuk mengakses halaman administrator.
        </div>
        <Link className="text-link" href="/dashboard">Kembali ke dashboard siswa</Link>
      </div>
    </main>
  );
}
