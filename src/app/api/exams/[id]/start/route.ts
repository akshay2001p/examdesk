import { NextResponse } from "next/server";
import { errorResponse } from "@/lib/api";
import { startAttempt } from "@/lib/exam";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(_request: Request, context: RouteContext) {
  try {
    const examId = Number((await context.params).id);
    if (!Number.isInteger(examId) || examId <= 0) throw new Error("Invalid exam.");
    const attemptId = startAttempt(examId);
    return NextResponse.json({ attemptId }, { status: 201 });
  } catch (error) {
    return errorResponse(error, 409);
  }
}
