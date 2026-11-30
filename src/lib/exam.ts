import { randomUUID } from "node:crypto";
import type Database from "better-sqlite3";
import { getDb, questionTable } from "./db";

type AttemptRow = {
  id: string;
  exam_id: number;
  status: "in_progress" | "submitted";
  started_at: number;
  active_section_position: number;
  deadline_at: number | null;
  section_deadline_at: number | null;
  submitted_at: number | null;
};

function getAttempt(database: Database.Database, id: string) {
  return database.prepare("SELECT * FROM exam_attempts WHERE id = ?").get(id) as
    | AttemptRow
    | undefined;
}

function createResult(database: Database.Database, attemptId: string, now: number) {
  const existing = database
    .prepare("SELECT * FROM results WHERE attempt_id = ?")
    .get(attemptId) as Record<string, number> | undefined;
  if (existing) return existing;

  const sections = database
    .prepare(
      `SELECT s.*, q.id AS exam_question_id, q.correct_option, a.selected_option
       FROM attempt_sections s
       LEFT JOIN exam_questions q ON q.attempt_section_id = s.id
       LEFT JOIN user_answers a ON a.exam_question_id = q.id
       WHERE s.attempt_id = ?
       ORDER BY s.section_position, q.position`,
    )
    .all(attemptId) as Array<{
    id: number;
    section_position: number;
    name: string;
    positive_marks: number;
    negative_marks: number;
    exam_question_id: number | null;
    correct_option: string | null;
    selected_option: string | null;
  }>;

  const bySection = new Map<number, typeof sections>();
  for (const section of sections) {
    const items = bySection.get(section.id) ?? [];
    items.push(section);
    bySection.set(section.id, items);
  }

  const sectionScores = [...bySection.values()].map((items) => {
    const section = items[0];
    const questions = items.filter((item) => item.exam_question_id !== null);
    const correct = questions.filter(
      (item) => item.selected_option && item.selected_option === item.correct_option,
    ).length;
    const wrong = questions.filter(
      (item) => item.selected_option && item.selected_option !== item.correct_option,
    ).length;
    const unanswered = questions.length - correct - wrong;
    const positiveTotal = correct * section.positive_marks;
    const negativeTotal = wrong * section.negative_marks;
    return {
      section_position: section.section_position,
      section_name: section.name,
      total_questions: questions.length,
      correct,
      wrong,
      unanswered,
      positive_total: positiveTotal,
      negative_total: negativeTotal,
      score: positiveTotal - negativeTotal,
    };
  });

  const total = sectionScores.reduce(
    (result, section) => ({
      total_questions: result.total_questions + section.total_questions,
      correct: result.correct + section.correct,
      wrong: result.wrong + section.wrong,
      unanswered: result.unanswered + section.unanswered,
      positive_total: result.positive_total + section.positive_total,
      negative_total: result.negative_total + section.negative_total,
      score: result.score + section.score,
    }),
    {
      total_questions: 0,
      correct: 0,
      wrong: 0,
      unanswered: 0,
      positive_total: 0,
      negative_total: 0,
      score: 0,
    },
  );

  const insertResult = database.prepare(
    `INSERT INTO results
     (attempt_id, total_questions, correct, wrong, unanswered, positive_total, negative_total, score, completed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const insertSection = database.prepare(
    `INSERT INTO section_results
     (result_id, section_position, section_name, total_questions, correct, wrong, unanswered, positive_total, negative_total, score)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );

  const resultId = Number(
    insertResult.run(
      attemptId,
      total.total_questions,
      total.correct,
      total.wrong,
      total.unanswered,
      total.positive_total,
      total.negative_total,
      total.score,
      now,
    ).lastInsertRowid,
  );
  for (const section of sectionScores) {
    insertSection.run(
      resultId,
      section.section_position,
      section.section_name,
      section.total_questions,
      section.correct,
      section.wrong,
      section.unanswered,
      section.positive_total,
      section.negative_total,
      section.score,
    );
  }
  database
    .prepare(
      "UPDATE exam_attempts SET status = 'submitted', submitted_at = ? WHERE id = ?",
    )
    .run(now, attemptId);

  return database.prepare("SELECT * FROM results WHERE id = ?").get(resultId) as Record<
    string,
    number
  >;
}

