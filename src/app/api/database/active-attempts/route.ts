import { NextResponse } from "next/server";
import { errorResponse } from "@/lib/api";
import { getDb } from "@/lib/db";

export const runtime = "nodejs";

export async function DELETE() {
  try {
    const database = getDb();
    const removeAttempts = database.transaction(() => {
      const counts = database
        .prepare(
          `SELECT COUNT(DISTINCT a.id) AS attempts,
                  COUNT(DISTINCT r.id) AS results
           FROM exam_attempts a
           LEFT JOIN results r ON r.attempt_id = a.id
           WHERE a.status = 'in_progress'`,
        )
        .get() as { attempts: number; results: number };
      database
        .prepare(
          `DELETE FROM results
           WHERE attempt_id IN (
             SELECT id FROM exam_attempts WHERE status = 'in_progress'
           )`,
        )
        .run();
      database
        .prepare("DELETE FROM exam_attempts WHERE status = 'in_progress'")
        .run();
      return counts;
    });
    const deleted = removeAttempts();
    return NextResponse.json({
      attemptsDeleted: deleted.attempts,
      resultsDeleted: deleted.results,
    });
  } catch (error) {
    return errorResponse(error);
  }
}
