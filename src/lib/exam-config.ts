import { asPositiveInteger } from "./api";
import { getDb, questionTable } from "./db";

type SectionInput = {
  name?: string;
  category_id?: number;
  question_count?: number;
  positive_marks?: number;
  negative_marks?: number;
  duration_minutes?: number;
  allow_navigation?: boolean;
};

export type ExamInput = {
  name?: string;
  instructions?: string;
  timing_mode?: "total" | "section";
  duration_minutes?: number;
  sections?: SectionInput[];
};

export function saveExamConfiguration(body: ExamInput, examId?: number) {
  const name = String(body.name ?? "").trim();
  const timingMode = body.timing_mode;
  const sections = body.sections ?? [];
  if (name.length < 3 || name.length > 100) {
    throw new Error("Exam name must be between 3 and 100 characters.");
  }
  if (timingMode !== "total" && timingMode !== "section") {
    throw new Error("Choose a valid exam timing mode.");
  }
  if (!sections.length || sections.length > 10) {
    throw new Error("An exam must have between 1 and 10 sections.");
  }
  const duration =
    timingMode === "total"
      ? asPositiveInteger(body.duration_minutes, "Exam duration")
      : null;
  const database = getDb();
  const preparedSections = sections.map((section, index) => {
    const sectionName = String(section.name ?? "").trim();
    const categoryId = asPositiveInteger(section.category_id, "Question category");
    const questionCount = asPositiveInteger(section.question_count, "Question count");
    const positiveMarks = Number(section.positive_marks ?? 1);
    const negativeMarks = Number(section.negative_marks ?? 0);
    if (!sectionName) throw new Error(`Section ${index + 1} needs a name.`);
    if (!Number.isFinite(positiveMarks) || positiveMarks < 0) {
      throw new Error(`Section ${index + 1} has invalid positive marks.`);
    }
    if (!Number.isFinite(negativeMarks) || negativeMarks < 0) {
      throw new Error(`Section ${index + 1} has invalid negative marks.`);
    }
    const category = database
      .prepare("SELECT * FROM categories WHERE id = ? AND is_active = 1")
      .get(categoryId) as { id: number; slug: string } | undefined;
    if (!category) throw new Error(`Section ${index + 1} has an invalid category.`);
    const available = (
      database.prepare(`SELECT COUNT(*) AS count FROM ${questionTable(category.slug)}`).get() as {
        count: number;
      }
    ).count;
    if (available < questionCount) {
      throw new Error(
        `${sectionName} needs ${questionCount} questions, but ${category.slug} has only ${available}.`,
      );
    }
    const sectionDuration =
      timingMode === "section"
        ? asPositiveInteger(section.duration_minutes, `${sectionName} duration`)
        : null;
    return {
      name: sectionName,
      categoryId,
      questionCount,
      positiveMarks,
      negativeMarks,
      sectionDuration,
      allowNavigation: section.allow_navigation === false ? 0 : 1,
    };
  });

  const save = database.transaction(() => {
    let id = examId;
    if (id) {
      const attempts = (
        database
          .prepare("SELECT COUNT(*) AS count FROM exam_attempts WHERE exam_id = ?")
          .get(id) as { count: number }
      ).count;
      if (attempts) {
        throw new Error("This exam already has attempts; its configuration is kept for result history.");
      }
      const changed = database
        .prepare(
          `UPDATE exams SET name = ?, instructions = ?, status = 'published',
             timing_mode = ?, duration_minutes = ?, updated_at = CURRENT_TIMESTAMP
           WHERE id = ?`,
        )
        .run(name, String(body.instructions ?? "").trim(), timingMode, duration, id);
      if (!changed.changes) throw new Error("Exam was not found.");
      database.prepare("DELETE FROM exam_sections WHERE exam_id = ?").run(id);
    } else {
      id = Number(
        database
          .prepare(
            `INSERT INTO exams (name, instructions, status, timing_mode, duration_minutes)
             VALUES (?, ?, 'published', ?, ?)`,
          )
          .run(name, String(body.instructions ?? "").trim(), timingMode, duration)
          .lastInsertRowid,
      );
    }

    const insert = database.prepare(
      `INSERT INTO exam_sections
       (exam_id, position, name, category_id, question_count, positive_marks, negative_marks, duration_minutes, allow_navigation)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    preparedSections.forEach((section, index) => {
      insert.run(
        id,
        index,
        section.name,
        section.categoryId,
        section.questionCount,
        section.positiveMarks,
        section.negativeMarks,
        section.sectionDuration,
        section.allowNavigation,
      );
    });
    return id;
  });
  const savedId = save();
  return database.prepare("SELECT * FROM exams WHERE id = ?").get(savedId);
}
