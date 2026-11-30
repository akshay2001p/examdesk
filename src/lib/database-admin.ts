import fs from "node:fs";
import { getDb, questionTable } from "./db";

type StorageStats = {
  databaseBytes: number;
  walBytes: number;
  sharedMemoryBytes: number;
  totalBytes: number;
  pageSize: number;
  pageCount: number;
  freePages: number;
  freeBytes: number;
};

function getStorageStats(): StorageStats {
  const database = getDb();
  const mainDatabase = (
    database.pragma("database_list") as Array<{ name: string; file: string }>
  ).find((entry) => entry.name === "main");
  if (!mainDatabase?.file) throw new Error("The SQLite database file could not be located.");

  const fileSize = (filePath: string) =>
    fs.existsSync(filePath) ? fs.statSync(filePath).size : 0;
  const pageSize = (
    database.pragma("page_size") as Array<{ page_size: number }>
  )[0]?.page_size;
  const pageCount = (
    database.pragma("page_count") as Array<{ page_count: number }>
  )[0]?.page_count;
  const freePages = (
    database.pragma("freelist_count") as Array<{ freelist_count: number }>
  )[0]?.freelist_count;
  if (pageSize === undefined || pageCount === undefined || freePages === undefined) {
    throw new Error("SQLite storage statistics could not be read.");
  }

  const databaseBytes = fileSize(mainDatabase.file);
  const walBytes = fileSize(`${mainDatabase.file}-wal`);
  const sharedMemoryBytes = fileSize(`${mainDatabase.file}-shm`);
  return {
    databaseBytes,
    walBytes,
    sharedMemoryBytes,
    totalBytes: databaseBytes + walBytes + sharedMemoryBytes,
    pageSize,
    pageCount,
    freePages,
    freeBytes: pageSize * freePages,
  };
}

function countRows(table: string) {
  const row = getDb().prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as
    | { count: number }
    | undefined;
  if (!row) throw new Error(`Could not count records in ${table}.`);
  return row.count;
}

export function getDatabaseOverview() {
  const database = getDb();
  const categories = database
    .prepare("SELECT id, name, slug FROM categories ORDER BY name")
    .all() as Array<{ id: number; name: string; slug: string }>;
  const questionBanks = categories.map((category) => ({
    id: category.id,
    name: category.name,
    questionCount: countRows(questionTable(category.slug)),
  }));
  const attemptCounts = database
    .prepare(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN status = 'in_progress' THEN 1 ELSE 0 END) AS active,
              SUM(CASE WHEN status = 'submitted' THEN 1 ELSE 0 END) AS submitted
       FROM exam_attempts`,
    )
    .get() as { total: number; active: number | null; submitted: number | null };
  const imports = database
    .prepare(
      `SELECT i.id, i.filename, i.total_rows, i.imported_rows, i.rejected_rows,
              i.created_at, i.status, c.name AS category_name
       FROM question_imports i
       JOIN categories c ON c.id = i.category_id
       ORDER BY i.id DESC LIMIT 50`,
    )
    .all();
  const activeAttempts = database
    .prepare(
      `SELECT a.id, e.name AS exam_name, a.started_at, a.deadline_at
       FROM exam_attempts a
       JOIN exams e ON e.id = a.exam_id
       WHERE a.status = 'in_progress'
       ORDER BY a.started_at DESC LIMIT 50`,
    )
    .all();

  return {
    storage: getStorageStats(),
    counts: {
      categories: categories.length,
      questions: questionBanks.reduce((total, bank) => total + bank.questionCount, 0),
      exams: countRows('"exams"'),
      sections: countRows('"exam_sections"'),
      attemptSections: countRows('"attempt_sections"'),
      attempts: attemptCounts.total,
      activeAttempts: attemptCounts.active ?? 0,
      submittedAttempts: attemptCounts.submitted ?? 0,
      questionSnapshots: countRows('"exam_questions"'),
      savedAnswers: countRows('"user_answers"'),
      results: countRows('"results"'),
      sectionResults: countRows('"section_results"'),
      importHistory: countRows('"question_imports"'),
      questionHistory: countRows('"user_question_history"'),
    },
    questionBanks,
    imports,
    activeAttempts,
  };
}

export function compactDatabase() {
  const database = getDb();
  const before = getStorageStats();
  const checkpoint = database.pragma("wal_checkpoint(TRUNCATE)") as Array<{ busy: number }>;
  if (checkpoint[0]?.busy) {
    throw new Error("The database is busy. Close other portal tabs and try again.");
  }
  database.exec("VACUUM");
  const finalCheckpoint = database.pragma("wal_checkpoint(TRUNCATE)") as Array<{
    busy: number;
  }>;
  if (finalCheckpoint[0]?.busy) {
    throw new Error("Database compaction finished, but the write-ahead log is still in use.");
  }
  const after = getStorageStats();
  return {
    before,
    after,
    reclaimedBytes: Math.max(0, before.totalBytes - after.totalBytes),
  };
}
