import { NextResponse } from "next/server";
import { getDb, questionTable } from "@/lib/db";

export const runtime = "nodejs";

export async function GET() {
  const database = getDb();
  const categories = database
    .prepare("SELECT * FROM categories WHERE is_active = 1 ORDER BY name")
    .all() as Array<{ id: number; name: string; slug: string }>;
  const categoryCounts = categories.map((category) => ({
    ...category,
    question_count: (
      database.prepare(`SELECT COUNT(*) AS count FROM ${questionTable(category.slug)}`).get() as {
        count: number;
      }
    ).count,
  }));
  const exams = database
    .prepare(
      `SELECT e.*, COUNT(DISTINCT s.id) AS section_count,
              COALESCE(SUM(s.question_count), 0) AS question_count
       FROM exams e LEFT JOIN exam_sections s ON s.exam_id = e.id
       GROUP BY e.id ORDER BY e.created_at DESC`,
    )
    .all();
  const attemptCount = (
    database
      .prepare("SELECT COUNT(*) AS count FROM exam_attempts WHERE status = 'in_progress'")
      .get() as { count: number }
  ).count;
  return NextResponse.json({
    categories: categoryCounts,
    exams,
    activeAttempts: attemptCount,
  });
}
