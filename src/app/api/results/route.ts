import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";

export const runtime = "nodejs";

export async function GET() {
  const results = getDb()
    .prepare(
      `SELECT r.*, e.name AS exam_name, a.started_at, a.submitted_at
       FROM results r
       JOIN exam_attempts a ON a.id = r.attempt_id
       JOIN exams e ON e.id = a.exam_id
       ORDER BY r.completed_at DESC`,
    )
    .all();
  return NextResponse.json(results);
}
