import { NextResponse } from "next/server";
import { errorResponse } from "@/lib/api";
import { getDb } from "@/lib/db";

export const runtime = "nodejs";

export async function DELETE() {
  try {
    const deleted = getDb().prepare("DELETE FROM user_question_history").run();
    return NextResponse.json({ deleted: deleted.changes });
  } catch (error) {
    return errorResponse(error);
  }
}
