import { NextResponse } from "next/server";
import { errorResponse, readJson } from "@/lib/api";
import { getDb, questionTable, validateQuestion, type CategoryRow } from "@/lib/db";
import { MAX_IMPORT_ROWS } from "@/lib/import-limits";

export const runtime = "nodejs";

type CommitBody = {
  categoryId?: number;
  filename?: string;
  totalRows?: number;
  rejectedRows?: number;
  rows?: unknown[];
};

function normalizeQuestion(value: string) {
  return value.trim().toLocaleLowerCase().replace(/\s+/g, " ");
}

export async function POST(request: Request) {
  try {
    const body = await readJson<CommitBody>(request);
    const categoryId = Number(body.categoryId);
    const database = getDb();
    const category = database
      .prepare("SELECT * FROM categories WHERE id = ?")
      .get(categoryId) as CategoryRow | undefined;
    if (!category) throw new Error("Select a valid question category.");
    if (!Array.isArray(body.rows) || !body.rows.length) {
      throw new Error("There are no valid rows to import.");
    }
    if (body.rows.length > MAX_IMPORT_ROWS) {
      throw new Error(`Import no more than ${MAX_IMPORT_ROWS.toLocaleString()} valid rows at a time.`);
    }

    const normalizedRows = body.rows.map((row) => validateQuestion(row as Record<string, string>));
    const uniqueRows = new Set<string>();
    for (const row of normalizedRows) {
      const key = normalizeQuestion(row.question);
      if (uniqueRows.has(key)) throw new Error("The import preview is out of date. Preview the file again.");
      uniqueRows.add(key);
    }
    const table = questionTable(category.slug);
    const existingRows = database
      .prepare(`SELECT question FROM ${table}`)
      .all() as Array<{ question: string }>;
    const existing = new Set(existingRows.map((row) => normalizeQuestion(row.question)));
    if (normalizedRows.some((row) => existing.has(normalizeQuestion(row.question)))) {
      throw new Error("Questions changed after preview. Preview the CSV again before importing.");
    }

    const insert = database.prepare(
      `INSERT INTO ${table}
       (question, option_a, option_b, option_c, option_d, correct_option, explanation)
       VALUES (@question, @option_a, @option_b, @option_c, @option_d, @correct_option, @explanation)`,
    );
    const commit = database.transaction(() => {
      for (const row of normalizedRows) insert.run(row);
      database
        .prepare(
          `INSERT INTO question_imports
           (category_id, filename, total_rows, imported_rows, rejected_rows, status)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run(
          categoryId,
          String(body.filename ?? "questions.csv").slice(0, 255),
          Number(body.totalRows) || normalizedRows.length,
          normalizedRows.length,
          Math.max(0, Number(body.rejectedRows) || 0),
          "completed",
        );
    });
    commit();
    return NextResponse.json({
      importedRows: normalizedRows.length,
      rejectedRows: Math.max(0, Number(body.rejectedRows) || 0),
    });
  } catch (error) {
    return errorResponse(error);
  }
}
