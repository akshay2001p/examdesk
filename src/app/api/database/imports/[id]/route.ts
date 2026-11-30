import { NextResponse } from "next/server";
import { errorResponse } from "@/lib/api";
import { getDb } from "@/lib/db";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const id = Number((await context.params).id);
    if (!Number.isInteger(id) || id <= 0) throw new Error("Invalid import record.");
    const deleted = getDb().prepare("DELETE FROM question_imports WHERE id = ?").run(id);
    if (!deleted.changes) return errorResponse(new Error("Import record was not found."), 404);
    return NextResponse.json({ deleted: deleted.changes });
  } catch (error) {
    return errorResponse(error);
  }
}
