"use client";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import LanguageSwitcher from "@/components/LanguageSwitcher";
import { PageIntro } from "@/components/UI";

type Section = { title: string; body: string };
type PublishedPolicy = { version: string; id: string; en: string; publishedAt: string | null };

type LegalDocumentPageProps = {
  type: "terms" | "privacy";
  title: string;
  titleEn: string;
  description: string;
  descriptionEn: string;
  updatedAt: string;
  draftNotice: string;
  fallbackId: Section[];
  fallbackEn: Section[];
  otherDocument: { href: string; label: string };
};

// Mendengarkan perubahan bahasa dari LanguageSwitcher (localStorage + event).
// Tetap kompatibel dengan kedua nama kunci yang dipakai di repo.
function useLanguageFlag(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      window.addEventListener("storage", onChange);
      window.addEventListener("psycourse-language-change", onChange);
      return () => {
        window.removeEventListener("storage", onChange);
        window.removeEventListener("psycourse-language-change", onChange);
      };
    },
    () => localStorage.getItem("psycourse-language") === "en",
    () => false,
  );
}

export function LegalDocumentPage({
  type,
  title,
  titleEn,
  description,
  descriptionEn,
  updatedAt,
  draftNotice,
  fallbackId,
  fallbackEn,
  otherDocument,
}: LegalDocumentPageProps) {
  const [published, setPublished] = useState<PublishedPolicy | null>(null);
  const [loadError, setLoadError] = useState("");
  const english = useLanguageFlag();

  useEffect(() => {
    let active = true;
    async function loadPublishedPolicy() {
      try {
        const response = await fetch(`/api/legal/${type}`, { cache: "no-store" });
        const result: PublishedPolicy & { error?: { code?: string; message?: string } } = await response.json();
        if (!response.ok) {
          if (response.status !== 404 || result.error?.code !== "POLICY_NOT_PUBLISHED") {
            throw new Error(result.error?.message || "Gagal memuat dokumen hukum terbaru.");
          }
          return;
        }
        if (active) setPublished(result);
      } catch (error) {
        if (active) setLoadError(error instanceof Error ? error.message : "Gagal memuat dokumen hukum terbaru.");
      }
    }
    void loadPublishedPolicy();
    return () => {
      active = false;
    };
  }, [type]);

  const publishedDate = published?.publishedAt
    ? new Intl.DateTimeFormat("id-ID", { dateStyle: "long" }).format(new Date(published.publishedAt))
    : null;

  const splitParagraphs = (text: string): Section[] => text.split(/\r?\n(?:[ \t]*\r?\n)+/).filter(Boolean).map((chunk) => { const sep = chunk.indexOf("\n"); const firstLine = sep === -1 ? chunk : chunk.slice(0, sep); const isHeading = /^\d+[\.\)]\s|^(Terakhir|Last)/.test(firstLine.trim()); if (isHeading && sep !== -1) { return { title: firstLine.trim(), body: chunk.slice(sep + 1).trim() }; } return { title: "", body: chunk.trim() }; });

  // Konten yang dirender: satu bahasa saja sesuai toggle.
  const shownId = published ? splitParagraphs(published.id) : fallbackId;
  const shownEn = published ? splitParagraphs(published.en) : fallbackEn;

  return (
    <div className="app-shell">
      <header className="app-topbar">
        <div className="container app-topbar-inner">
          <Link href="/" aria-label="PsyCourse home">
            <Image src="/psycourse-logo.png" alt="PsyCourse" width={145} height={55} />
          </Link>
          <div className="topbar-right">
            <Link href="/register" className="button button-primary">
              {english ? "Create account" : "Buat akun"}
            </Link>
            <LanguageSwitcher />
          </div>
        </div>
      </header>
      <main className="app-main">
        <div className="container legal-copy">
          <PageIntro
            eyebrow="LEGAL / HUKUM"
            title={english ? titleEn : title}
            description={english ? descriptionEn : description}
          />
          {loadError && (
            <div className="notice warning" role="alert">
              {loadError} {english ? "Showing the available copy of the document." : "Menampilkan salinan dokumen yang tersedia."}
            </div>
          )}
          {english ? (
            <>
              {published ? (
                <p>
                  <strong>Version:</strong> {published.version}
                  {publishedDate && <> · <strong>Published:</strong> {publishedDate}</>}
                </p>
              ) : (
                <>
                  <div className="notice warning">{draftNotice}</div>
                  <p><strong>Last updated:</strong> {updatedAt}</p>
                </>
              )}
              {shownEn.map((paragraph, index) => (
                <p key={`en-${index}`} style={{ whiteSpace: "pre-wrap" }}>{paragraph.title && <strong>{paragraph.title}</strong>}{paragraph.title ? " " : ""}{paragraph.body}</p>
              ))}
            </>
          ) : (
            <>
              {published ? (
                <p>
                  <strong>Versi:</strong> {published.version}
                  {publishedDate && <> · <strong>Diterbitkan:</strong> {publishedDate}</>}
                </p>
              ) : (
                <>
                  <div className="notice warning">{draftNotice}</div>
                  <p><strong>Terakhir diperbarui:</strong> {updatedAt}</p>
                </>
              )}
              {shownId.map((paragraph, index) => (
                <p key={`id-${index}`} style={{ whiteSpace: "pre-wrap" }}>{paragraph.title && <strong>{paragraph.title}</strong>}{paragraph.title ? " " : ""}{paragraph.body}</p>
              ))}
            </>
          )}
          <p>
            <Link href={otherDocument.href}>{otherDocument.label} →</Link>
          </p>
        </div>
      </main>
    </div>
  );
}
