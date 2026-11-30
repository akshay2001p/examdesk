import { NextResponse } from "next/server";
import { errorResponse } from "@/lib/api";
import { getAttemptPayload, submitAttempt } from "@/lib/exam";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(_request: Request, context: RouteContext) {
  try {
    const id = (await context.params).id;
    submitAttempt(id);
    return NextResponse.json(getAttemptPayload(id));
  } catch (error) {
    return errorResponse(error);
  }
}
