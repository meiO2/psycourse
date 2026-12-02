import { beforeEach, describe, expect, it, vi } from "vitest";
import { AttemptStatus } from "@/lib/generated/prisma/enums";

const { dbMock, txMock, accessMock, state, testQuestions } = vi.hoisted(() => {
  const testQuestions = [
    {
      id: "question-1",
      urutan: 1,
      teks: "Pilih jawaban.",
      pilihan: ["A", "B"],
      kunciJawaban: 1,
      status: "AKTIF",
    },
    {
      id: "question-2",
      urutan: 2,
      teks: "Pilih jawaban kedua.",
      pilihan: ["A", "B"],
      kunciJawaban: 0,
      status: "AKTIF",
    },
  ];
  const state = {
    test: {
      id: "test-1",
      categoryId: "category-1",
      slug: "test-1",
      tipe: "TEST_1",
      timerDetik: null as number | null,
      status: "AKTIF",
      category: { slug: "category", judul: "Category" },
      questions: testQuestions,
    },
    attempt: null as null | {
      id: string;
      userId: string;
      testId: string;
      status: string;
      mulaiPada: Date;
      deadlineAt: Date | null;
      selesaiPada: Date | null;
      totalSoal: number;
      skor: number | null;
      answers: Array<{ questionId: string; pilihan: number }>;
    },
  };

  const attemptWithTest = () => {
    if (!state.attempt) return null;
    return {
      ...state.attempt,
      test: {
        id: state.test.id,
        slug: state.test.slug,
        tipe: state.test.tipe,
        timerDetik: state.test.timerDetik,
        category: state.test.category,
      },
      answers: state.attempt.answers.map((answer) => ({ ...answer })),
    };
  };

  const tx = {
    $queryRaw: vi.fn(async (_query: TemplateStringsArray, ...values: unknown[]) => {
      if (_query.join("").includes('FROM "User"')) return [{ id: values[0] }];
      if (!state.attempt) return [];
      const requestedUserId = values[1];
      return requestedUserId !== undefined && requestedUserId !== state.attempt.userId ? [] : [{ id: state.attempt.id }];
    }),
    attempt: {
      findMany: vi.fn(async ({ where }: { where: { userId: string; testId: string; status: string } }) => {
        const attempt = state.attempt;
        return attempt && attempt.userId === where.userId && attempt.testId === where.testId && attempt.status === where.status
          ? [{ id: attempt.id }] : [];
      }),
      create: vi.fn(async ({ data }: { data: Omit<NonNullable<typeof state.attempt>, "id" | "skor" | "selesaiPada" | "answers"> }) => {
        state.attempt = { ...data, id: "attempt-1", skor: null, selesaiPada: null, answers: [] };
        return state.attempt;
      }),
      findUniqueOrThrow: vi.fn(async () => {
        if (!state.attempt) throw new Error("attempt missing");
        return {
          ...state.attempt,
          answers: state.attempt.answers.map((answer) => ({
            ...answer,
            question: {
              kunciJawaban: state.test.questions.find((question) => question.id === answer.questionId)?.kunciJawaban,
            },
          })),
        };
      }),
      update: vi.fn(async ({ data }: { data: { status: string; skor: number; selesaiPada: Date } }) => {
        if (!state.attempt) throw new Error("attempt missing");
        state.attempt = { ...state.attempt, ...data };
        return state.attempt;
      }),
    },
    question: {
      findFirst: vi.fn(async ({ where }: { where: { id: string } }) => {
        const question = state.test.questions.find((candidate) => candidate.id === where.id);
        return question ? { id: question.id, pilihan: question.pilihan } : null;
      }),
    },
    attemptAnswer: {
      upsert: vi.fn(async ({ create, update }: { create: { questionId: string; pilihan: number }; update: { pilihan: number } }) => {
        if (!state.attempt) throw new Error("attempt missing");
        const existing = state.attempt.answers.find((answer) => answer.questionId === create.questionId);
        if (existing) existing.pilihan = update.pilihan;
        else state.attempt.answers.push({ questionId: create.questionId, pilihan: create.pilihan });
        return { ...create };
      }),
    },
  };

  const dbMock = {
    test: {
      findFirst: vi.fn(async () => state.test),
    },
    attempt: {
      count: vi.fn(async () => 0),
      findFirst: vi.fn(async ({ where }: { where: { id: string; userId: string } }) => {
        if (!state.attempt || state.attempt.id !== where.id || state.attempt.userId !== where.userId) return null;
        return attemptWithTest();
      }),
    },
    question: {
      findMany: vi.fn(async () => state.test.questions),
    },
    $transaction: vi.fn(async (callback: (transaction: typeof tx) => Promise<unknown>, options?: { isolationLevel: string }) => {
      void options;
      return callback(tx);
    }),
  };

  return { dbMock, txMock: tx, accessMock: { assertQuizAccess: vi.fn(async () => undefined) }, state, testQuestions };
});

