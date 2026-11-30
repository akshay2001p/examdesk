import { NextResponse } from "next/server";
import { errorResponse, readJson } from "@/lib/api";
import { getDb } from "@/lib/db";
import { synchronizeAttempt } from "@/lib/exam";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

export async function PUT(request: Request, context: RouteContext) {
  try {
    const attemptId = (await context.params).id;
    const body = await readJson<{ sectionPosition?: number }>(request);
    const position = Number(body.sectionPosition);
    if (!Number.isInteger(position) || position < 0) throw new Error("Invalid section.");
    const { attempt } = synchronizeAttempt(attemptId);
    if (attempt.status !== "in_progress") {
      return errorResponse(new Error("This exam has already been submitted."), 409);
    }
    const database = getDb();
    const exam = database
      .prepare("SELECT timing_mode FROM exams WHERE id = ?")
      .get(attempt.exam_id) as { timing_mode: "total" | "section" };
    if (exam.timing_mode !== "total") {
      return errorResponse(new Error("Sections advance automatically in section-timed exams."), 409);
    }
    const section = database
      .prepare(
        "SELECT allow_navigation FROM attempt_sections WHERE attempt_id = ? AND section_position = ?",
      )
      .get(attemptId, position) as { allow_navigation: number } | undefined;
    if (!section) return errorResponse(new Error("Section was not found."), 404);
    if (!section.allow_navigation && position !== attempt.active_section_position) {
      return errorResponse(new Error("Navigation is disabled for this section."), 409);
    }
    database
      .prepare("UPDATE exam_attempts SET active_section_position = ? WHERE id = ?")
      .run(position, attemptId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
