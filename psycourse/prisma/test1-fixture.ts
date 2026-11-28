import { sampleQuestions } from "../lib/data";

const fixtureSource = "Placeholder FE (lib/data.ts)";

type Test1Question = (typeof sampleQuestions)[number];
type QuestionRecord = {
  id: string;
  urutan: number;
  teks: string;
  pilihan: unknown;
  kunciJawaban: number;
  penjelasan: string;
  dibuatDengan: string | null;
  status: string;
};
type FixtureQuestionData = {
  testId: string;
  urutan: number;
  teks: string;
  pilihan: string[];
  kunciJawaban: number;
  penjelasan: string;
  dibuatDengan: string;
  status: "AKTIF";
};
export type Test1FixtureQuestionClient = {
  question: {
    findUnique(args: {
      where: { testId_urutan: { testId: string; urutan: number } };
    }): Promise<QuestionRecord | null>;
    create(args: { data: FixtureQuestionData }): Promise<unknown>;
    updateMany(args: {
      where: {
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
      data: { status: "AKTIF" };
    }): Promise<{ count: number }>;
  };
};
export type Test1FixtureDatabase = Test1FixtureQuestionClient & {
  $transaction(callback: (transaction: Test1FixtureQuestionClient) => Promise<void>): Promise<void>;
};

function isTest1Fixture(question: QuestionRecord, expected: Test1Question): boolean {
  return question.dibuatDengan === fixtureSource
    && question.teks === expected.question
    && JSON.stringify(question.pilihan) === JSON.stringify(expected.choices)
    && question.kunciJawaban === expected.answer
    && question.penjelasan === expected.explanation;
}

export async function ensureTest1Fixture(db: Test1FixtureDatabase, testId: string): Promise<void> {
  await db.$transaction(async (transaction): Promise<void> => {
    const existingQuestions = await Promise.all(
      sampleQuestions.map((question, index) =>
        transaction.question.findUnique({
          where: { testId_urutan: { testId, urutan: index + 1 } },
        }),
      ),
    );

    for (const [index, existing] of existingQuestions.entries()) {
      if (existing && !isTest1Fixture(existing, sampleQuestions[index])) {
        throw new Error(
          `Tidak aman menyiapkan fixture Test 1: soal pada urutan ${index + 1} bukan fixture yang dikenali.`,
        );
      }
    }

    for (const [index, expected] of sampleQuestions.entries()) {
      const existing = existingQuestions[index];
      if (!existing) {
        await transaction.question.create({
          data: {
            testId,
            urutan: index + 1,
            teks: expected.question,
            pilihan: expected.choices,
            kunciJawaban: expected.answer,
            penjelasan: expected.explanation,
            dibuatDengan: fixtureSource,
            status: "AKTIF",
          },
        });
      } else if (existing.status === "DRAFT") {
        const result = await transaction.question.updateMany({
          where: {
            id: existing.id,
            testId,
            urutan: index + 1,
            status: "DRAFT",
            dibuatDengan: fixtureSource,
            teks: expected.question,
            pilihan: { equals: expected.choices },
            kunciJawaban: expected.answer,
            penjelasan: expected.explanation,
          },
          data: { status: "AKTIF" },
        });
        if (result.count !== 1) {
          throw new Error(
            `Tidak aman mengaktifkan fixture Test 1: soal pada urutan ${index + 1} berubah setelah preflight.`,
          );
        }
      }
    }
  });
}