vi.mock("@/lib/db", () => ({ db: dbMock }));
vi.mock("./access", () => accessMock);

import { getAttempt, getTest, saveAnswer, startAttempt, submitAttempt } from "./service";
import { toPublicQuestion } from "./question-mapper";
import { calculateScore } from "./scoring";

const userId = "user-1";
const otherUserId = "user-2";
const startedAt = new Date("2026-11-04T09:00:00.000Z");

function configureTest(tipe: "TEST_1" | "TEST_2" | "PRACTICE", timerDetik: number | null) {
  state.test.tipe = tipe;
  state.test.timerDetik = timerDetik;
}

describe("quiz service", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(startedAt);
    configureTest("TEST_1", null);
    state.attempt = null;
    state.test.questions = testQuestions.map((question) => ({ ...question }));
    vi.clearAllMocks();
  });

  it("creates a Test 1 attempt without a deadline", async () => {
    const result = await startAttempt(userId, state.test.slug);

    expect(result.attempt.deadlineAt).toBeNull();
    expect(state.attempt?.deadlineAt).toBeNull();
    expect(result.attempt.mulaiPada).toEqual(startedAt);
  });

  it("creates a Test 2 attempt with a server-calculated deadline", async () => {
    configureTest("TEST_2", 60);

    const result = await startAttempt(userId, state.test.slug);

    expect(result.attempt.deadlineAt).toEqual(new Date("2026-11-04T09:01:00.000Z"));
    expect(state.attempt?.deadlineAt).toEqual(result.attempt.deadlineAt);
  });

  it.each(["TEST_1", "TEST_2", "PRACTICE"] as const)("resumes %s with stored answers and unchanged attempt fields", async (tipe) => {
    configureTest(tipe, tipe === "TEST_2" ? 60 : null);
    const started = await startAttempt(userId, state.test.slug);
    await saveAnswer(userId, started.attempt.id, "question-2", 0);
    vi.setSystemTime(new Date(startedAt.getTime() + 30_000));
    // totalSoal is a snapshot, not the current bank size.
    state.test.questions = [testQuestions[1]];

    const resumed = await startAttempt(userId, state.test.slug);

    expect(resumed.attempt).toEqual(started.attempt);
    expect(resumed.answers).toEqual([{ questionId: "question-2", pilihan: 0 }]);
    expect(txMock.attempt.create).toHaveBeenCalledTimes(1);
    expect(accessMock.assertQuizAccess).toHaveBeenCalledTimes(2);
    expect(resumed.questions[0]).not.toHaveProperty("kunciJawaban");
    expect(resumed.answers[0]).not.toHaveProperty("question");
  });

  it("never recovers another user's answers", async () => {
    await startAttempt(userId, state.test.slug);
    await saveAnswer(userId, "attempt-1", "question-1", 1);
    const other = await startAttempt(otherUserId, state.test.slug);
    expect(other.answers).toEqual([]);
    expect(state.attempt?.userId).toBe(otherUserId);
    expect(txMock.attempt.create).toHaveBeenCalledTimes(2);
    expect(txMock.attempt.findMany).toHaveBeenLastCalledWith({
      where: { userId: otherUserId, testId: state.test.id, status: "BERLANGSUNG" },
      select: { id: true }, take: 2,
    });
  });

  it("does not resume an attempt for a different test", async () => {
    await startAttempt(userId, state.test.slug);
    state.attempt!.testId = "different-test";
    await startAttempt(userId, state.test.slug);
    expect(txMock.attempt.create).toHaveBeenCalledTimes(2);
    expect(state.attempt?.testId).toBe(state.test.id);
  });

  it("keeps access checks before recovery and creation", async () => {
    await startAttempt(userId, state.test.slug);
    accessMock.assertQuizAccess.mockRejectedValueOnce(new Error("access denied"));
    await expect(startAttempt(userId, state.test.slug)).rejects.toThrow("access denied");
    expect(dbMock.$transaction).toHaveBeenCalledTimes(1);
    expect(txMock.attempt.create).toHaveBeenCalledTimes(1);
  });

  it("finalizes an expired recovery without creating a replacement", async () => {
    configureTest("TEST_2", 60);
    const started = await startAttempt(userId, state.test.slug);
    await saveAnswer(userId, "attempt-1", "question-2", 0);
    vi.setSystemTime(new Date(startedAt.getTime() + 60_000));

    const resumed = await startAttempt(userId, state.test.slug);

    expect(resumed.attempt).toEqual({ ...started.attempt, status: "KEDALUWARSA" });
    expect(resumed.answers).toEqual([{ questionId: "question-2", pilihan: 0 }]);
    expect(state.attempt?.skor).toBe(1);
    expect(txMock.attempt.create).toHaveBeenCalledTimes(1);
    expect(txMock.attempt.update).toHaveBeenCalledTimes(1);
  });

  it("returns an attempt finalized while waiting for its lock", async () => {
    const started = await startAttempt(userId, state.test.slug);
    txMock.$queryRaw.mockResolvedValueOnce([{ id: userId }]);
    txMock.$queryRaw.mockImplementationOnce(async () => {
      state.attempt!.status = "SELESAI";
      return [{ id: started.attempt.id }];
    });
    const resumed = await startAttempt(userId, state.test.slug);
    expect(resumed.attempt.status).toBe("SELESAI");
    expect(resumed.attempt.id).toBe(started.attempt.id);
    expect(txMock.attempt.create).toHaveBeenCalledTimes(1);
    expect(txMock.attempt.update).not.toHaveBeenCalled();
  });

  it("rejects ambiguous recovery without selecting or modifying old duplicates", async () => {
    txMock.attempt.findMany.mockResolvedValueOnce([{ id: "old-1" }, { id: "old-2" }]);
    await expect(startAttempt(userId, state.test.slug)).rejects.toMatchObject({
      code: "ATTEMPT_RECOVERY_CONFLICT", status: 409,
    });
    expect(txMock.attempt.create).not.toHaveBeenCalled();
    expect(txMock.attempt.update).not.toHaveBeenCalled();
    expect(txMock.attempt.findUniqueOrThrow).not.toHaveBeenCalled();
  });

  it("allows a new Practice attempt after completion", async () => {
    configureTest("PRACTICE", null);
    await startAttempt(userId, state.test.slug);
    await submitAttempt(userId, "attempt-1");
    const next = await startAttempt(userId, state.test.slug);
    expect(next.attempt.status).toBe("BERLANGSUNG");
    expect(next.answers).toEqual([]);
    expect(txMock.attempt.create).toHaveBeenCalledTimes(2);
  });

  it("creates once for concurrent starts under a simulated transaction mutex (not PostgreSQL verification)", async () => {
    let queue = Promise.resolve();
    const serialized: typeof dbMock.$transaction = vi.fn(async (callback) => {
      const previous = queue;
      let release!: () => void;
      queue = new Promise<void>((resolve) => { release = resolve; });
      await previous;
      try { return await callback(txMock); }
      finally { release(); }
    });
    dbMock.$transaction.mockImplementationOnce(serialized).mockImplementationOnce(serialized);

    const [first, second] = await Promise.all([
      startAttempt(userId, state.test.slug), startAttempt(userId, state.test.slug),
    ]);

    expect(first.attempt.id).toBe(second.attempt.id);
    expect(txMock.attempt.create).toHaveBeenCalledTimes(1);
    expect(dbMock.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "ReadCommitted" });
    const [sql, lockUserId] = txMock.$queryRaw.mock.calls[0];
    expect(sql.join("")).toContain('FROM "User" WHERE "id" = ');
    expect(sql.join("")).toContain("FOR UPDATE");
    expect(lockUserId).toBe(userId);
    expect(txMock.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(txMock.attempt.findMany.mock.invocationCallOrder[0]);
    expect(txMock.attempt.findMany.mock.invocationCallOrder[0]).toBeLessThan(txMock.attempt.create.mock.invocationCallOrder[0]);
    expect(txMock.$queryRaw.mock.invocationCallOrder[1]).toBeLessThan(txMock.attempt.findMany.mock.invocationCallOrder[1]);
  });

  it("saves an answer before the Test 2 deadline", async () => {
    configureTest("TEST_2", 60);
    await startAttempt(userId, state.test.slug);

    await expect(saveAnswer(userId, "attempt-1", "question-1", 1)).resolves.toEqual({
      saved: true,
      questionId: "question-1",
      pilihan: 1,
    });
    expect(state.attempt?.answers).toEqual([{ questionId: "question-1", pilihan: 1 }]);
  });

  it.each([
    ["at", new Date("2026-11-04T09:01:00.000Z")],
    ["after", new Date("2026-11-04T09:01:00.001Z")],
  ])("rejects an answer %s the Test 2 deadline", async (_label, now) => {
    configureTest("TEST_2", 60);
    await startAttempt(userId, state.test.slug);
    vi.setSystemTime(now);

    await expect(saveAnswer(userId, "attempt-1", "question-1", 1)).rejects.toMatchObject({
      code: "ATTEMPT_EXPIRED",
    });
    expect(state.attempt?.status).toBe(AttemptStatus.KEDALUWARSA);
    expect(state.attempt?.answers).toEqual([]);
  });

  it("retrieves a Test 2 attempt without changing its stored deadline", async () => {
    configureTest("TEST_2", 60);
    const started = await startAttempt(userId, state.test.slug);
    vi.setSystemTime(new Date("2026-11-04T09:00:30.000Z"));

    const resumed = await getAttempt(userId, "attempt-1");

    expect(resumed.attempt.deadlineAt).toEqual(started.attempt.deadlineAt);
    expect(state.attempt?.deadlineAt).toEqual(started.attempt.deadlineAt);
  });

  it("submits before the deadline and scores only stored answers", async () => {
    configureTest("TEST_2", 60);
    await startAttempt(userId, state.test.slug);
    await saveAnswer(userId, "attempt-1", "question-1", 1);
    await saveAnswer(userId, "attempt-1", "question-2", 1);

    const result = await submitAttempt(userId, "attempt-1");

    expect(result.status).toBe(AttemptStatus.SELESAI);
    expect(result.skor).toBe(1);
    expect(result.totalSoal).toBe(2);
    expect(result).not.toHaveProperty("score");
  });

  it.each([
    new Date("2026-11-04T09:01:00.000Z"),
    new Date("2026-11-04T09:01:00.001Z"),
  ])("submits as expired at or after the deadline", async (now) => {
    configureTest("TEST_2", 60);
    await startAttempt(userId, state.test.slug);
    await saveAnswer(userId, "attempt-1", "question-1", 1);
    vi.setSystemTime(now);

    const result = await submitAttempt(userId, "attempt-1");

    expect(result.status).toBe(AttemptStatus.KEDALUWARSA);
    expect(result.skor).toBe(1);
  });

  it("keeps repeated submit results idempotent", async () => {
    await startAttempt(userId, state.test.slug);
    await saveAnswer(userId, "attempt-1", "question-1", 1);

    const first = await submitAttempt(userId, "attempt-1");
    const second = await submitAttempt(userId, "attempt-1");

    expect(second).toEqual(first);
  });

  it("rejects answer changes after finalization", async () => {
    await startAttempt(userId, state.test.slug);
    await saveAnswer(userId, "attempt-1", "question-1", 1);
    await submitAttempt(userId, "attempt-1");

    await expect(saveAnswer(userId, "attempt-1", "question-1", 0)).rejects.toMatchObject({
      code: "ATTEMPT_FINISHED",
    });
    expect(state.attempt?.answers).toEqual([{ questionId: "question-1", pilihan: 1 }]);
  });

  it("rejects access to an attempt owned by another user", async () => {
    await startAttempt(userId, state.test.slug);

    await expect(getAttempt(otherUserId, "attempt-1")).rejects.toMatchObject({ code: "ATTEMPT_NOT_FOUND" });
    await expect(saveAnswer(otherUserId, "attempt-1", "question-1", 1)).rejects.toMatchObject({
      code: "ATTEMPT_NOT_FOUND",
    });
    await expect(submitAttempt(otherUserId, "attempt-1")).rejects.toMatchObject({
      code: "ATTEMPT_NOT_FOUND",
    });
  });

  it("calculates scores from database answers and never exposes answer keys", () => {
    expect(
      calculateScore([
        { pilihan: 1, question: { kunciJawaban: 1 } },
        { pilihan: 0, question: { kunciJawaban: 2 } },
      ]),
    ).toBe(1);

    const publicQuestion = toPublicQuestion({
      id: "question-1",
      urutan: 1,
      teks: "Pilih jawaban.",
      pilihan: ["A", "B"],
      kunciJawaban: 1,
      status: "AKTIF",
    });
    expect(publicQuestion).not.toHaveProperty("kunciJawaban");
    expect(publicQuestion).not.toHaveProperty("penjelasan");
  });

  it("keeps NO_ACTIVE_QUESTIONS validation when a test has no active questions", async () => {
    state.test.questions = [];

    await expect(getTest(state.test.slug)).rejects.toMatchObject({
      code: "NO_ACTIVE_QUESTIONS",
      status: 409,
    });
  });
});