function advanceSection(database: Database.Database, attempt: AttemptRow, now: number) {
  const nextPosition = attempt.active_section_position + 1;
  const sectionStartedAt = attempt.section_deadline_at ?? now;
  const next = database
    .prepare(
      "SELECT * FROM attempt_sections WHERE attempt_id = ? AND section_position = ?",
    )
    .get(attempt.id, nextPosition) as
    | { id: number; duration_minutes: number | null }
    | undefined;

  database
    .prepare(
      `UPDATE attempt_sections SET finished_at = ?
       WHERE attempt_id = ? AND section_position = ?`,
    )
    .run(sectionStartedAt, attempt.id, attempt.active_section_position);

  if (!next) return createResult(database, attempt.id, now);

  const deadline =
    next.duration_minutes === null
      ? null
      : sectionStartedAt + next.duration_minutes * 60_000;
  database
    .prepare(
      `UPDATE attempt_sections SET started_at = ?, deadline_at = ?
       WHERE id = ?`,
    )
    .run(sectionStartedAt, deadline, next.id);
  database
    .prepare(
      `UPDATE exam_attempts SET active_section_position = ?, section_deadline_at = ?
       WHERE id = ?`,
    )
    .run(nextPosition, deadline, attempt.id);
  return null;
}

export function synchronizeAttempt(attemptId: string, now = Date.now()) {
  const database = getDb();
  const synchronize = database.transaction(() => {
    let attempt = getAttempt(database, attemptId);
    if (!attempt) throw new Error("Exam attempt was not found.");
    if (attempt.status === "submitted") {
      return {
        attempt,
        result: database
          .prepare("SELECT * FROM results WHERE attempt_id = ?")
          .get(attemptId),
      };
    }

    if (attempt.deadline_at !== null && now >= attempt.deadline_at) {
      createResult(database, attemptId, now);
      attempt = getAttempt(database, attemptId)!;
    } else {
      while (
        attempt.status === "in_progress" &&
        attempt.section_deadline_at !== null &&
        now >= attempt.section_deadline_at
      ) {
        advanceSection(database, attempt, now);
        attempt = getAttempt(database, attemptId)!;
      }
    }

    return {
      attempt,
      result: database
        .prepare("SELECT * FROM results WHERE attempt_id = ?")
        .get(attemptId),
    };
  });
  return synchronize();
}

