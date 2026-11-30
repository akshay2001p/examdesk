import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";

const globalForDb = globalThis as typeof globalThis & {
  examDb?: Database.Database;
};

const defaultCategories = [
  "Aptitude",
  "Reasoning",
  "Technical",
  "English",
  "Computer",
  "General Awareness",
];

export function slugify(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

export function questionTable(slug: string) {
  if (!/^[a-z][a-z0-9_]{0,39}$/.test(slug)) {
    throw new Error("Invalid category identifier.");
  }
  return `"questions_${slug}"`;
}

function createQuestionTable(database: Database.Database, slug: string) {
  const table = questionTable(slug);
  database.exec(`
    CREATE TABLE IF NOT EXISTS ${table} (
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
}

function initialize(database: Database.Database) {
  database.pragma("journal_mode = WAL");
  database.pragma("foreign_keys = ON");
  database.exec(`
    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      slug TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS exams (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      instructions TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
      timing_mode TEXT NOT NULL CHECK (timing_mode IN ('total', 'section')),
      duration_minutes INTEGER,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS exam_sections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      exam_id INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
      position INTEGER NOT NULL,
      name TEXT NOT NULL,
      category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
      question_count INTEGER NOT NULL CHECK (question_count > 0),
      positive_marks REAL NOT NULL DEFAULT 1 CHECK (positive_marks >= 0),
      negative_marks REAL NOT NULL DEFAULT 0 CHECK (negative_marks >= 0),
      duration_minutes INTEGER,
      allow_navigation INTEGER NOT NULL DEFAULT 1,
      UNIQUE (exam_id, position)
    );

    CREATE TABLE IF NOT EXISTS exam_attempts (
      id TEXT PRIMARY KEY,
      exam_id INTEGER NOT NULL REFERENCES exams(id) ON DELETE RESTRICT,
      status TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'submitted')),
      started_at INTEGER NOT NULL,
      active_section_position INTEGER NOT NULL DEFAULT 0,
      deadline_at INTEGER,
      section_deadline_at INTEGER,
      submitted_at INTEGER
    );

    CREATE TABLE IF NOT EXISTS attempt_sections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      attempt_id TEXT NOT NULL REFERENCES exam_attempts(id) ON DELETE CASCADE,
      section_position INTEGER NOT NULL,
      name TEXT NOT NULL,
      positive_marks REAL NOT NULL,
      negative_marks REAL NOT NULL,
      duration_minutes INTEGER,
      allow_navigation INTEGER NOT NULL,
      started_at INTEGER,
      deadline_at INTEGER,
      finished_at INTEGER,
      UNIQUE (attempt_id, section_position)
    );

    CREATE TABLE IF NOT EXISTS exam_questions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      attempt_id TEXT NOT NULL REFERENCES exam_attempts(id) ON DELETE CASCADE,
      attempt_section_id INTEGER NOT NULL REFERENCES attempt_sections(id) ON DELETE CASCADE,
      section_position INTEGER NOT NULL,
      position INTEGER NOT NULL,
      source_category_id INTEGER NOT NULL,
      source_question_id INTEGER NOT NULL,
      question TEXT NOT NULL,
      option_a TEXT NOT NULL,
      option_b TEXT NOT NULL,
      option_c TEXT NOT NULL,
      option_d TEXT NOT NULL,
      correct_option TEXT NOT NULL,
      explanation TEXT NOT NULL DEFAULT '',
      UNIQUE (attempt_id, section_position, position),
      UNIQUE (attempt_id, source_category_id, source_question_id)
    );

    CREATE TABLE IF NOT EXISTS user_answers (
      exam_question_id INTEGER PRIMARY KEY REFERENCES exam_questions(id) ON DELETE CASCADE,
      selected_option TEXT CHECK (selected_option IS NULL OR selected_option IN ('A', 'B', 'C', 'D')),
      mark_for_review INTEGER NOT NULL DEFAULT 0,
      visited INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_question_history (
      category_id INTEGER NOT NULL,
      source_question_id INTEGER NOT NULL,
      times_seen INTEGER NOT NULL DEFAULT 0,
      last_seen_at INTEGER,
      PRIMARY KEY (category_id, source_question_id)
    );

    CREATE TABLE IF NOT EXISTS results (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      attempt_id TEXT NOT NULL UNIQUE REFERENCES exam_attempts(id) ON DELETE RESTRICT,
      total_questions INTEGER NOT NULL,
      correct INTEGER NOT NULL,
      wrong INTEGER NOT NULL,
      unanswered INTEGER NOT NULL,
      positive_total REAL NOT NULL,
      negative_total REAL NOT NULL,
      score REAL NOT NULL,
      completed_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS section_results (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      result_id INTEGER NOT NULL REFERENCES results(id) ON DELETE CASCADE,
      section_position INTEGER NOT NULL,
      section_name TEXT NOT NULL,
      total_questions INTEGER NOT NULL,
      correct INTEGER NOT NULL,
      wrong INTEGER NOT NULL,
      unanswered INTEGER NOT NULL,
      positive_total REAL NOT NULL,
      negative_total REAL NOT NULL,
      score REAL NOT NULL,
      UNIQUE (result_id, section_position)
    );

    CREATE TABLE IF NOT EXISTS question_imports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
      filename TEXT NOT NULL,
      total_rows INTEGER NOT NULL,
      imported_rows INTEGER NOT NULL,
      rejected_rows INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      status TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_exam_sections_exam ON exam_sections(exam_id, position);
    CREATE INDEX IF NOT EXISTS idx_attempts_status ON exam_attempts(status, started_at);
    CREATE INDEX IF NOT EXISTS idx_exam_questions_attempt ON exam_questions(attempt_id, section_position, position);
  `);

  const insertCategory = database.prepare(
    "INSERT OR IGNORE INTO categories (name, slug) VALUES (?, ?)",
  );
  const seed = database.transaction(() => {
    for (const name of defaultCategories) {
      const slug = slugify(name);
      insertCategory.run(name, slug);
      createQuestionTable(database, slug);
    }
    const categories = database
      .prepare("SELECT slug FROM categories")
      .all() as Array<{ slug: string }>;
    for (const category of categories) {
      createQuestionTable(database, category.slug);
    }
  });
  seed();
}

export function getDb() {
  if (globalForDb.examDb) return globalForDb.examDb;
  const databasePath = process.env.EXAM_PORTAL_DB_PATH
    ? path.resolve(process.env.EXAM_PORTAL_DB_PATH)
    : path.join(process.cwd(), "data", "exam-portal.sqlite");
  fs.mkdirSync(path.dirname(databasePath), { recursive: true });
  const database = new Database(databasePath);
  initialize(database);
  globalForDb.examDb = database;
  return database;
}

export type CategoryRow = {
  id: number;
  name: string;
  slug: string;
  created_at: string;
  is_active: number;
};

export type QuestionInput = {
  question: string;
  option_a: string;
  option_b: string;
  option_c: string;
  option_d: string;
  correct_option: string;
  explanation: string;
};

export function validateQuestion(input: Partial<QuestionInput>): QuestionInput {
  const question = String(input.question ?? "").trim();
  const options = ["option_a", "option_b", "option_c", "option_d"].map((key) =>
    String(input[key as keyof QuestionInput] ?? "").trim(),
  );
  const correct = String(input.correct_option ?? "").trim().toUpperCase();
  if (!question || options.some((option) => !option)) {
    throw new Error("Question and all four options are required.");
  }
  if (!["A", "B", "C", "D"].includes(correct)) {
    throw new Error("Correct option must be A, B, C, or D.");
  }
  return {
    question,
    option_a: options[0],
    option_b: options[1],
    option_c: options[2],
    option_d: options[3],
    correct_option: correct,
    explanation: String(input.explanation ?? "").trim(),
  };
}
