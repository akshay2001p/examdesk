import { NextResponse } from "next/server";
import { errorResponse, readJson } from "@/lib/api";
import { getDb, questionTable, slugify } from "@/lib/db";

export const runtime = "nodejs";

export async function GET() {
  const database = getDb();
  const categories = database
    .prepare("SELECT * FROM categories WHERE is_active = 1 ORDER BY name")
    .all() as Array<{ id: number; name: string; slug: string; created_at: string }>;
  return NextResponse.json(
    categories.map((category) => ({
      ...category,
      question_count: (
        database.prepare(`SELECT COUNT(*) AS count FROM ${questionTable(category.slug)}`).get() as {
          count: number;
        }
      ).count,
    })),
  );
}

export async function POST(request: Request) {
  try {
    const body = await readJson<{ name?: string }>(request);
    const name = String(body.name ?? "").trim();
    const slug = slugify(name);
    if (name.length < 2 || name.length > 50 || !slug) {
      return errorResponse(new Error("Enter a category name between 2 and 50 characters."));
    }
    const database = getDb();
    const create = database.transaction(() => {
      const result = database
        .prepare("INSERT INTO categories (name, slug) VALUES (?, ?)")
        .run(name, slug);
      database.exec(`
        CREATE TABLE ${questionTable(slug)} (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          question TEXT NOT NULL,
          option_a TEXT NOT NULL,
          option_b TEXT NOT NULL,
          option_c TEXT NOT NULL,
          option_d TEXT NOT NULL,
          correct_option TEXT NOT NULL CHECK (correct_option IN ('A', 'B', 'C', 'D')),
          explanation TEXT NOT NULL DEFAULT '',
          fetched_count INTEGER NOT NULL DEFAULT 0,
          last_fetched_at TEXT,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
      `);
      return Number(result.lastInsertRowid);
    });
    const id = create();
    return NextResponse.json(database.prepare("SELECT * FROM categories WHERE id = ?").get(id), {
      status: 201,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    return errorResponse(
      new Error(message.includes("UNIQUE") ? "That category name already exists." : message),
    );
  }
}
