import { NextResponse } from "next/server";
import { errorResponse } from "@/lib/api";
import { compactDatabase } from "@/lib/database-admin";

export const runtime = "nodejs";

export async function POST() {
  try {
    return NextResponse.json(compactDatabase());
  } catch (error) {
    return errorResponse(error, 503);
  }
}
