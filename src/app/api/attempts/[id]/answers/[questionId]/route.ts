import { NextResponse } from "next/server";
import { errorResponse, readJson } from "@/lib/api";
import { getDb } from "@/lib/db";
import { synchronizeAttempt } from "@/lib/exam";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string; questionId: string }> };
type AnswerBody = { selected_option?: string | null; mark_for_review?: boolean };

export async function PUT(request: Request, context: RouteContext) {
  try {
    const params = await context.params;
    const questionId = Number(params.questionId);
    if (!Number.isInteger(questionId) || questionId <= 0) throw new Error("Invalid question.");
    const body = await readJson<AnswerBody>(request);
    const hasSelection = Object.prototype.hasOwnProperty.call(body, "selected_option");
    const selected = hasSelection && body.selected_option
      ? String(body.selected_option).trim().toUpperCase()
      : null;
    if (hasSelection && selected !== null && !["A", "B", "C", "D"].includes(selected)) {
      throw new Error("Select a valid answer option.");
    }

    const { attempt } = synchronizeAttempt(params.id);
    if (attempt.status !== "in_progress") {
      return errorResponse(new Error("This exam has already been submitted."), 409);
    }
    const database = getDb();
    const question = database
      .prepare(
        `SELECT q.id, q.section_position, a.id AS attempt_section_id
         FROM exam_questions q
         JOIN attempt_sections a ON a.id = q.attempt_section_id
         WHERE q.id = ? AND q.attempt_id = ?`,
      )
      .get(questionId, params.id) as
      | { id: number; section_position: number; attempt_section_id: number }
      | undefined;
    if (!question) return errorResponse(new Error("Question is not part of this attempt."), 404);

    const mode = (
      database.prepare("SELECT timing_mode FROM exams WHERE id = ?").get(attempt.exam_id) as {
        timing_mode: "total" | "section";
      }
    ).timing_mode;
    if (mode === "section" && question.section_position !== attempt.active_section_position) {
      return errorResponse(new Error("This section is not currently active."), 409);
    }

    database
      .prepare(
        `UPDATE user_answers
         SET selected_option = CASE WHEN ? THEN ? ELSE selected_option END,
             mark_for_review = CASE WHEN ? THEN ? ELSE mark_for_review END,
             visited = 1, updated_at = ?
         WHERE exam_question_id = ?`,
      )
      .run(
        hasSelection ? 1 : 0,
        selected,
        Object.prototype.hasOwnProperty.call(body, "mark_for_review") ? 1 : 0,
        body.mark_for_review ? 1 : 0,
        Date.now(),
        questionId,
      );
    return NextResponse.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
