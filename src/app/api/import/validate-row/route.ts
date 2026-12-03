import { NextResponse } from "next/server";
import { errorResponse, readJson } from "@/lib/api";
import { getDb, questionTable, validateQuestion, type CategoryRow, type QuestionInput } from "@/lib/db";
import { MAX_IMPORT_ROWS } from "@/lib/import-limits";

export const runtime = "nodejs";

type ValidateRowBody = {
  categoryId?: number;
  row?: Partial<QuestionInput>;
  otherQuestions?: string[];
};

function normalizeQuestion(value: string) {
  return value.trim().toLocaleLowerCase().replace(/\s+/g, " ");
}

export async function POST(request: Request) {
  try {
    const body = await readJson<ValidateRowBody>(request);
    const categoryId = Number(body.categoryId);
    if (!body.row || typeof body.row !== "object" || Array.isArray(body.row)) {
      throw new Error("Provide the edited question row.");
    }
    if (!Array.isArray(body.otherQuestions) || body.otherQuestions.length > MAX_IMPORT_ROWS) {
      throw new Error("The import preview is invalid. Preview the CSV again.");
    }

    const database = getDb();
    const category = database
      .prepare("SELECT * FROM categories WHERE id = ? AND is_active = 1")
      .get(categoryId) as CategoryRow | undefined;
    if (!category) throw new Error("Select a valid question category.");

    const row = validateQuestion(body.row);
    const normalized = normalizeQuestion(row.question);
    const table = questionTable(category.slug);
    const existing = database
      .prepare(`SELECT question FROM ${table}`)
      .all() as Array<{ question: string }>;
    if (existing.some((item) => normalizeQuestion(item.question) === normalized)) {
      throw new Error("This question already exists in the selected category.");
    }

    if (
      body.otherQuestions.some(
        (question) => typeof question === "string" && normalizeQuestion(question) === normalized,
      )
    ) {
      throw new Error("This question duplicates another row in the import preview.");
    }

    return NextResponse.json({ row });
  } catch (error) {
    return errorResponse(error);
  }
}
