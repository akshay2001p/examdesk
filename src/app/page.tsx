"use client";

import { ChangeEvent, FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MAX_IMPORT_FILE_SIZE_MB } from "@/lib/import-limits";

type Category = {
  id: number;
  name: string;
  slug: string;
  question_count: number;
};

type Question = {
  id: number;
  question: string;
  option_a: string;
  option_b: string;
  option_c: string;
  option_d: string;
  correct_option: string;
  explanation: string;
  fetched_count: number;
};

type Exam = {
  id: number;
  name: string;
  instructions: string;
  status: "draft" | "published";
  timing_mode: "total" | "section";
  duration_minutes: number | null;
  section_count: number;
  question_count: number;
};

type SectionDraft = {
  name: string;
  category_id: string;
  question_count: string;
  positive_marks: string;
  negative_marks: string;
  duration_minutes: string;
};

type AttemptQuestion = {
  id: number;
  section_position: number;
  position: number;
  question: string;
  option_a: string;
  option_b: string;
  option_c: string;
  option_d: string;
  correct_option?: string;
  explanation?: string;
  selected_option: string | null;
  mark_for_review: number | boolean;
  visited: number;
};

type AttemptSection = {
  id: number;
  section_position: number;
  name: string;
  positive_marks: number;
  negative_marks: number;
  duration_minutes: number | null;
  allow_navigation: number;
};

type Score = {
  section_name?: string;
  total_questions: number;
  correct: number;
  wrong: number;
  unanswered: number;
  positive_total: number;
  negative_total: number;
  score: number;
};

type AttemptPayload = {
  attempt: {
    id: string;
    status: "in_progress" | "submitted";
    active_section_position: number;
    deadline_at: number | null;
    section_deadline_at: number | null;
  };
  exam: { name: string; timing_mode: "total" | "section" };
  sections: AttemptSection[];
  questions: AttemptQuestion[];
  result: Score | null;
  sectionResults: Score[];
  serverTime: number;
};

type ImportQuestion = Omit<Question, "id" | "fetched_count">;

type ImportPreview = {
  filename: string;
  categoryId: number;
  categoryName: string;
  totalRows: number;
  validRows: Array<{ row: number; data: ImportQuestion }>;
  errors: Array<{ row: number; message: string; data: ImportQuestion }>;
  removedRows: number;
};

type ResultRow = Score & {
  id: number;
  exam_name: string;
  completed_at: number;
};

type Summary = {
  categories: Category[];
  exams: Exam[];
  activeAttempts: number;
};

type DatabaseOverview = {
  storage: {
    databaseBytes: number;
    walBytes: number;
    sharedMemoryBytes: number;
    totalBytes: number;
    pageSize: number;
    pageCount: number;
    freePages: number;
    freeBytes: number;
  };
  counts: {
    categories: number;
    questions: number;
    exams: number;
    sections: number;
    attemptSections: number;
    attempts: number;
    activeAttempts: number;
    submittedAttempts: number;
    questionSnapshots: number;
    savedAnswers: number;
    results: number;
    sectionResults: number;
    importHistory: number;
    questionHistory: number;
  };
  questionBanks: Array<{ id: number; name: string; questionCount: number }>;
  imports: Array<{
    id: number;
    filename: string;
    category_name: string;
    total_rows: number;
    imported_rows: number;
    rejected_rows: number;
    created_at: string;
    status: string;
  }>;
  activeAttempts: Array<{
    id: string;
    exam_name: string;
    started_at: number;
    deadline_at: number | null;
  }>;
};

const emptyQuestion = {
  question: "",
  option_a: "",
  option_b: "",
  option_c: "",
  option_d: "",
  correct_option: "A",
  explanation: "",
};

const navItems = ["Overview", "Question Bank", "Exams", "Take Exam", "Results", "Database"];

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(body.error ?? "The request could not be completed.");
  }
  return body as T;
}

function formatTime(milliseconds: number) {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainder = seconds % 60;
  return hours > 0
    ? `${hours.toString().padStart(2, "0")}:${minutes.toString().padStart(2, "0")}:${remainder.toString().padStart(2, "0")}`
    : `${minutes.toString().padStart(2, "0")}:${remainder.toString().padStart(2, "0")}`;
}

function formatDate(timestamp: number) {
  return new Date(timestamp).toLocaleString();
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let unit = units[0];
  for (let index = 1; value >= 1024 && index < units.length; index += 1) {
    value /= 1024;
    unit = units[index];
  }
  return `${value.toFixed(value >= 10 ? 1 : 2)} ${unit}`;
}

