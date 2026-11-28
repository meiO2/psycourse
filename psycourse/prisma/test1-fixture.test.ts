import { describe, expect, it, vi } from "vitest";
import { sampleQuestions } from "../lib/data";
import { ensureTest1Fixture } from "./test1-fixture";

type QuestionRecord = {
  id: string;
  testId: string;
  urutan: number;
  teks: string;
  pilihan: string[];
  kunciJawaban: number;
  penjelasan: string;
  dibuatDengan: string | null;
  status: string;
};

type ConditionalUpdate = {
  id: string;
  testId: string;
  urutan: number;
  status: "DRAFT";
  dibuatDengan: string;
  teks: string;
  pilihan: { equals: string[] };
  kunciJawaban: number;
  penjelasan: string;
};

function fixtureRows(status: string): QuestionRecord[] {
  return sampleQuestions.map((question, index) => ({
    id: `question-${index + 1}`,
    testId: "test-1",
    urutan: index + 1,
    teks: question.question,
    pilihan: [...question.choices],
    kunciJawaban: question.answer,
    penjelasan: question.explanation,
    dibuatDengan: "Placeholder FE (lib/data.ts)",
    status,
  }));
}

function createStore(
  initialRows: QuestionRecord[] = [],
  beforeConditionalUpdate?: (rows: Map<number, QuestionRecord>, where: ConditionalUpdate) => void,
) {
  const rows = new Map(initialRows.map((question) => [question.urutan, structuredClone(question)]));
  let nextId = rows.size + 1;
  const question = {
    findUnique: vi.fn(async ({ where }: { where: { testId_urutan: { testId: string; urutan: number } } }) => {
      const row = rows.get(where.testId_urutan.urutan);
      return row?.testId === where.testId_urutan.testId ? structuredClone(row) : null;
    }),
    create: vi.fn(async ({ data }: {
      data: Omit<QuestionRecord, "id"> & { status: "AKTIF" };
    }) => {
      const row = { ...data, id: `question-${nextId++}` };
      rows.set(row.urutan, row);
      return row;
    }),
    updateMany: vi.fn(async ({ where, data }: { where: ConditionalUpdate; data: { status: "AKTIF" } }) => {
      beforeConditionalUpdate?.(rows, where);
      const row = [...rows.values()].find((candidate) => candidate.id === where.id);
      if (
        !row
        || row.testId !== where.testId
        || row.urutan !== where.urutan
        || row.status !== where.status
        || row.dibuatDengan !== where.dibuatDengan
        || row.teks !== where.teks
        || JSON.stringify(row.pilihan) !== JSON.stringify(where.pilihan.equals)
        || row.kunciJawaban !== where.kunciJawaban
        || row.penjelasan !== where.penjelasan
      ) {
        return { count: 0 };
      }
      row.status = data.status;
      return { count: 1 };
    }),
  };
  const transaction = async (
    callback: (transaction: { question: typeof question }) => Promise<void>,
  ): Promise<void> => callback({ question });
  return {
    rows,
    question,
    db: {
      question,
      $transaction: vi.fn(transaction),
    },
  };
}

describe("Test 1 seed fixture", () => {
  it("creates five active fixture questions when all positions are empty", async () => {
    const store = createStore();

    await ensureTest1Fixture(store.db, "test-1");

    const questions = [...store.rows.values()].sort((a, b) => a.urutan - b.urutan);
    expect(questions).toHaveLength(5);
    expect(questions.every((question) => question.status === "AKTIF")).toBe(true);
    expect(questions.map((question) => question.kunciJawaban)).toEqual(
      sampleQuestions.map((question) => question.answer),
    );
  });

  it("repairs existing draft fixtures without rewriting their content", async () => {
    const existing = fixtureRows("DRAFT");
    const store = createStore(existing);

    await ensureTest1Fixture(store.db, "test-1");

    expect([...store.rows.values()].every((question) => question.status === "AKTIF")).toBe(true);
    const content = (question: QuestionRecord) => [
      question.id,
      question.testId,
      question.urutan,
      question.teks,
      question.pilihan,
      question.kunciJawaban,
      question.penjelasan,
      question.dibuatDengan,
    ];
    expect([...store.rows.values()].map(content)).toEqual(
      existing.map(content),
    );
    expect(store.question.updateMany).toHaveBeenCalledTimes(5);
    expect(store.question.create).not.toHaveBeenCalled();
  });

  it("does not reactivate an inactive fixture", async () => {
    const store = createStore(fixtureRows("NONAKTIF"));

    await ensureTest1Fixture(store.db, "test-1");

    expect([...store.rows.values()].every((question) => question.status === "NONAKTIF")).toBe(true);
    expect(store.question.updateMany).not.toHaveBeenCalled();
  });

  it("does not duplicate fixture rows on repeated seed calls", async () => {
    const store = createStore();

    await ensureTest1Fixture(store.db, "test-1");
    await ensureTest1Fixture(store.db, "test-1");

    expect(store.rows.size).toBe(5);
    expect(store.question.create).toHaveBeenCalledTimes(5);
    expect(store.question.updateMany).not.toHaveBeenCalled();
  });

  it.each(["AKTIF", "DRAFT"] as const)("does not overwrite a non-fixture admin %s question", async (status) => {
    const adminQuestion: QuestionRecord = {
      id: "admin-question",
      testId: "test-1",
      urutan: 3,
      teks: "Admin-authored question",
      pilihan: ["X", "Y"],
      kunciJawaban: 0,
      penjelasan: "Admin-authored explanation",
      dibuatDengan: "admin",
      status,
    };
    const store = createStore([adminQuestion]);

    await expect(ensureTest1Fixture(store.db, "test-1")).rejects.toThrow(
      "bukan fixture yang dikenali",
    );

    expect(store.rows.get(3)).toEqual(adminQuestion);
    expect(store.question.create).not.toHaveBeenCalled();
    expect(store.question.updateMany).not.toHaveBeenCalled();
  });

  it("rejects a matching marker with changed fixture content", async () => {
    const changedFixture = fixtureRows("DRAFT");
    changedFixture[0].teks = "Changed after fixture creation";
    const store = createStore(changedFixture);

    await expect(ensureTest1Fixture(store.db, "test-1")).rejects.toThrow(
      "bukan fixture yang dikenali",
    );

    expect(store.question.create).not.toHaveBeenCalled();
    expect(store.question.updateMany).not.toHaveBeenCalled();
  });

  it("rejects a fixture changed after preflight using a conditional update", async () => {
    const draftFixtures = fixtureRows("DRAFT");
    const store = createStore(draftFixtures, (rows, where) => {
      const row = [...rows.values()].find((candidate) => candidate.id === where.id);
      if (row) row.teks = "Admin changed this during preflight";
    });

    await expect(ensureTest1Fixture(store.db, "test-1")).rejects.toThrow(
      "berubah setelah preflight",
    );

    expect(store.rows.get(1)?.status).toBe("DRAFT");
    expect(store.rows.get(1)?.teks).toBe("Admin changed this during preflight");
  });

  it("rejects the fixture if its answer choices changed after preflight", async () => {
    const changedFixture = fixtureRows("DRAFT");
    const store = createStore(changedFixture, (rows, where) => {
      const row = [...rows.values()].find((candidate) => candidate.id === where.id);
      if (row) row.pilihan = ["Changed", "choices"];
    });

    await expect(ensureTest1Fixture(store.db, "test-1")).rejects.toThrow(
      "berubah setelah preflight",
    );
    expect(store.rows.get(1)?.status).toBe("DRAFT");
  });
});
