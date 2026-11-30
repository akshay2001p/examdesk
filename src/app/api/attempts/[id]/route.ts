import { NextResponse } from "next/server";
import { errorResponse } from "@/lib/api";
import { getDb } from "@/lib/db";
import { getAttemptPayload } from "@/lib/exam";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: RouteContext) {
  try {
    const id = (await context.params).id;
    return NextResponse.json(getAttemptPayload(id));
  } catch (error) {
    return errorResponse(error, 404);
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const id = (await context.params).id.trim();
    if (!id) throw new Error("Invalid attempt.");
    const database = getDb();
    const attempt = database.prepare("SELECT id FROM exam_attempts WHERE id = ?").get(id);
    if (!attempt) return errorResponse(new Error("Attempt was not found."), 404);

    const removeAttempt = database.transaction(() => {
      const result = database
        .prepare("DELETE FROM results WHERE attempt_id = ?")
        .run(id);
      const deleted = database.prepare("DELETE FROM exam_attempts WHERE id = ?").run(id);
      return { resultCount: result.changes, attemptCount: deleted.changes };
    });
    const deleted = removeAttempt();
    return NextResponse.json({
      ok: true,
      attemptsDeleted: deleted.attemptCount,
      resultsDeleted: deleted.resultCount,
    });
  } catch (error) {
    return errorResponse(error);
  }
}
