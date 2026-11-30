import { NextResponse } from "next/server";
import { errorResponse, readJson } from "@/lib/api";
import { getDb } from "@/lib/db";
import { saveExamConfiguration, type ExamInput } from "@/lib/exam-config";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const all = new URL(request.url).searchParams.get("all") === "1";
  const database = getDb();
  const exams = database
    .prepare(
      `SELECT e.*, COUNT(DISTINCT s.id) AS section_count,
              COALESCE(SUM(s.question_count), 0) AS question_count
       FROM exams e LEFT JOIN exam_sections s ON s.exam_id = e.id
       ${all ? "" : "WHERE e.status = 'published'"}
       GROUP BY e.id ORDER BY e.created_at DESC`,
    )
    .all();
  return NextResponse.json(exams);
}

export async function POST(request: Request) {
  try {
    const body = await readJson<ExamInput>(request);
    return NextResponse.json(saveExamConfiguration(body), { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
