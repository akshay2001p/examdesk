import { NextResponse } from "next/server";
import { errorResponse } from "@/lib/api";
import { getDb } from "@/lib/db";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const id = Number((await context.params).id);
    if (!Number.isInteger(id) || id <= 0) throw new Error("Invalid result.");
    const database = getDb();
    const result = database
      .prepare("SELECT attempt_id FROM results WHERE id = ?")
      .get(id) as { attempt_id: string } | undefined;
    if (!result) return errorResponse(new Error("Result was not found."), 404);

    const removeResult = database.transaction(() => {
      database.prepare("DELETE FROM results WHERE id = ?").run(id);
      database.prepare("DELETE FROM exam_attempts WHERE id = ?").run(result.attempt_id);
    });
    removeResult();
    return NextResponse.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
