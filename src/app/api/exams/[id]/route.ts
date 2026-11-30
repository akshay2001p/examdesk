import { NextResponse } from "next/server";
import { errorResponse, readJson } from "@/lib/api";
import { getDb } from "@/lib/db";
import { saveExamConfiguration, type ExamInput } from "@/lib/exam-config";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: RouteContext) {
  const id = Number((await context.params).id);
  if (!Number.isInteger(id) || id <= 0) return errorResponse(new Error("Invalid exam."), 400);
  const database = getDb();
  const exam = database.prepare("SELECT * FROM exams WHERE id = ?").get(id);
  if (!exam) return errorResponse(new Error("Exam was not found."), 404);
  const sections = database
    .prepare("SELECT * FROM exam_sections WHERE exam_id = ? ORDER BY position")
    .all(id);
  const counts = database
    .prepare(
      `SELECT COUNT(DISTINCT a.id) AS attempt_count,
              COUNT(DISTINCT r.id) AS result_count
       FROM exam_attempts a
       LEFT JOIN results r ON r.attempt_id = a.id
       WHERE a.exam_id = ?`,
    )
    .get(id) as { attempt_count: number; result_count: number };
  return NextResponse.json({ exam, sections, ...counts });
}

export async function PUT(request: Request, context: RouteContext) {
  try {
    const id = Number((await context.params).id);
    if (!Number.isInteger(id) || id <= 0) throw new Error("Invalid exam.");
    const body = await readJson<ExamInput>(request);
    return NextResponse.json(saveExamConfiguration(body, id));
  } catch (error) {
    return errorResponse(error, 409);
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const id = Number((await context.params).id);
    if (!Number.isInteger(id) || id <= 0) throw new Error("Invalid exam.");
    const database = getDb();
    const removeExam = database.transaction(() => {
      const exam = database.prepare("SELECT id FROM exams WHERE id = ?").get(id);
      if (!exam) return null;
      const counts = database
        .prepare(
          `SELECT COUNT(DISTINCT a.id) AS attempts,
                  COUNT(DISTINCT r.id) AS results
           FROM exam_attempts a
           LEFT JOIN results r ON r.attempt_id = a.id
           WHERE a.exam_id = ?`,
        )
        .get(id) as { attempts: number; results: number };
      database
        .prepare(
          "DELETE FROM results WHERE attempt_id IN (SELECT id FROM exam_attempts WHERE exam_id = ?)",
        )
        .run(id);
      database.prepare("DELETE FROM exam_attempts WHERE exam_id = ?").run(id);
      database.prepare("DELETE FROM exams WHERE id = ?").run(id);
      return counts;
    });
    const deleted = removeExam();
    if (!deleted) return errorResponse(new Error("Exam was not found."), 404);
    return NextResponse.json({
      ok: true,
      attemptsDeleted: deleted.attempts,
      resultsDeleted: deleted.results,
    });
  } catch (error) {
    return errorResponse(error);
  }
}
