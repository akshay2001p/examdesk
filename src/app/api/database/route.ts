import { NextResponse } from "next/server";
import { errorResponse } from "@/lib/api";
import { getDatabaseOverview } from "@/lib/database-admin";

export const runtime = "nodejs";

export async function GET() {
  try {
    return NextResponse.json(getDatabaseOverview());
  } catch (error) {
    return errorResponse(error);
  }
}
