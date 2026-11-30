import { NextResponse } from "next/server";
import { errorResponse, readJson } from "@/lib/api";
import { getDb, questionTable } from "@/lib/db";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const id = Number((await context.params).id);
    if (!Number.isInteger(id) || id <= 0) throw new Error("Invalid category.");
    const body = await readJson<{ name?: string }>(request);
    const name = String(body.name ?? "").trim();
    if (name.length < 2 || name.length > 50) {
      throw new Error("Category name must be between 2 and 50 characters.");
    }
    const database = getDb();
    const changed = database.prepare("UPDATE categories SET name = ? WHERE id = ?").run(name, id);
    if (!changed.changes) return errorResponse(new Error("Category was not found."), 404);
    return NextResponse.json(database.prepare("SELECT * FROM categories WHERE id = ?").get(id));
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    return errorResponse(
      new Error(message.includes("UNIQUE") ? "That category name already exists." : message),
    );
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const id = Number((await context.params).id);
    if (!Number.isInteger(id) || id <= 0) throw new Error("Invalid category.");
    const database = getDb();
    const category = database
      .prepare("SELECT * FROM categories WHERE id = ?")
      .get(id) as { id: number; slug: string } | undefined;
    if (!category) return errorResponse(new Error("Category was not found."), 404);
    const references = (
      database
        .prepare("SELECT COUNT(*) AS count FROM exam_sections WHERE category_id = ?")
        .get(id) as { count: number }
    ).count;
    if (references > 0) {
      return errorResponse(
        new Error("This category is used by an exam. Delete or update that exam first."),
        409,
      );
    }
    const remove = database.transaction(() => {
      database.prepare("DELETE FROM question_imports WHERE category_id = ?").run(id);
      database.prepare("DELETE FROM user_question_history WHERE category_id = ?").run(id);
      database.exec(`DROP TABLE ${questionTable(category.slug)}`);
      database.prepare("DELETE FROM categories WHERE id = ?").run(id);
    });
    remove();
    return NextResponse.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
