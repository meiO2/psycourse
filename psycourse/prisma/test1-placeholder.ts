import { sampleQuestions } from "../lib/data";

const placeholderSource = "Placeholder FE (lib/data.ts)";

type Test1PlaceholderData = {
  testId: string;
  urutan: number;
  teks: string;
  pilihan: string[];
  kunciJawaban: number;
  penjelasan: string;
  dibuatDengan: string;
  status: "DRAFT";
};

type PlaceholderDatabase = {
  question: {
    createMany(args: {
      data: Test1PlaceholderData[];
      skipDuplicates: true;
    }): Promise<unknown>;
  };
};

export async function ensureTest1Placeholder(
  db: PlaceholderDatabase,
  testId: string,
): Promise<void> {
  await db.question.createMany({
    data: sampleQuestions.map((question, index) => ({
      testId,
      urutan: index + 1,
      teks: question.question,
      pilihan: question.choices,
      kunciJawaban: question.answer,
      penjelasan: question.explanation,
      dibuatDengan: placeholderSource,
      status: "DRAFT",
    })),
    skipDuplicates: true,
  });
}