export default function Home() {
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [activePage, setActivePage] = useState("Overview");
  const [pageReady, setPageReady] = useState(false);
  const [summary, setSummary] = useState<Summary>({ categories: [], exams: [], activeAttempts: 0 });
  const [results, setResults] = useState<ResultRow[]>([]);
  const [databaseOverview, setDatabaseOverview] = useState<DatabaseOverview | null>(null);
  const [selectedCategory, setSelectedCategory] = useState("");
  const [questions, setQuestions] = useState<Question[]>([]);
  const [questionForm, setQuestionForm] = useState(emptyQuestion);
  const [editingQuestion, setEditingQuestion] = useState<number | null>(null);
  const [categoryName, setCategoryName] = useState("");
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importPreview, setImportPreview] = useState<ImportPreview | null>(null);
  const [invalidImportPage, setInvalidImportPage] = useState(0);
  const [examName, setExamName] = useState("");
  const [instructions, setInstructions] = useState("");
  const [editingExamId, setEditingExamId] = useState<number | null>(null);
  const [timingMode, setTimingMode] = useState<"total" | "section">("total");
  const [totalDuration, setTotalDuration] = useState("60");
  const [sections, setSections] = useState<SectionDraft[]>([
    {
      name: "Aptitude",
      category_id: "",
      question_count: "10",
      positive_marks: "1",
      negative_marks: "0.25",
      duration_minutes: "30",
    },
  ]);
  const [attempt, setAttempt] = useState<AttemptPayload | null>(null);
  const [currentQuestionId, setCurrentQuestionId] = useState<number | null>(null);
  const [clock, setClock] = useState(Date.now());
  const [latestResult, setLatestResult] = useState<AttemptPayload | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const expirySyncedFor = useRef<number | null>(null);

  useEffect(() => {
    const savedTheme = document.documentElement.dataset.theme;
    const initialTheme = savedTheme === "dark" ? "dark" : "light";
    setTheme(initialTheme);

    const savedPage = window.localStorage.getItem("examdesk-page");
    if (savedPage && navItems.includes(savedPage)) setActivePage(savedPage);
    setPageReady(true);
  }, []);

  useEffect(() => {
    if (pageReady) window.localStorage.setItem("examdesk-page", activePage);
  }, [activePage, pageReady]);

  const reload = useCallback(async () => {
    const [nextSummary, nextResults] = await Promise.all([
      api<Summary>("/api/summary"),
      api<ResultRow[]>("/api/results"),
    ]);
    setSummary(nextSummary);
    setResults(nextResults);
    setSelectedCategory((current) =>
      current && nextSummary.categories.some((category) => String(category.id) === current)
        ? current
        : String(nextSummary.categories[0]?.id ?? ""),
    );
    setSections((current) =>
      current.map((section, index) => ({
        ...section,
        category_id:
          section.category_id || String(nextSummary.categories[index]?.id ?? nextSummary.categories[0]?.id ?? ""),
      })),
    );
  }, []);

  const refreshDatabaseOverview = useCallback(async () => {
    setDatabaseOverview(await api<DatabaseOverview>("/api/database"));
  }, []);

  useEffect(() => {
    reload().catch((error: unknown) =>
      setMessage(error instanceof Error ? error.message : "Unable to load the portal."),
    );
    const savedAttempt = window.localStorage.getItem("examPortalAttempt");
    if (savedAttempt) {
      api<AttemptPayload>(`/api/attempts/${savedAttempt}`)
        .then((payload) => {
          if (payload.attempt.status === "in_progress") {
            setAttempt(payload);
            setActivePage("Take Exam");
          } else {
            setLatestResult(payload);
            window.localStorage.removeItem("examPortalAttempt");
          }
        })
        .catch(() => window.localStorage.removeItem("examPortalAttempt"));
    }
  }, [reload]);

  useEffect(() => {
    if (activePage !== "Database") return;
    refreshDatabaseOverview().catch((error: unknown) =>
      setMessage(error instanceof Error ? error.message : "Unable to load database details."),
    );
  }, [activePage, refreshDatabaseOverview]);

  useEffect(() => {
    if (!selectedCategory) {
      setQuestions([]);
      return;
    }
    api<Question[]>(`/api/categories/${selectedCategory}/questions`)
      .then(setQuestions)
      .catch((error: unknown) =>
        setMessage(error instanceof Error ? error.message : "Unable to load questions."),
      );
  }, [selectedCategory]);

  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const refreshAttempt = useCallback(async () => {
    if (!attempt) return;
    try {
      const payload = await api<AttemptPayload>(`/api/attempts/${attempt.attempt.id}`);
      setAttempt(payload);
      if (payload.attempt.status === "submitted") {
        setLatestResult(payload);
        window.localStorage.removeItem("examPortalAttempt");
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to refresh exam.");
    }
  }, [attempt]);

  useEffect(() => {
    if (!attempt || attempt.attempt.status !== "in_progress") return;
    const poll = window.setInterval(() => {
      api<AttemptPayload>(`/api/attempts/${attempt.attempt.id}`)
        .then((payload) => {
          setAttempt(payload);
          if (payload.attempt.status === "submitted") {
            setLatestResult(payload);
            window.localStorage.removeItem("examPortalAttempt");
          }
        })
        .catch((error: unknown) =>
          setMessage(error instanceof Error ? error.message : "Unable to sync exam."),
        );
    }, 5000);
    return () => window.clearInterval(poll);
  }, [attempt?.attempt.id, attempt?.attempt.status]);

  const questionCount = summary.categories.reduce(
    (total, category) => total + category.question_count,
    0,
  );
  const activeSectionPosition = attempt?.attempt.active_section_position ?? 0;
  const activeQuestions = useMemo(
    () => attempt?.questions.filter((question) => question.section_position === activeSectionPosition) ?? [],
    [attempt?.questions, activeSectionPosition],
  );
  const currentQuestion =
    activeQuestions.find((question) => question.id === currentQuestionId) ?? activeQuestions[0];
  const deadline =
    attempt?.attempt.deadline_at ?? attempt?.attempt.section_deadline_at ?? null;
  const remainingMilliseconds = deadline === null ? 0 : deadline - clock;
  const answeredCount =
    attempt?.questions.filter((question) => question.selected_option !== null).length ?? 0;
  const unansweredCount = (attempt?.questions.length ?? 0) - answeredCount;
  const reviewCount =
    attempt?.questions.filter((question) => question.mark_for_review).length ?? 0;

  useEffect(() => {
    if (activeQuestions.length && !activeQuestions.some((question) => question.id === currentQuestionId)) {
      setCurrentQuestionId(activeQuestions[0].id);
      api(`/api/attempts/${attempt?.attempt.id}/answers/${activeQuestions[0].id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }).catch(() => undefined);
    }
  }, [activeQuestions, attempt?.attempt.id, currentQuestionId]);

  useEffect(() => {
    if (attempt?.attempt.status !== "in_progress" || deadline === null) return;
    if (remainingMilliseconds > 0) {
      expirySyncedFor.current = null;
      return;
    }
    if (expirySyncedFor.current === deadline) return;
    expirySyncedFor.current = deadline;
    refreshAttempt();
  }, [attempt?.attempt.status, deadline, remainingMilliseconds, refreshAttempt]);

  async function runAction(action: () => Promise<void>) {
    setMessage("");
    setBusy(true);
    try {
      await action();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "The action failed.");
    } finally {
      setBusy(false);
    }
  }

  async function addCategory(event: FormEvent) {
    event.preventDefault();
    await runAction(async () => {
      await api("/api/categories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: categoryName }),
      });
      setCategoryName("");
      await reload();
      setMessage("Question category created.");
    });
  }

  async function deleteCategory(category: Category) {
    if (
      !window.confirm(
        `Permanently delete "${category.name}" and its ${category.question_count} bank question(s)?\n\nIts import and question-selection history will also be removed. Existing exam attempts and saved results are retained. Exams using this category must be deleted first.`,
      )
    ) {
      return;
    }
    await runAction(async () => {
      await api(`/api/categories/${category.id}`, { method: "DELETE" });
      if (selectedCategory === String(category.id)) setSelectedCategory("");
      await reload();
      setMessage("Category deleted.");
    });
  }

  async function renameCategory(category: Category) {
    const name = window.prompt("Enter a new category name:", category.name)?.trim();
    if (!name || name === category.name) return;
    await runAction(async () => {
      await api(`/api/categories/${category.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      await reload();
      setMessage("Category renamed.");
    });
  }

  async function saveQuestion(event: FormEvent) {
    event.preventDefault();
    if (!selectedCategory) {
      setMessage("Create or select a category first.");
      return;
    }
    await runAction(async () => {
      const url = editingQuestion
        ? `/api/categories/${selectedCategory}/questions/${editingQuestion}`
        : `/api/categories/${selectedCategory}/questions`;
      await api(url, {
        method: editingQuestion ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(questionForm),
      });
      setQuestionForm(emptyQuestion);
      setEditingQuestion(null);
      setQuestions(await api<Question[]>(`/api/categories/${selectedCategory}/questions`));
      await reload();
      setMessage(editingQuestion ? "Question updated." : "Question added.");
    });
  }

  async function deleteQuestion(question: Question) {
    if (
      !window.confirm(
        "Permanently delete this question from the question bank?\n\nExisting exam attempts and their saved question snapshots will be retained.",
      )
    ) {
      return;
    }
    await runAction(async () => {
      await api(`/api/categories/${selectedCategory}/questions/${question.id}`, {
        method: "DELETE",
      });
      setQuestions(await api<Question[]>(`/api/categories/${selectedCategory}/questions`));
      await reload();
      setMessage("Question permanently deleted from the bank.");
    });
  }

  async function previewCsv() {
    if (!importFile || !selectedCategory) {
      setMessage("Choose a category and CSV file first.");
      return;
    }
    await runAction(async () => {
      const form = new FormData();
      form.append("categoryId", selectedCategory);
      form.append("file", importFile);
      setImportPreview(await api<ImportPreview>("/api/import/preview", { method: "POST", body: form }));
      setInvalidImportPage(0);
    });
  }

  function updateInvalidImportRow(rowNumber: number, field: keyof ImportQuestion, value: string) {
    setImportPreview((current) =>
      current
        ? {
            ...current,
            errors: current.errors.map((error) =>
              error.row === rowNumber
                ? { ...error, data: { ...error.data, [field]: value } }
                : error,
            ),
          }
        : current,
    );
  }

  function removeInvalidImportRow(rowNumber: number) {
    if (!importPreview) return;
    const remaining = importPreview.errors.length - 1;
    setImportPreview((current) =>
      current
        ? {
            ...current,
            errors: current.errors.filter((error) => error.row !== rowNumber),
            removedRows: current.removedRows + 1,
          }
        : current,
    );
    setInvalidImportPage((current) => Math.min(current, Math.max(0, Math.ceil(remaining / 20) - 1)));
  }

  function rejectAllInvalidImportRows() {
    setImportPreview((current) =>
      current?.errors.length
        ? {
            ...current,
            errors: [],
            removedRows: current.removedRows + current.errors.length,
          }
        : current,
    );
    setInvalidImportPage(0);
  }

  async function validateInvalidImportRow(rowNumber: number) {
    if (!importPreview) return;
    const error = importPreview.errors.find((item) => item.row === rowNumber);
    if (!error) return;
    const otherQuestions = [
      ...importPreview.validRows.map((item) => item.data.question),
      ...importPreview.errors
        .filter((item) => item.row !== rowNumber)
        .map((item) => item.data.question),
    ];
    await runAction(async () => {
      let result: { row: ImportQuestion };
      try {
        result = await api<{ row: ImportQuestion }>("/api/import/validate-row", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            categoryId: importPreview.categoryId,
            row: error.data,
            otherQuestions,
          }),
        });
      } catch (validationError) {
        const message =
          validationError instanceof Error ? validationError.message : "Unable to validate this row.";
        setImportPreview((current) =>
          current
            ? {
                ...current,
                errors: current.errors.map((item) =>
                  item.row === rowNumber ? { ...item, message } : item,
                ),
              }
            : current,
        );
        throw validationError;
      }
      const remaining = importPreview.errors.length - 1;
      setImportPreview((current) =>
        current
          ? {
              ...current,
              validRows: [...current.validRows, { row: rowNumber, data: result.row }].sort(
                (first, second) => first.row - second.row,
              ),
              errors: current.errors.filter((item) => item.row !== rowNumber),
            }
          : current,
      );
      setInvalidImportPage((current) => Math.min(current, Math.max(0, Math.ceil(remaining / 20) - 1)));
    });
  }

  async function commitCsv() {
    if (!importPreview) return;
    await runAction(async () => {
      const result = await api<{ importedRows: number; rejectedRows: number }>("/api/import/commit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          categoryId: importPreview.categoryId,
          filename: importPreview.filename,
          totalRows: importPreview.totalRows,
          rejectedRows: importPreview.errors.length + importPreview.removedRows,
          rows: importPreview.validRows.map((item) => item.data),
        }),
      });
      setImportPreview(null);
      setImportFile(null);
      setSelectedCategory(String(importPreview.categoryId));
      setInvalidImportPage(0);
      setQuestions(await api<Question[]>(`/api/categories/${importPreview.categoryId}/questions`));
      await reload();
      setMessage(`${result.importedRows} questions imported; ${result.rejectedRows} rows not imported.`);
    });
  }

  function updateSection(index: number, patch: Partial<SectionDraft>) {
    setSections((current) =>
      current.map((section, sectionIndex) =>
        sectionIndex === index ? { ...section, ...patch } : section,
      ),
    );
  }

  async function createExam(event: FormEvent) {
    event.preventDefault();
    await runAction(async () => {
      await api(editingExamId ? `/api/exams/${editingExamId}` : "/api/exams", {
        method: editingExamId ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: examName,
          instructions,
          timing_mode: timingMode,
          duration_minutes: Number(totalDuration),
          sections: sections.map((section) => ({
            ...section,
            category_id: Number(section.category_id),
            question_count: Number(section.question_count),
            positive_marks: Number(section.positive_marks),
            negative_marks: Number(section.negative_marks),
            duration_minutes: Number(section.duration_minutes),
          })),
        }),
      });
      setExamName("");
      setInstructions("");
      setEditingExamId(null);
      await reload();
      setMessage(editingExamId ? "Exam updated." : "Exam created and published.");
    });
  }

  async function editExam(exam: Exam) {
    await runAction(async () => {
      const detail = await api<{
        exam: Exam & { instructions: string };
        sections: Array<{
          name: string;
          category_id: number;
          question_count: number;
          positive_marks: number;
          negative_marks: number;
          duration_minutes: number | null;
        }>;
      }>(`/api/exams/${exam.id}`);
      setEditingExamId(exam.id);
      setExamName(detail.exam.name);
      setInstructions(detail.exam.instructions);
      setTimingMode(detail.exam.timing_mode);
      setTotalDuration(String(detail.exam.duration_minutes ?? 60));
      setSections(
        detail.sections.map((section) => ({
          name: section.name,
          category_id: String(section.category_id),
          question_count: String(section.question_count),
          positive_marks: String(section.positive_marks),
          negative_marks: String(section.negative_marks),
          duration_minutes: String(section.duration_minutes ?? 30),
        })),
      );
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  }

  function cancelExamEdit() {
    setEditingExamId(null);
    setExamName("");
    setInstructions("");
    setTimingMode("total");
    setTotalDuration("60");
    setSections([
      {
        name: "Aptitude",
        category_id: String(summary.categories[0]?.id ?? ""),
        question_count: "10",
        positive_marks: "1",
        negative_marks: "0.25",
        duration_minutes: "30",
      },
    ]);
  }

  async function deleteExam(exam: Exam) {
    await runAction(async () => {
      const details = await api<{
        attempt_count: number;
        result_count: number;
      }>(`/api/exams/${exam.id}`);
      const message =
        `Permanently delete "${exam.name}"?` +
        `\n\nThis also deletes ${details.attempt_count} attempt(s) and ${details.result_count} result(s).` +
        "\nQuestion bank entries will be kept.";
      if (!window.confirm(message)) return;
      const deleted = await api<{
        attemptsDeleted: number;
        resultsDeleted: number;
      }>(`/api/exams/${exam.id}`, { method: "DELETE" });
      await reload();
      setMessage(
        `Exam deleted with ${deleted.attemptsDeleted} attempt(s) and ${deleted.resultsDeleted} result(s).`,
      );
    });
  }

  async function deleteResult(result: ResultRow) {
    if (
      !window.confirm(
        `Delete the result for "${result.exam_name}"?\n\nThe associated attempt and saved answers will also be deleted.`,
      )
    ) {
      return;
    }
    await runAction(async () => {
      await api(`/api/results/${result.id}`, { method: "DELETE" });
      await reload();
      setMessage("Result and its associated attempt deleted.");
    });
  }

  async function deleteAttempt(attemptRow: DatabaseOverview["activeAttempts"][number]) {
    if (
      !window.confirm(
        `Permanently delete the active attempt for "${attemptRow.exam_name}"?\n\nIts saved answers and question snapshots will also be removed.`,
      )
    ) {
      return;
    }
    await runAction(async () => {
      await api(`/api/attempts/${attemptRow.id}`, { method: "DELETE" });
      if (window.localStorage.getItem("examPortalAttempt") === attemptRow.id) {
        window.localStorage.removeItem("examPortalAttempt");
      }
      await reload();
      await refreshDatabaseOverview();
      setMessage("Attempt and its saved data permanently deleted.");
    });
  }

  async function clearActiveAttempts() {
    const activeCount = databaseOverview?.counts.activeAttempts ?? 0;
    if (!activeCount) return;
    if (
      !window.confirm(
        `Permanently delete all ${activeCount} active attempt(s) and their saved answers?\n\nExam configurations and question banks will be kept.`,
      )
    ) {
      return;
    }
    await runAction(async () => {
      const deleted = await api<{ attemptsDeleted: number }>("/api/database/active-attempts", {
        method: "DELETE",
      });
      await reload();
      await refreshDatabaseOverview();
      setMessage(`${deleted.attemptsDeleted} active attempt(s) permanently deleted.`);
    });
  }

  async function deleteImportRecord(importId: number) {
    if (
      !window.confirm(
        "Delete this import-history record?\n\nQuestions added by the import will remain in the question bank.",
      )
    ) {
      return;
    }
    await runAction(async () => {
      await api(`/api/database/imports/${importId}`, { method: "DELETE" });
      await reload();
      await refreshDatabaseOverview();
      setMessage("Import-history record deleted. Imported questions were kept.");
    });
  }

  async function clearImportHistory() {
    const count = databaseOverview?.counts.importHistory ?? 0;
    if (!count) return;
    if (
      !window.confirm(
        `Permanently delete all ${count} import-history record(s)?\n\nQuestions in your banks will not be deleted.`,
      )
    ) {
      return;
    }
    await runAction(async () => {
      const deleted = await api<{ deleted: number }>("/api/database/imports", {
        method: "DELETE",
      });
      await reload();
      await refreshDatabaseOverview();
      setMessage(`${deleted.deleted} import-history record(s) deleted. Questions were kept.`);
    });
  }

  async function clearQuestionHistory() {
    const count = databaseOverview?.counts.questionHistory ?? 0;
    if (!count) return;
    if (
      !window.confirm(
        `Clear question-selection history for ${count} question(s)?\n\nQuestions, exams, attempts, and results will be kept. Question selection will no longer prefer unseen questions based on the cleared history.`,
      )
    ) {
      return;
    }
    await runAction(async () => {
      const deleted = await api<{ deleted: number }>("/api/database/question-history", {
        method: "DELETE",
      });
      await reload();
      await refreshDatabaseOverview();
      setMessage(`${deleted.deleted} question-history record(s) cleared.`);
    });
  }

  async function compactDatabase() {
    await runAction(async () => {
      const result = await api<{
        before: { totalBytes: number };
        after: { totalBytes: number };
        reclaimedBytes: number;
      }>("/api/database/compact", { method: "POST" });
      await reload();
      await refreshDatabaseOverview();
      setMessage(
        `Database optimized. Storage is now ${formatBytes(result.after.totalBytes)}${
          result.reclaimedBytes
            ? `; reclaimed ${formatBytes(result.reclaimedBytes)}.`
            : "; no additional disk space could be reclaimed."
        }`,
      );
    });
  }

  async function startExam(exam: Exam) {
    await runAction(async () => {
      const started = await api<{ attemptId: string }>(`/api/exams/${exam.id}/start`, {
        method: "POST",
      });
      window.localStorage.setItem("examPortalAttempt", started.attemptId);
      const payload = await api<AttemptPayload>(`/api/attempts/${started.attemptId}`);
      setAttempt(payload);
      setCurrentQuestionId(null);
      setActivePage("Take Exam");
      setLatestResult(null);
    });
  }

  async function changeAnswer(
    question: AttemptQuestion,
    changes: { selected_option?: string | null; mark_for_review?: boolean },
  ) {
    if (!attempt) return;
    const updatedQuestion = { ...question, ...changes, visited: 1 };
    setAttempt({
      ...attempt,
      questions: attempt.questions.map((item) =>
        item.id === question.id ? updatedQuestion : item,
      ),
    });
    try {
      await api(`/api/attempts/${attempt.attempt.id}/answers/${question.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(changes),
      });
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Answer could not be saved.");
      refreshAttempt();
    }
  }

  async function visitQuestion(question: AttemptQuestion) {
    setCurrentQuestionId(question.id);
    if (!question.visited && attempt) {
      await api(`/api/attempts/${attempt.attempt.id}/answers/${question.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }).catch(() => undefined);
      setAttempt((current) =>
        current
          ? {
              ...current,
              questions: current.questions.map((item) =>
                item.id === question.id ? { ...item, visited: 1 } : item,
              ),
            }
          : current,
      );
    }
  }

  async function changeSection(section: AttemptSection) {
    if (!attempt) return;
    await runAction(async () => {
      await api(`/api/attempts/${attempt.attempt.id}/section`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sectionPosition: section.section_position }),
      });
      const payload = await api<AttemptPayload>(`/api/attempts/${attempt.attempt.id}`);
      setAttempt(payload);
      setCurrentQuestionId(null);
    });
  }

  async function submitExam() {
    if (!attempt) return;
    const message = `Submit this exam?\n\nAnswered: ${answeredCount}\nUnanswered: ${unansweredCount}\nMarked for review: ${reviewCount}`;
    if (!window.confirm(message)) return;
    await runAction(async () => {
      const payload = await api<AttemptPayload>(`/api/attempts/${attempt.attempt.id}/submit`, {
        method: "POST",
      });
      setAttempt(payload);
      setLatestResult(payload);
      window.localStorage.removeItem("examPortalAttempt");
    });
  }

  const toggleTheme = () => {
    const nextTheme = theme === "light" ? "dark" : "light";
    document.documentElement.dataset.theme = nextTheme;
    window.localStorage.setItem("examdesk-theme", nextTheme);
    setTheme(nextTheme);
  };
  const themeToggle = (
    <button
      type="button"
      className="theme-toggle"
      onClick={toggleTheme}
      aria-label={`Switch to ${theme === "light" ? "dark" : "light"} theme`}
      aria-pressed={theme === "dark"}
      title={`Switch to ${theme === "light" ? "dark" : "light"} theme`}
    >
      <span className="theme-toggle-icon" aria-hidden="true">{theme === "light" ? "☾" : "☀"}</span>
      <span className="theme-toggle-label">{theme === "light" ? "Dark mode" : "Light mode"}</span>
    </button>
  );

  if (!pageReady) return <main className="app-shell" aria-busy="true" />;

  if (attempt?.attempt.status === "in_progress") {
    const activeSection = attempt.sections.find(
      (section) => section.section_position === activeSectionPosition,
    );
    const questionNumber =
      activeQuestions.findIndex((question) => question.id === currentQuestion?.id) + 1;
    const questionStatus = (question: AttemptQuestion) => {
      if (question.mark_for_review && question.selected_option) return "palette-review-answered";
      if (question.mark_for_review) return "palette-review";
      if (question.selected_option) return "palette-answered";
      if (question.visited) return "palette-not-answered";
      return "palette-not-visited";
    };
    const goNext = () => {
      const index = activeQuestions.findIndex((question) => question.id === currentQuestion?.id);
      const next = activeQuestions[Math.min(index + 1, activeQuestions.length - 1)];
      if (next) visitQuestion(next);
    };
    const goPrevious = () => {
      const index = activeQuestions.findIndex((question) => question.id === currentQuestion?.id);
      const previous = activeQuestions[Math.max(0, index - 1)];
      if (previous) visitQuestion(previous);
    };

    return (
      <main className="exam-shell">
        <header className="exam-topbar">
          <div className="exam-brand">
            <span className="brand-mark">E</span>
            <div>
              <strong>{attempt.exam.name}</strong>
              <small>Practice Candidate</small>
            </div>
          </div>
          <div className="exam-top-right">
            <span className="live-label"><span /> Exam in progress</span>
            <div className={`timer-box ${remainingMilliseconds < 60_000 ? "timer-warning" : ""}`}>
              <small>TIME LEFT</small>
              <strong>{formatTime(remainingMilliseconds)}</strong>
            </div>
            {themeToggle}
          </div>
        </header>
        <div className="exam-sectionbar">
          {attempt.sections.map((section) => (
            <button
              className={section.section_position === activeSectionPosition ? "section-tab active" : "section-tab"}
              key={section.id}
              onClick={() => changeSection(section)}
              disabled={attempt.exam.timing_mode === "section"}
            >
              {section.name}
            </button>
          ))}
          <span className="section-time">
            {activeSection?.duration_minutes
              ? `Section ${activeSectionPosition + 1} of ${attempt.sections.length}`
              : `Section ${activeSectionPosition + 1} of ${attempt.sections.length}`}
          </span>
        </div>

        <div className="exam-content">
          <section className="question-panel">
            <div className="question-toolbar">
              <span className="question-count">Question {questionNumber} <i>/ {activeQuestions.length}</i></span>
              <span className="mark-value">
                +{activeSection?.positive_marks} <b className="minus-mark">−{activeSection?.negative_marks}</b>
              </span>
            </div>
            {currentQuestion ? (
              <>
                <h1 className="exam-question">{currentQuestion.question}</h1>
                <div className="answer-options">
                  {(["A", "B", "C", "D"] as const).map((letter) => {
                    const option = currentQuestion[`option_${letter.toLowerCase()}` as keyof AttemptQuestion] as string;
                    return (
                      <label className="answer-option" key={letter}>
                        <input
                          type="radio"
                          name={`question-${currentQuestion.id}`}
                          checked={currentQuestion.selected_option === letter}
                          onChange={() => changeAnswer(currentQuestion, { selected_option: letter })}
                        />
                        <span className="option-letter">{letter}</span>
                        <span>{option}</span>
                      </label>
                    );
                  })}
                </div>
              </>
            ) : (
              <div className="empty-state">No question is available in this section.</div>
            )}
            <div className="question-actions">
              <button
                className="button button-outline"
                onClick={() =>
                  currentQuestion &&
                  changeAnswer(currentQuestion, {
                    mark_for_review: !currentQuestion.mark_for_review,
                  }).then(goNext)
                }
                disabled={!currentQuestion}
              >
                {currentQuestion?.mark_for_review ? "Unmark Review & Next" : "Mark for Review & Next"}
              </button>
              <button
                className="button button-quiet"
                onClick={() =>
                  currentQuestion &&
                  changeAnswer(currentQuestion, {
                    selected_option: null,
                    mark_for_review: false,
                  })
                }
                disabled={!currentQuestion}
              >
                Clear Response
              </button>
              <div className="action-spacer" />
              <button className="button button-outline" onClick={goPrevious} disabled={questionNumber <= 1}>
                ← Previous
              </button>
              <button className="button button-primary" onClick={goNext} disabled={!currentQuestion || questionNumber >= activeQuestions.length}>
                Save &amp; Next
              </button>
            </div>
          </section>

          <aside className="palette-panel">
            <div className="palette-heading">
              <div>
                <h2>Question Palette</h2>
                <p>{activeSection?.name}</p>
              </div>
              <span className="palette-total">{activeQuestions.length}</span>
            </div>
            <div className="palette-grid">
              {activeQuestions.map((question) => (
                <button
                  key={question.id}
                  className={`palette-button ${questionStatus(question)} ${question.id === currentQuestion?.id ? "palette-current" : ""}`}
                  onClick={() => visitQuestion(question)}
                  aria-label={`Question ${question.position}${question.selected_option ? ", answered" : ", unanswered"}${question.mark_for_review ? ", marked for review" : ""}`}
                >
                  {question.position}
                </button>
              ))}
            </div>
            <div className="palette-legend">
              <span><i className="legend-dot palette-not-visited" />Not Visited</span>
              <span><i className="legend-dot palette-not-answered" />Not Answered</span>
              <span><i className="legend-dot palette-answered" />Answered</span>
              <span><i className="legend-dot palette-review" />Review</span>
              <span><i className="legend-dot palette-review-answered" />Answered + Review</span>
            </div>
            <div className="palette-summary">
              <div><strong>{answeredCount}</strong><span>Answered</span></div>
              <div><strong>{unansweredCount}</strong><span>Unanswered</span></div>
              <div><strong>{reviewCount}</strong><span>For review</span></div>
            </div>
            <button className="button button-submit" onClick={submitExam}>Submit Test</button>
          </aside>
        </div>
        <footer className="exam-footer">
          <span>Answers are saved automatically on this device.</span>
          <span>Current section: <strong>{activeSection?.name}</strong></span>
        </footer>
        {message && <div className="toast toast-error">{message}</div>}
      </main>
    );
  }

  if (attempt?.attempt.status === "submitted" || latestResult) {
    const payload = latestResult ?? attempt!;
    const score = payload.result;
    return (
      <main className="result-page">
        <div className="result-top">
          <div className="result-top-actions">
            <button className="text-button" onClick={() => { setAttempt(null); setLatestResult(null); setActivePage("Overview"); reload(); }}>
              ← Back to dashboard
            </button>
            {themeToggle}
          </div>
          <span className="eyebrow">EXAM COMPLETED</span>
          <h1>{payload.exam.name}</h1>
          <p>Your answers have been evaluated.</p>
        </div>
        {score && (
          <div className="result-score-card">
            <div className="score-main"><span>Final score</span><strong>{Number(score.score).toFixed(2)}</strong></div>
            <div className="score-metrics">
              <div><strong>{score.total_questions}</strong><span>Total questions</span></div>
              <div><strong>{score.correct}</strong><span>Correct</span></div>
              <div><strong>{score.wrong}</strong><span>Wrong</span></div>
              <div><strong>{score.unanswered}</strong><span>Unanswered</span></div>
            </div>
          </div>
        )}
        <section className="card result-sections">
          <h2>Section-wise performance</h2>
          <div className="table-scroll">
            <table>
              <thead><tr><th>Section</th><th>Total</th><th>Correct</th><th>Wrong</th><th>Unanswered</th><th>Score</th></tr></thead>
              <tbody>
                {payload.sectionResults.map((section) => (
                  <tr key={section.section_name}>
                    <td>{section.section_name}</td><td>{section.total_questions}</td>
                    <td>{section.correct}</td><td>{section.wrong}</td>
                    <td>{section.unanswered}</td><td>{Number(section.score).toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        <section className="card review-card">
          <h2>Answer review</h2>
          {payload.sections.map((section) => (
            <div key={section.id}>
              <h3>{section.name}</h3>
              {payload.questions.filter((question) => question.section_position === section.section_position).map((question) => (
                <article className="review-question" key={question.id}>
                  <strong>Q{question.position}. {question.question}</strong>
                  <p>Your answer: {question.selected_option ?? "Not answered"} · Correct answer: {question.correct_option}</p>
                  {question.explanation && <small>{question.explanation}</small>}
                </article>
              ))}
            </div>
          ))}
        </section>
      </main>
    );
  }

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <div className="sidebar-logo"><span className="brand-mark">E</span><div><strong>ExamDesk</strong><small>LOCAL PRACTICE PORTAL</small></div></div>
        <div className="nav-caption">WORKSPACE</div>
        <nav>
          {navItems.map((item, index) => (
            <button key={item} className={activePage === item ? "nav-item active" : "nav-item"} onClick={() => { setMessage(""); setActivePage(item); }}>
              <span className="nav-icon">{["⌂", "▤", "▣", "▷", "▥", "▦"][index]}</span>{item}
              {item === "Question Bank" && <span className="nav-badge">{questionCount}</span>}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="local-status"><span className="status-light" />Running locally</div>
          <small>Data is stored on this device</small>
        </div>
      </aside>

      <div className="workspace">
        <header className="topbar">
          <div><span className="topbar-kicker">EXAM PRACTICE</span><strong>{activePage}</strong></div>
          <div className="topbar-right">{themeToggle}<span className="avatar">A</span><span>Administrator</span></div>
        </header>
        <div className="page-content">
          {message && <div className="notice" role="status"><span>ⓘ</span>{message}<button onClick={() => setMessage("")}>×</button></div>}

          {activePage === "Overview" && (
            <>
              <div className="page-heading">
                <div><span className="eyebrow">YOUR WORKSPACE</span><h1>Good day, Administrator</h1><p>Manage your question banks and practice exams.</p></div>
                <button className="button button-primary" onClick={() => setActivePage("Exams")}>＋ Create an exam</button>
              </div>
              <div className="stat-grid">
                <div className="stat-card"><span className="stat-icon icon-violet">▤</span><div><small>QUESTION BANK</small><strong>{questionCount.toLocaleString()}</strong><span>questions across {summary.categories.length} categories</span></div></div>
                <div className="stat-card"><span className="stat-icon icon-blue">▣</span><div><small>EXAMS</small><strong>{summary.exams.length}</strong><span>configured practice tests</span></div></div>
                <div className="stat-card"><span className="stat-icon icon-green">◷</span><div><small>ACTIVE ATTEMPTS</small><strong>{summary.activeAttempts}</strong><span>currently in progress</span></div></div>
                <div className="stat-card"><span className="stat-icon icon-amber">▥</span><div><small>COMPLETED</small><strong>{results.length}</strong><span>exam results recorded</span></div></div>
              </div>
              <div className="dashboard-grid">
                <section className="card">
                  <div className="card-heading"><div><h2>Question categories</h2><p>Keep your question bank organized.</p></div><button className="text-button" onClick={() => setActivePage("Question Bank")}>Manage →</button></div>
                  <div className="category-list">
                    {summary.categories.map((category, index) => (
                      <button className="category-row" key={category.id} onClick={() => { setSelectedCategory(String(category.id)); setActivePage("Question Bank"); }}>
                        <span className={`category-symbol color-${index % 5}`}>{category.name.slice(0, 1)}</span><strong>{category.name}</strong><span>{category.question_count} questions</span><b>›</b>
                      </button>
                    ))}
                    {!summary.categories.length && <div className="empty-state">No categories found.</div>}
                  </div>
                </section>
                <section className="card">
                  <div className="card-heading"><div><h2>Published exams</h2><p>Ready for a practice attempt.</p></div><button className="text-button" onClick={() => setActivePage("Exams")}>View all →</button></div>
                  <div className="exam-list">
                    {summary.exams.filter((exam) => exam.status === "published").slice(0, 5).map((exam) => (
                      <div className="exam-row" key={exam.id}><span className="exam-row-icon">◷</span><div><strong>{exam.name}</strong><small>{exam.question_count} questions · {exam.section_count} sections</small></div><button className="button button-small button-outline" onClick={() => setActivePage("Take Exam")}>Open</button></div>
                    ))}
                    {!summary.exams.some((exam) => exam.status === "published") && <div className="empty-state">Create and publish an exam to get started.</div>}
                  </div>
                </section>
              </div>
              <section className="card recent-card">
                <div className="card-heading"><div><h2>Recent results</h2><p>Latest completed exam attempts.</p></div><button className="text-button" onClick={() => setActivePage("Results")}>All results →</button></div>
                <ResultTable results={results.slice(0, 5)} />
              </section>
            </>
          )}

          {activePage === "Question Bank" && (
            <>
              <div className="page-heading"><div><span className="eyebrow">ADMINISTRATION</span><h1>Question bank</h1><p>Create categories, maintain questions, or import a CSV.</p></div></div>
              <div className="bank-layout">
                <section className="card category-manager">
                  <div className="card-heading"><div><h2>Categories</h2><p>Each category has its own table.</p></div></div>
                  <form className="inline-form" onSubmit={addCategory}><input value={categoryName} onChange={(event) => setCategoryName(event.target.value)} placeholder="New category name" required /><button className="button button-primary" disabled={busy}>Add</button></form>
                  <div className="managed-categories">
                    {summary.categories.map((category) => (
                      <div key={category.id} className={String(category.id) === selectedCategory ? "managed-category selected" : "managed-category"}>
                        <button onClick={() => setSelectedCategory(String(category.id))}><span>{category.name}</span><small>{category.question_count}</small></button>
                        <button className="icon-button" aria-label={`Rename ${category.name}`} title="Rename" onClick={() => renameCategory(category)}>✎</button>
                        <button className="icon-button danger" aria-label={`Delete ${category.name}`} onClick={() => deleteCategory(category)}>×</button>
                      </div>
                    ))}
                  </div>
                </section>

                <div className="bank-main">
                  <section className="card">
                    <div className="card-heading"><div><h2>{editingQuestion ? "Edit question" : "Add a question"}</h2><p>Choose an answer and add an explanation if useful.</p></div>
                      <select value={selectedCategory} onChange={(event) => setSelectedCategory(event.target.value)} aria-label="Question category">
                        {summary.categories.map((category) => <option value={category.id} key={category.id}>{category.name}</option>)}
                      </select>
                    </div>
                    <form className="question-form" onSubmit={saveQuestion}>
                      <label>Question<textarea value={questionForm.question} onChange={(event) => setQuestionForm({ ...questionForm, question: event.target.value })} rows={3} required /></label>
                      <div className="option-fields">
                        {(["a", "b", "c", "d"] as const).map((letter) => (
                          <label key={letter}>Option {letter.toUpperCase()}<input value={questionForm[`option_${letter}`]} onChange={(event) => setQuestionForm({ ...questionForm, [`option_${letter}`]: event.target.value })} required /></label>
                        ))}
                      </div>
                      <div className="form-row">
                        <label>Correct option<select value={questionForm.correct_option} onChange={(event) => setQuestionForm({ ...questionForm, correct_option: event.target.value })}>{["A", "B", "C", "D"].map((item) => <option key={item}>{item}</option>)}</select></label>
                        <label className="grow">Explanation<input value={questionForm.explanation} onChange={(event) => setQuestionForm({ ...questionForm, explanation: event.target.value })} placeholder="Optional" /></label>
                      </div>
                      <div className="form-actions"><button className="button button-primary" disabled={busy || !selectedCategory}>{editingQuestion ? "Save changes" : "Add question"}</button>{editingQuestion && <button type="button" className="button button-quiet" onClick={() => { setEditingQuestion(null); setQuestionForm(emptyQuestion); }}>Cancel</button>}</div>
                    </form>
                  </section>

                  <section className="card import-card">
                    <div className="card-heading"><div><h2>Bulk import questions</h2><p>Upload a UTF-8 CSV using the provided column names.</p></div><a className="text-button" href="/questions-template.csv" download>Download template ↓</a></div>
                    <div className="import-controls"><input type="file" accept=".csv,text/csv" onChange={(event: ChangeEvent<HTMLInputElement>) => { setImportFile(event.target.files?.[0] ?? null); setImportPreview(null); setInvalidImportPage(0); }} /><button className="button button-outline" disabled={!importFile || busy} onClick={previewCsv}>Preview CSV</button></div>
                    <small className="helper-text">Up to 25,000 rows per CSV ({MAX_IMPORT_FILE_SIZE_MB} MB maximum). Columns: question, option_a, option_b, option_c, option_d, correct_option, explanation</small>
                    {importPreview && <div className="import-preview">
                      <div className="preview-summary" aria-live="polite">
                        <strong>{importPreview.filename}</strong>
                        <span>Target: {importPreview.categoryName}</span>
                        <span className="import-valid-count">{importPreview.validRows.length} valid</span>
                        <span className="import-invalid-count">{importPreview.errors.length} need correction</span>
                        {importPreview.removedRows > 0 && <span>{importPreview.removedRows} rejected</span>}
                      </div>
                      {importPreview.validRows.length > 0 && (
                        <details className="import-valid-section" open>
                          <summary>Valid questions ready to import ({importPreview.validRows.length})</summary>
                          <div className="import-valid-list">
                            {importPreview.validRows.slice(0, 50).map(({ row, data }) => (
                              <article className="import-valid-row" key={row}>
                                <span>Row {row}</span>
                                <div><strong>{data.question}</strong><small>A: {data.option_a} · B: {data.option_b} · C: {data.option_c} · D: {data.option_d}</small></div>
                                <b>Answer {data.correct_option}</b>
                              </article>
                            ))}
                            {importPreview.validRows.length > 50 && (
                              <p className="import-list-note">Showing the first 50 of {importPreview.validRows.length}; all valid questions will be imported.</p>
                            )}
                          </div>
                        </details>
                      )}
                      {importPreview.errors.length > 0 && (
                        <section className="import-invalid-section">
                          <div className="import-invalid-heading">
                            <div><h3>Rows needing correction</h3><p>Edit the fields, then validate each row to add it to the valid list—or reject it from this import.</p></div>
                            <div className="import-invalid-actions">
                              <strong>{importPreview.errors.length} rows</strong>
                              <button type="button" className="button button-quiet import-remove-row" disabled={busy} onClick={rejectAllInvalidImportRows}>Reject all invalid</button>
                            </div>
                          </div>
                          {importPreview.errors
                            .slice(invalidImportPage * 20, invalidImportPage * 20 + 20)
                            .map((error) => (
                              <article className="import-invalid-row" key={error.row}>
                                <div className="import-invalid-row-heading">
                                  <strong>CSV row {error.row}</strong>
                                  <p>{error.message}</p>
                                </div>
                                <label className="import-edit-question">Question<textarea rows={2} disabled={busy} value={error.data.question} onChange={(event) => updateInvalidImportRow(error.row, "question", event.target.value)} /></label>
                                <div className="import-edit-grid">
                                  <label>Option A<input disabled={busy} value={error.data.option_a} onChange={(event) => updateInvalidImportRow(error.row, "option_a", event.target.value)} /></label>
                                  <label>Option B<input disabled={busy} value={error.data.option_b} onChange={(event) => updateInvalidImportRow(error.row, "option_b", event.target.value)} /></label>
                                  <label>Option C<input disabled={busy} value={error.data.option_c} onChange={(event) => updateInvalidImportRow(error.row, "option_c", event.target.value)} /></label>
                                  <label>Option D<input disabled={busy} value={error.data.option_d} onChange={(event) => updateInvalidImportRow(error.row, "option_d", event.target.value)} /></label>
                                  <label>Correct option<select disabled={busy} value={error.data.correct_option} onChange={(event) => updateInvalidImportRow(error.row, "correct_option", event.target.value)}><option value="">Choose answer</option>{["A", "B", "C", "D"].map((option) => <option key={option} value={option}>{option}</option>)}</select></label>
                                  <label>Explanation (optional)<textarea disabled={busy} rows={2} value={error.data.explanation} onChange={(event) => updateInvalidImportRow(error.row, "explanation", event.target.value)} /></label>
                                </div>
                                <div className="form-actions import-row-actions">
                                  <button type="button" className="button button-primary" disabled={busy} onClick={() => validateInvalidImportRow(error.row)}>Validate and add to valid</button>
                                  <button type="button" className="button button-quiet import-remove-row" disabled={busy} onClick={() => removeInvalidImportRow(error.row)}>Remove row</button>
                                </div>
                              </article>
                            ))}
                          {importPreview.errors.length > 20 && (
                            <div className="import-pagination">
                              <span>Showing {invalidImportPage * 20 + 1}–{Math.min((invalidImportPage + 1) * 20, importPreview.errors.length)} of {importPreview.errors.length}</span>
                              <div>
                                <button type="button" className="button button-outline button-small" disabled={invalidImportPage === 0} onClick={() => setInvalidImportPage((current) => Math.max(0, current - 1))}>Previous</button>
                                <button type="button" className="button button-outline button-small" disabled={(invalidImportPage + 1) * 20 >= importPreview.errors.length} onClick={() => setInvalidImportPage((current) => current + 1)}>Next</button>
                              </div>
                            </div>
                          )}
                        </section>
                      )}
                      <div className="form-actions import-commit-actions"><button className="button button-primary" disabled={!importPreview.validRows.length || busy} onClick={commitCsv}>Import {importPreview.validRows.length} valid questions</button><button className="button button-quiet" disabled={busy} onClick={() => { setImportPreview(null); setInvalidImportPage(0); }}>Cancel preview</button></div>
                    </div>}
                  </section>

                  <section className="card question-list-card">
                    <div className="card-heading"><div><h2>Questions</h2><p>{questions.length} in {summary.categories.find((category) => String(category.id) === selectedCategory)?.name ?? "selected category"}</p></div></div>
                    <div className="question-list">
                      {questions.map((question, index) => (
                        <article className="question-row" key={question.id}>
                          <span className="question-index">{questions.length - index}</span><div className="question-row-content"><strong>{question.question}</strong><small>A. {question.option_a}　 B. {question.option_b}　 C. {question.option_c}　 D. {question.option_d}</small><small className="answer-key">Answer: {question.correct_option}{question.explanation ? ` · ${question.explanation}` : ""}</small></div>
                          <div className="row-actions"><button className="text-button" onClick={() => { setEditingQuestion(question.id); setQuestionForm({ question: question.question, option_a: question.option_a, option_b: question.option_b, option_c: question.option_c, option_d: question.option_d, correct_option: question.correct_option, explanation: question.explanation }); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Edit</button><button className="text-button danger-text" onClick={() => deleteQuestion(question)}>Delete</button></div>
                        </article>
                      ))}
                      {!questions.length && <div className="empty-state">No questions in this category yet. Add one above or import a CSV.</div>}
                    </div>
                  </section>
                </div>
              </div>
            </>
          )}

          {activePage === "Exams" && (
            <>
              <div className="page-heading"><div><span className="eyebrow">CONFIGURATION</span><h1>Exams</h1><p>Create a timed practice test with one or more question sections.</p></div></div>
              <section className="card exam-builder">
                <div className="card-heading"><div><h2>{editingExamId ? "Edit exam" : "Create a new exam"}</h2><p>{editingExamId ? "Changes are unavailable after an attempt has started." : "Saving publishes the exam immediately for local practice."}</p></div></div>
                <form onSubmit={createExam}>
                  <div className="form-grid">
                    <label>Exam name<input value={examName} onChange={(event) => setExamName(event.target.value)} placeholder="e.g. IBPS Clerk Mock Test 01" required minLength={3} /></label>
                    <label>Timing mode<select value={timingMode} onChange={(event) => setTimingMode(event.target.value as "total" | "section")}><option value="total">Total exam time</option><option value="section">Section-wise time</option></select></label>
                    {timingMode === "total" && <label>Exam duration (minutes)<input type="number" min="1" value={totalDuration} onChange={(event) => setTotalDuration(event.target.value)} required /></label>}
                    <label className="span-all">Instructions<textarea rows={2} value={instructions} onChange={(event) => setInstructions(event.target.value)} placeholder="Optional instructions shown before the exam" /></label>
                  </div>
                  <div className="section-builder-heading"><div><h3>Sections</h3><p>Choose a category and how many questions to draw from it.</p></div><button type="button" className="button button-outline button-small" onClick={() => setSections((current) => [...current, { name: `Section ${current.length + 1}`, category_id: String(summary.categories[0]?.id ?? ""), question_count: "10", positive_marks: "1", negative_marks: "0.25", duration_minutes: "30" }])}>＋ Add section</button></div>
                  <div className="section-edit-list">
                    {sections.map((section, index) => (
                      <div className="section-edit-row" key={index}>
                        <div className="section-number">{String(index + 1).padStart(2, "0")}</div>
                        <label>Section name<input value={section.name} onChange={(event) => updateSection(index, { name: event.target.value })} required /></label>
                        <label>Question category<select value={section.category_id} onChange={(event) => updateSection(index, { category_id: event.target.value })} required>{summary.categories.map((category) => <option key={category.id} value={category.id}>{category.name} ({category.question_count})</option>)}</select></label>
                        <label>Questions<input type="number" min="1" value={section.question_count} onChange={(event) => updateSection(index, { question_count: event.target.value })} required /></label>
                        <label>+ Marks<input type="number" min="0" step="0.25" value={section.positive_marks} onChange={(event) => updateSection(index, { positive_marks: event.target.value })} required /></label>
                        <label>− Marks<input type="number" min="0" step="0.25" value={section.negative_marks} onChange={(event) => updateSection(index, { negative_marks: event.target.value })} required /></label>
                        {timingMode === "section" && <label>Minutes<input type="number" min="1" value={section.duration_minutes} onChange={(event) => updateSection(index, { duration_minutes: event.target.value })} required /></label>}
                        {sections.length > 1 && <button type="button" className="icon-button danger remove-section" onClick={() => setSections((current) => current.filter((_, sectionIndex) => sectionIndex !== index))} aria-label="Remove section">×</button>}
                      </div>
                    ))}
                  </div>
                  <div className="form-actions builder-actions">{editingExamId && <button type="button" className="button button-quiet" onClick={cancelExamEdit}>Cancel edit</button>}<button className="button button-primary" disabled={busy || !summary.categories.length}>{editingExamId ? "Save changes" : "Publish exam"}</button></div>
                </form>
              </section>
              <section className="card exam-list-card">
                <div className="card-heading"><div><h2>Configured exams</h2><p>{summary.exams.length} exams</p></div></div>
                <div className="table-scroll"><table><thead><tr><th>Exam</th><th>Sections</th><th>Questions</th><th>Timing</th><th>Status</th><th></th></tr></thead><tbody>
                  {summary.exams.map((exam) => <tr key={exam.id}><td><strong>{exam.name}</strong></td><td>{exam.section_count}</td><td>{exam.question_count}</td><td>{exam.timing_mode === "total" ? `${exam.duration_minutes} min total` : "Section-wise"}</td><td><span className="status-pill">{exam.status}</span></td><td><div className="row-actions"><button className="text-button" onClick={() => editExam(exam)}>Edit</button><button className="text-button danger-text" onClick={() => deleteExam(exam)}>Delete</button></div></td></tr>)}
                  {!summary.exams.length && <tr><td colSpan={6}>No exams configured yet.</td></tr>}
                </tbody></table></div>
              </section>
            </>
          )}

          {activePage === "Take Exam" && (
            <>
              <div className="page-heading"><div><span className="eyebrow">PRACTICE MODE</span><h1>Available exams</h1><p>Start a published exam. Your attempt will be saved on this device.</p></div></div>
              <div className="available-exams">
                {summary.exams.filter((exam) => exam.status === "published").map((exam) => (
                  <article className="available-exam-card" key={exam.id}>
                    <span className="available-exam-icon">▣</span><div className="available-exam-info"><span className="eyebrow">PRACTICE EXAM</span><h2>{exam.name}</h2><p>{exam.question_count} questions <i>·</i> {exam.section_count} sections <i>·</i> {exam.timing_mode === "total" ? `${exam.duration_minutes} minutes` : "Section timed"}</p></div><button className="button button-primary" onClick={() => startExam(exam)} disabled={busy}>Start exam →</button>
                </article>
                ))}
                {!summary.exams.some((exam) => exam.status === "published") && <div className="card empty-state">No published exams are available. Create one in the Exams section.</div>}
              </div>
            </>
          )}

          {activePage === "Results" && (
            <>
              <div className="page-heading"><div><span className="eyebrow">PERFORMANCE</span><h1>Exam results</h1><p>Scores from completed practice attempts.</p></div></div>
              <section className="card"><ResultTable results={results} onDelete={deleteResult} /></section>
            </>
          )}

          {activePage === "Database" && (
            <>
              <div className="page-heading">
                <div>
                  <span className="eyebrow">ADMINISTRATION</span>
                  <h1>Database &amp; storage</h1>
                  <p>Review local data, remove unwanted records, and reclaim disk space.</p>
                </div>
                <button className="button button-outline" onClick={() => runAction(async () => { await reload(); await refreshDatabaseOverview(); })} disabled={busy}>
                  Refresh data
                </button>
              </div>
              {databaseOverview ? (
                <>
                  <div className="stat-grid database-stats">
                    <div className="stat-card"><span className="stat-icon icon-violet">▦</span><div><small>ON-DISK STORAGE</small><strong>{formatBytes(databaseOverview.storage.totalBytes)}</strong><span>Database, WAL and shared memory</span></div></div>
                    <div className="stat-card"><span className="stat-icon icon-blue">▤</span><div><small>QUESTION BANK</small><strong>{databaseOverview.counts.questions.toLocaleString()}</strong><span>Across {databaseOverview.counts.categories} categories</span></div></div>
                    <div className="stat-card"><span className="stat-icon icon-green">▣</span><div><small>EXAMS</small><strong>{databaseOverview.counts.exams}</strong><span>{databaseOverview.counts.sections} configured sections</span></div></div>
                    <div className="stat-card"><span className="stat-icon icon-amber">▥</span><div><small>ATTEMPTS / RESULTS</small><strong>{databaseOverview.counts.attempts}</strong><span>{databaseOverview.counts.results} saved results</span></div></div>
                  </div>

                  <section className="card storage-card">
                    <div className="card-heading">
                      <div><h2>Storage maintenance</h2><p>Permanent deletes remove records immediately. Compacting rebuilds the SQLite file to reclaim unused pages.</p></div>
                      <button className="button button-primary" onClick={compactDatabase} disabled={busy}>Optimize database</button>
                    </div>
                    <div className="storage-details">
                      <div><span>Database file</span><strong>{formatBytes(databaseOverview.storage.databaseBytes)}</strong></div>
                      <div><span>Write-ahead log</span><strong>{formatBytes(databaseOverview.storage.walBytes)}</strong></div>
                      <div><span>Reusable space</span><strong>{formatBytes(databaseOverview.storage.freeBytes)}</strong></div>
                      <div><span>Database pages</span><strong>{databaseOverview.storage.pageCount.toLocaleString()}</strong></div>
                    </div>
                  </section>

                  <div className="dashboard-grid database-grid">
                    <section className="card">
                      <div className="card-heading"><div><h2>Question banks</h2><p>Open a bank to add, edit, import, or permanently delete questions.</p></div><button className="text-button" onClick={() => setActivePage("Question Bank")}>Manage →</button></div>
                      <div className="database-row-list">
                        {databaseOverview.questionBanks.map((bank) => (
                          <div className="database-row" key={bank.id}>
                            <span className="category-symbol">{bank.name.slice(0, 1)}</span>
                            <strong>{bank.name}</strong>
                            <span>{bank.questionCount.toLocaleString()} questions</span>
                            <button className="text-button" onClick={() => { setSelectedCategory(String(bank.id)); setActivePage("Question Bank"); }}>Open</button>
                          </div>
                        ))}
                      </div>
                    </section>
                    <section className="card">
                      <div className="card-heading"><div><h2>Database records</h2><p>Use the relevant page to manage application data.</p></div></div>
                      <div className="database-record-list">
                        <div><span>Categories</span><strong>{databaseOverview.counts.categories}</strong><button className="text-button" onClick={() => setActivePage("Question Bank")}>Manage</button></div>
                        <div><span>Exams / sections</span><strong>{databaseOverview.counts.exams} / {databaseOverview.counts.sections}</strong><button className="text-button" onClick={() => setActivePage("Exams")}>Manage</button></div>
                        <div><span>Active / completed attempts</span><strong>{databaseOverview.counts.activeAttempts} / {databaseOverview.counts.submittedAttempts}</strong><button className="text-button" onClick={() => setActivePage("Results")}>Manage</button></div>
                        <div><span>Question snapshots / saved answers</span><strong>{databaseOverview.counts.questionSnapshots} / {databaseOverview.counts.savedAnswers}</strong></div>
                        <div><span>Attempt sections / section results</span><strong>{databaseOverview.counts.attemptSections} / {databaseOverview.counts.sectionResults}</strong></div>
                        <div><span>Results</span><strong>{databaseOverview.counts.results}</strong><button className="text-button" onClick={() => setActivePage("Results")}>Manage</button></div>
                        <div><span>Question import logs</span><strong>{databaseOverview.counts.importHistory}</strong><span className="record-note">Deleting logs does not delete imported questions.</span></div>
                        <div><span>Question-selection history</span><strong>{databaseOverview.counts.questionHistory}</strong><span className="record-note">Used to reduce question repetition.</span></div>
                      </div>
                    </section>
                  </div>

                  <section className="card database-section">
                    <div className="card-heading">
                      <div><h2>Active attempts</h2><p>{databaseOverview.counts.activeAttempts} active in total; showing up to 50 latest. Deleting an attempt permanently removes its saved answers.</p></div>
                      <button className="button button-outline button-small danger-button" onClick={clearActiveAttempts} disabled={busy || !databaseOverview.counts.activeAttempts}>Clear all active</button>
                    </div>
                    <div className="table-scroll">
                      <table>
                        <thead><tr><th>Exam</th><th>Started</th><th>Deadline</th><th></th></tr></thead>
                        <tbody>
                          {databaseOverview.activeAttempts.map((attemptRow) => (
                            <tr key={attemptRow.id}>
                              <td><strong>{attemptRow.exam_name}</strong></td>
                              <td>{formatDate(attemptRow.started_at)}</td>
                              <td>{attemptRow.deadline_at ? formatDate(attemptRow.deadline_at) : "—"}</td>
                              <td><button className="text-button danger-text" onClick={() => deleteAttempt(attemptRow)} disabled={busy}>Delete attempt</button></td>
                            </tr>
                          ))}
                          {!databaseOverview.activeAttempts.length && <tr><td className="table-empty" colSpan={4}>No active attempts.</td></tr>}
                        </tbody>
                      </table>
                    </div>
                  </section>

                  <section className="card database-section">
                    <div className="card-heading">
                      <div><h2>Question import history</h2><p>{databaseOverview.counts.importHistory} records total; showing up to 50 latest. Removing a log keeps the questions.</p></div>
                      <button className="button button-outline button-small danger-button" onClick={clearImportHistory} disabled={busy || !databaseOverview.counts.importHistory}>Clear history</button>
                    </div>
                    <div className="table-scroll">
                      <table>
                        <thead><tr><th>File</th><th>Category</th><th>Imported</th><th>Rejected</th><th>Date</th><th></th></tr></thead>
                        <tbody>
                          {databaseOverview.imports.map((importRecord) => (
                            <tr key={importRecord.id}>
                              <td><strong>{importRecord.filename}</strong></td>
                              <td>{importRecord.category_name}</td>
                              <td>{importRecord.imported_rows} / {importRecord.total_rows}</td>
                              <td>{importRecord.rejected_rows}</td>
                              <td>{new Date(importRecord.created_at).toLocaleString()}</td>
                              <td><button className="text-button danger-text" onClick={() => deleteImportRecord(importRecord.id)} disabled={busy}>Delete log</button></td>
                            </tr>
                          ))}
                          {!databaseOverview.imports.length && <tr><td className="table-empty" colSpan={6}>No import history.</td></tr>}
                        </tbody>
                      </table>
                    </div>
                  </section>

                  <section className="card cleanup-card">
                    <div>
                      <h2>Question-selection history</h2>
                      <p>{databaseOverview.counts.questionHistory.toLocaleString()} records track how often questions have been shown. Clearing this resets question-repetition preferences but does not delete questions, exams, attempts, or results.</p>
                    </div>
                    <button className="button button-outline danger-button" onClick={clearQuestionHistory} disabled={busy || !databaseOverview.counts.questionHistory}>Clear selection history</button>
                  </section>
                </>
              ) : (
                <section className="card empty-state">Loading database details…</section>
              )}
            </>
          )}
        </div>
      </div>
    </main>
  );
}

function ResultTable({
  results,
  onDelete,
}: {
  results: ResultRow[];
  onDelete?: (result: ResultRow) => void;
}) {
  return (
    <div className="table-scroll">
      <table>
        <thead><tr><th>Exam</th><th>Completed</th><th>Correct</th><th>Wrong</th><th>Unanswered</th><th>Score</th>{onDelete && <th>Action</th>}</tr></thead>
        <tbody>
          {results.map((result) => (
            <tr key={result.id}><td><strong>{result.exam_name}</strong></td><td>{formatDate(result.completed_at)}</td><td>{result.correct}</td><td>{result.wrong}</td><td>{result.unanswered}</td><td><strong>{Number(result.score).toFixed(2)}</strong></td>{onDelete && <td><button className="text-button danger-text" onClick={() => onDelete(result)}>Delete</button></td>}</tr>
          ))}
          {!results.length && <tr><td className="table-empty" colSpan={onDelete ? 7 : 6}>No exam results yet.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}