export function startAttempt(examId: number) {
  const database = getDb();
  const start = database.transaction(() => {
    const exam = database
      .prepare("SELECT * FROM exams WHERE id = ? AND status = 'published'")
      .get(examId) as
      | {
          id: number;
          timing_mode: "total" | "section";
          duration_minutes: number | null;
        }
      | undefined;
    if (!exam) throw new Error("Published exam was not found.");

    const sections = database
      .prepare(
        `SELECT s.*, c.slug, c.name AS category_name
         FROM exam_sections s
         JOIN categories c ON c.id = s.category_id
         WHERE s.exam_id = ?
         ORDER BY s.position`,
      )
      .all(examId) as Array<{
      id: number;
      position: number;
      name: string;
      category_id: number;
      slug: string;
      category_name: string;
      question_count: number;
      positive_marks: number;
      negative_marks: number;
      duration_minutes: number | null;
      allow_navigation: number;
    }>;
    if (!sections.length) throw new Error("This exam has no sections.");

    const attemptId = randomUUID();
    const now = Date.now();
    const deadlineAt =
      exam.timing_mode === "total" && exam.duration_minutes
        ? now + exam.duration_minutes * 60_000
        : null;
    const firstSection = sections[0];
    const sectionDeadline =
      exam.timing_mode === "section" && firstSection.duration_minutes
        ? now + firstSection.duration_minutes * 60_000
        : null;

    database
      .prepare(
        `INSERT INTO exam_attempts (id, exam_id, started_at, deadline_at, section_deadline_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(attemptId, examId, now, deadlineAt, sectionDeadline);

    const insertAttemptSection = database.prepare(
      `INSERT INTO attempt_sections
       (attempt_id, section_position, name, positive_marks, negative_marks, duration_minutes, allow_navigation, started_at, deadline_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const insertQuestion = database.prepare(
      `INSERT INTO exam_questions
       (attempt_id, attempt_section_id, section_position, position, source_category_id, source_question_id, question, option_a, option_b, option_c, option_d, correct_option, explanation)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const insertAnswer = database.prepare(
      "INSERT INTO user_answers (exam_question_id, updated_at) VALUES (?, ?)",
    );
    const updateFetched = database.prepare(
      `UPDATE ${questionTable(firstSection.slug)}
       SET fetched_count = fetched_count + 1, last_fetched_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
    );
    const used = new Set<string>();

    for (const section of sections) {
      const startedAt = section.position === firstSection.position ? now : null;
      const sectionEnd =
        exam.timing_mode === "section" && section.position === firstSection.position
          ? sectionDeadline
          : null;
      const attemptSectionId = Number(
        insertAttemptSection.run(
          attemptId,
          section.position,
          section.name,
          section.positive_marks,
          section.negative_marks,
          exam.timing_mode === "section" ? section.duration_minutes : null,
          section.allow_navigation,
          startedAt,
          sectionEnd,
        ).lastInsertRowid,
      );
      const table = questionTable(section.slug);
      const candidates = database
        .prepare(
          `SELECT q.id, q.question, q.option_a, q.option_b, q.option_c, q.option_d,
                  q.correct_option, q.explanation, q.fetched_count,
                  COALESCE(h.times_seen, 0) AS times_seen,
                  COALESCE(h.last_seen_at, 0) AS last_seen_at
           FROM ${table} q
           LEFT JOIN user_question_history h
             ON h.category_id = ? AND h.source_question_id = q.id
           ORDER BY times_seen ASC, last_seen_at ASC, q.fetched_count ASC, RANDOM()`,
        )
        .all(section.category_id) as Array<{
        id: number;
        question: string;
        option_a: string;
        option_b: string;
        option_c: string;
        option_d: string;
        correct_option: string;
        explanation: string;
        fetched_count: number;
      }>;
      const selected = candidates.filter(
        (candidate) =>
          !used.has(`${section.category_id}:${candidate.id}`),
      ).slice(0, section.question_count);
      if (selected.length !== section.question_count) {
        throw new Error(
          `${section.name} needs ${section.question_count} questions, but only ${selected.length} are available.`,
        );
      }

      selected.forEach((question, index) => {
        const key = `${section.category_id}:${question.id}`;
        used.add(key);
        const assignmentId = Number(
          insertQuestion.run(
            attemptId,
            attemptSectionId,
            section.position,
            index + 1,
            section.category_id,
            question.id,
            question.question,
            question.option_a,
            question.option_b,
            question.option_c,
            question.option_d,
            question.correct_option,
            question.explanation,
          ).lastInsertRowid,
        );
        insertAnswer.run(assignmentId, now);
        database
          .prepare(
            `INSERT INTO user_question_history (category_id, source_question_id, times_seen, last_seen_at)
             VALUES (?, ?, 1, ?)
             ON CONFLICT(category_id, source_question_id)
             DO UPDATE SET times_seen = times_seen + 1, last_seen_at = excluded.last_seen_at`,
          )
          .run(section.category_id, question.id, now);
        if (section.slug === firstSection.slug) updateFetched.run(question.id);
        else {
          database
            .prepare(
              `UPDATE ${table}
               SET fetched_count = fetched_count + 1, last_fetched_at = CURRENT_TIMESTAMP
               WHERE id = ?`,
            )
            .run(question.id);
        }
      });
    }

    return attemptId;
  });
  return start();
}

export function getAttemptPayload(attemptId: string) {
  const database = getDb();
  const { attempt, result } = synchronizeAttempt(attemptId);
  const exam = database
    .prepare("SELECT name, timing_mode FROM exams WHERE id = ?")
    .get(attempt.exam_id) as { name: string; timing_mode: "total" | "section" };
  const sections = database
    .prepare(
      `SELECT s.* FROM attempt_sections s
       WHERE s.attempt_id = ? ORDER BY s.section_position`,
    )
    .all(attemptId) as Array<Record<string, number | string | null>>;
  const questions = database
    .prepare(
      `SELECT q.id, q.attempt_section_id, q.section_position, q.position, q.question,
              q.option_a, q.option_b, q.option_c, q.option_d,
              q.correct_option, q.explanation,
              a.selected_option, a.mark_for_review, a.visited
       FROM exam_questions q
       JOIN user_answers a ON a.exam_question_id = q.id
       WHERE q.attempt_id = ?
       ORDER BY q.section_position, q.position`,
    )
    .all(attemptId) as Array<Record<string, unknown>>;
  const publicQuestions = questions.map((question) => {
    if (attempt.status !== "submitted") {
      delete question.correct_option;
      delete question.explanation;
    }
    return question;
  });
  const sectionResults = result
    ? database
        .prepare(
          "SELECT * FROM section_results WHERE result_id = (SELECT id FROM results WHERE attempt_id = ?) ORDER BY section_position",
        )
        .all(attemptId)
    : [];
  return {
    attempt,
    exam,
    sections,
    questions: publicQuestions,
    result,
    sectionResults,
    serverTime: Date.now(),
  };
}

export function submitAttempt(attemptId: string) {
  const database = getDb();
  const submit = database.transaction(() => {
    const attempt = getAttempt(database, attemptId);
    if (!attempt) throw new Error("Exam attempt was not found.");
    if (attempt.status === "submitted") {
      return database
        .prepare("SELECT * FROM results WHERE attempt_id = ?")
        .get(attemptId);
    }
    return createResult(database, attemptId, Date.now());
  });
  return submit();
}
