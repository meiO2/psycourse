import { describe, expect, it, vi } from "vitest";
import { sampleQuestions } from "../lib/data";
import { ensureTest1Placeholder } from "./test1-placeholder";

type QuestionRecord = {
  testId: string;
  urutan: number;
  teks: string;
  pilihan: string[];
  kunciJawaban: number;
  penjelasan: string;
  dibuatDengan: string | null;
  status: string;
};

function createStore(existing: QuestionRecord[] = []) {
  const rows = new Map(existing.map((question) => [question.urutan, structuredClone(question)]));
  const createMany = vi.fn(async ({ data }: {
    data: Omit<QuestionRecord, "dibuatDengan">[] & Array<{ dibuatDengan: string }>;
    skipDuplicates: true;
  }) => {
    let count = 0;
    for (const question of data) {
      if (!rows.has(question.urutan)) {
        rows.set(question.urutan, structuredClone(question));
        count += 1;
      }
    }
    return { count };
  });
  return { rows, db: { question: { createMany } }, createMany };
}

describe("Test 1 draft placeholder seed", () => {
  it("creates only DRAFT placeholders in empty slots", async () => {
    const store = createStore();

    await ensureTest1Placeholder(store.db, "test-1");

    const questions = [...store.rows.values()].sort((a, b) => a.urutan - b.urutan);
    expect(questions).toHaveLength(5);
    expect(questions.every((question) => question.status === "DRAFT")).toBe(true);
    expect(questions.every((question) => question.dibuatDengan === "Placeholder FE (lib/data.ts)")).toBe(true);
    expect(questions.map((question) => question.kunciJawaban)).toEqual(
      sampleQuestions.map((question) => question.answer),
    );
    expect(store.createMany).toHaveBeenCalledWith({
      data: expect.any(Array),
      skipDuplicates: true,
    });
    expect(store.createMany.mock.calls[0][0].data.every((question) => question.status === "DRAFT")).toBe(true);
  });

  it("does not overwrite existing admin questions or duplicate placeholders", async () => {
    const adminActive: QuestionRecord = {
      testId: "test-1",
      urutan: 1,
      teks: "Official active question",
      pilihan: ["A", "B"],
      kunciJawaban: 1,
      penjelasan: "Official explanation",
      dibuatDengan: "admin",
      status: "AKTIF",
    };
    const adminDraft: QuestionRecord = {
      ...adminActive,
      urutan: 2,
      teks: "Admin draft question",
      status: "DRAFT",
    };
    const store = createStore([adminActive, adminDraft]);

    await ensureTest1Placeholder(store.db, "test-1");
    await ensureTest1Placeholder(store.db, "test-1");

    expect(store.rows.get(1)).toEqual(adminActive);
    expect(store.rows.get(2)).toEqual(adminDraft);
    expect(store.rows.size).toBe(5);
    expect(store.rows.get(3)?.status).toBe("DRAFT");
    expect(store.createMany).toHaveBeenCalledTimes(2);
    expect(store.createMany.mock.calls.every(([args]) => args.skipDuplicates)).toBe(true);
  });
});
