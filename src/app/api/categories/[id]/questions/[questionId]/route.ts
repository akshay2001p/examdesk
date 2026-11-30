import { NextResponse } from "next/server";
import { errorResponse, readJson } from "@/lib/api";
import { getDb, questionTable, validateQuestion, type CategoryRow } from "@/lib/db";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string; questionId: string }> };

export async function PUT(request: Request, context: RouteContext) {
  try {
    const params = await context.params;
    const category = getDb()
      .prepare("SELECT * FROM categories WHERE id = ?")
      .get(Number(params.id)) as CategoryRow | undefined;
    const questionId = Number(params.questionId);
    if (!category || !Number.isInteger(questionId)) {
      return errorResponse(new Error("Question or category was not found."), 404);
    }
    const question = validateQuestion(await readJson(request));
    const changed = getDb()
      .prepare(
        `UPDATE ${questionTable(category.slug)}
         SET question = @question, option_a = @option_a, option_b = @option_b,
             option_c = @option_c, option_d = @option_d,
             correct_option = @correct_option, explanation = @explanation
         WHERE id = @id`,
      )
      .run({ ...question, id: questionId });
    if (!changed.changes) return errorResponse(new Error("Question was not found."), 404);
    return NextResponse.json(
      getDb()
        .prepare(`SELECT * FROM ${questionTable(category.slug)} WHERE id = ?`)
        .get(questionId),
    );
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const params = await context.params;
    const category = getDb()
      .prepare("SELECT * FROM categories WHERE id = ?")
      .get(Number(params.id)) as CategoryRow | undefined;
    const questionId = Number(params.questionId);
    if (!category || !Number.isInteger(questionId)) {
      return errorResponse(new Error("Question or category was not found."), 404);
    }
    const deleted = getDb()
      .prepare(`DELETE FROM ${questionTable(category.slug)} WHERE id = ?`)
      .run(questionId);
    if (!deleted.changes) return errorResponse(new Error("Question was not found."), 404);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
