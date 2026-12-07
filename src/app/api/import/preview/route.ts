import { parse } from "csv-parse/sync";
import { NextResponse } from "next/server";
import { errorResponse } from "@/lib/api";
import { getDb, questionTable, validateQuestion, type CategoryRow, type QuestionInput } from "@/lib/db";
import { MAX_IMPORT_FILE_SIZE_BYTES, MAX_IMPORT_ROWS } from "@/lib/import-limits";

export const runtime = "nodejs";

const columns = [
  "question",
  "option_a",
  "option_b",
  "option_c",
  "option_d",
  "correct_option",
  "explanation",
] as const;

function normalizeQuestion(value: string) {
  return value.trim().toLocaleLowerCase().replace(/\s+/g, " ");
}

export async function POST(request: Request) {
  try {
    const form = await request.formData();
    const categoryId = Number(form.get("categoryId"));
    const file = form.get("file");
    if (!file || typeof file === "string") throw new Error("Choose a CSV file to import.");
    if (file.size > MAX_IMPORT_FILE_SIZE_BYTES) {
      throw new Error(`CSV file must be ${MAX_IMPORT_FILE_SIZE_BYTES / (1024 * 1024)} MB or smaller.`);
    }

    const database = getDb();
    const category = database
      .prepare("SELECT * FROM categories WHERE id = ? AND is_active = 1")
      .get(categoryId) as CategoryRow | undefined;
    if (!category) throw new Error("Select a valid question category.");

    const records = parse(Buffer.from(await file.arrayBuffer()), {
      columns: true,
      skip_empty_lines: true,
      trim: true,
      bom: true,
      relax_column_count: false,
    }) as Array<Record<string, string>>;
    if (!records.length) throw new Error("The CSV file does not contain any question rows.");
    if (records.length > MAX_IMPORT_ROWS) {
      throw new Error(`Import no more than ${MAX_IMPORT_ROWS.toLocaleString()} rows at a time.`);
    }
    const headers = Object.keys(records[0]);
    const missing = columns.filter((column) => !headers.includes(column));
    if (missing.length) {
      throw new Error(`CSV is missing required columns: ${missing.join(", ")}.`);
    }

    const table = questionTable(category.slug);
    const existing = new Set(
      (
        database.prepare(`SELECT question FROM ${table}`).all() as Array<{ question: string }>
      ).map((row) => normalizeQuestion(row.question)),
    );
    const seen = new Set(existing);
    const validRows: Array<{ row: number; data: QuestionInput }> = [];
    const errors: Array<{ row: number; message: string; data: QuestionInput }> = [];
    records.forEach((record, index) => {
      const rowNumber = index + 2;
      const data: QuestionInput = {
        question: record.question ?? "",
        option_a: record.option_a ?? "",
        option_b: record.option_b ?? "",
        option_c: record.option_c ?? "",
        option_d: record.option_d ?? "",
        correct_option: record.correct_option ?? "",
        explanation: record.explanation ?? "",
      };
      try {
        const question = validateQuestion(data);
        const normalized = normalizeQuestion(question.question);
        if (seen.has(normalized)) {
          errors.push({
            row: rowNumber,
            message: "Duplicate question text in this category or file.",
            data,
          });
          return;
        }
        seen.add(normalized);
        validRows.push({ row: rowNumber, data: question });
      } catch (error) {
        errors.push({
          row: rowNumber,
          message: error instanceof Error ? error.message : "Invalid question row.",
          data,
        });
      }
    });

    return NextResponse.json({
      filename: file.name,
      categoryId: category.id,
      categoryName: category.name,
      totalRows: records.length,
      validRows,
      errors,
      removedRows: 0,
    });
  } catch (error) {
    return errorResponse(error);
  }
}
