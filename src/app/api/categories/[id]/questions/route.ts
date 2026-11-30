import { NextResponse } from "next/server";
import { errorResponse, readJson } from "@/lib/api";
import { getDb, questionTable, validateQuestion, type CategoryRow } from "@/lib/db";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

function findCategory(id: number) {
  return getDb()
    .prepare("SELECT * FROM categories WHERE id = ? AND is_active = 1")
    .get(id) as CategoryRow | undefined;
}

export async function GET(_request: Request, context: RouteContext) {
  const id = Number((await context.params).id);
  const category = findCategory(id);
  if (!category) return errorResponse(new Error("Category was not found."), 404);
  const questions = getDb()
    .prepare(`SELECT * FROM ${questionTable(category.slug)} ORDER BY id DESC`)
    .all();
  return NextResponse.json(questions);
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const id = Number((await context.params).id);
    const category = findCategory(id);
    if (!category) return errorResponse(new Error("Category was not found."), 404);
    const question = validateQuestion(await readJson(request));
    const result = getDb()
      .prepare(
        `INSERT INTO ${questionTable(category.slug)}
         (question, option_a, option_b, option_c, option_d, correct_option, explanation)
         VALUES (@question, @option_a, @option_b, @option_c, @option_d, @correct_option, @explanation)`,
      )
      .run(question);
    return NextResponse.json(
      getDb()
        .prepare(`SELECT * FROM ${questionTable(category.slug)} WHERE id = ?`)
        .get(Number(result.lastInsertRowid)),
      { status: 201 },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
