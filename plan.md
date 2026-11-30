# Local Exam Practice Portal — Brief Plan

## Goal

Build a simple exam practice website that runs on one computer. An admin can create question categories (each category gets its own database table), add and manage questions, and configure exams. Users can take exams and see automatically calculated results.

## Simple technology stack

- **Next.js (App Router) + TypeScript** — pages, UI, and server-side API handlers in one application.
- **SQLite** — one local database file; no separate database service to install.
- **`better-sqlite3`** — direct SQLite access and transactions from server-only code.
- **CSV parser** — parse bulk question files reliably.

Run the app on `localhost` using Node.js LTS and documented npm commands. No login or internet access is needed for local use. Do not add a separate Flask/Python backend or database server.

## Main parts

### 1. Admin

- Dashboard with question and exam totals.
- Add, rename, and delete question categories.
- Creating a category creates its own SQLite question table; deleting a category removes its table after a confirmation.
- Add, view, edit, and delete questions in each category.
- Import questions from CSV and show invalid rows before saving.
- Create, edit, publish, and delete exams.
- Configure sections, question category, question count, positive/negative marks, timing mode, and section navigation.
- View and permanently delete results; deleting a result also removes its saved attempt data.
- Manage active attempts and remove import logs or question-selection history from the Database page.
- Review SQLite file/WAL usage and compact the database to reclaim unused disk space.

### 2. Exam taker

- Browse published exams and start an attempt.
- Answer questions with next/previous, section navigation, question palette, mark for review, and clear response.
- See answered/unanswered status and a countdown timer.
- Refresh and resume an active attempt with the same questions and saved answers.
- Submit an exam or have it submit automatically on timeout.
- View total and section results, then review answers and explanations.

### IBPS-style exam screen

Use a familiar online-test layout, implemented as a responsive Next.js page:

- **Top bar:** exam name, candidate name, current section, and a prominent countdown.
- **Section strip:** clickable section tabs with clear active-section styling.
- **Main area:** question number and text on the left; radio-button options below; question palette on the right.
- **Question palette:** numbered buttons with distinct states for not visited, not answered, answered, marked for review, and answered + marked for review. Include a visible legend; do not rely on color alone.
- **Action row:** “Mark for Review & Next”, “Clear Response”, “Previous”, and “Save & Next”.
- **Exam footer:** answered/unanswered counts and “Submit Test”. Ask for confirmation and show a count summary before final submission.
- **Instructions/start page:** show exam duration, section timing, question count, marks, and navigation rules before the attempt begins.
- **Visual treatment:** clean, compact exam-room layout with light and dark themes, readable high-contrast text, clear status colors, and responsive sizing. The theme toggle is available in the portal, exam, and result screens; the choice is saved locally and follows the operating-system preference until changed. Use an original generic practice-test design; no copied logos or branded assets.
- **Behavior:** save answers when changed, restore the same attempt after refresh, keep the timer visible, and automatically advance on section expiry. The server remains authoritative for timing and submission.

### 3. Exam engine

- Select questions randomly while favoring questions the user has seen less often and questions with lower overall use.
- Save the complete question list when an attempt starts so questions do not change on refresh.
- Prevent duplicate questions within an attempt.
- Calculate correct, wrong, unanswered, and score totals per section and overall.
- Use server timestamps for deadlines; the browser timer is only a display.

## Database and structures

Use one SQLite database file, `data/exam-portal.sqlite`. SQLite creates it on first run. Base tables are initialized by the app; each admin-created category also creates a question table.

### Main tables

| Table | Columns and purpose |
|---|---|
| `categories` | `id` integer primary key; `name` unique display name; `slug` unique restricted identifier used for its question table; `created_at`; `is_active`. |
| `exams` | `id`; `name`; `instructions`; `status` (`draft`/`published`); `timing_mode` (`total`/`section`); `duration_minutes` for total-time exams; `created_at`; `updated_at`. |
| `exam_sections` | `id`; `exam_id` foreign key; `position`; `name`; `category_id` foreign key; `question_count`; `positive_marks`; `negative_marks`; `duration_minutes` for section-time exams; `allow_navigation`. Section position is unique within an exam. |
| `exam_attempts` | `id`; `exam_id`; `status` (`in_progress`/`submitted`); `started_at`; `active_section_position`; `submitted_at`; `deadline_at` for total-time exams. The local app can use one default learner profile. |
| `attempt_sections` | `id`; `attempt_id`; section position/name and timing/mark settings copied at start; `started_at`; `deadline_at`; `finished_at`. Preserves section settings for this attempt. |
| `exam_questions` | `id`; `attempt_id`; `attempt_section_id`; position; source category/question ID; frozen question text, four options, correct option, and explanation. Unique question position per section/attempt. |
| `user_answers` | `exam_question_id` primary/foreign key; selected option (nullable); `mark_for_review`; `updated_at`. One saved response per assigned question. |
| `user_question_history` | `category_id`; source `question_id`; `times_seen`; `last_seen_at`. Composite key is category plus source question ID. |
| `results` | `id`; `attempt_id` unique; question/correct/wrong/unanswered totals; positive total; negative total; final score; `completed_at`. |
| `section_results` | `id`; `result_id`; section name and position; question/correct/wrong/unanswered totals; positive total; negative total; score. |
| `question_imports` | `id`; `category_id`; source filename; total/imported/rejected row counts; `created_at`; status. Detailed row errors are shown during preview and summarized in import history. |

Use foreign keys to keep related records consistent. Explicit admin deletion removes dependent records transactionally: deleting an exam removes its attempts/results, and deleting an attempt or result removes its saved answers and question snapshots. Attempts copy question content and answer keys into `exam_questions`, so edits to a bank question do not change a past or active attempt.

### Database management and storage

- The Database page summarizes categories, question counts, exams, attempts, results, import history, selection history, SQLite pages, free pages, and on-disk database/WAL size.
- Category/question, exam, and result records are managed through their relevant pages; active attempts and import-history entries can also be deleted from the Database page.
- Clearing import history does not remove imported questions. Clearing selection history resets repetition preferences but keeps questions and results.
- Deletions require confirmation and remove related rows in a transaction. SQLite may retain freed pages for reuse; the Optimize database action checkpoints the WAL and runs `VACUUM` to reclaim disk space.

### Per-category question table

Creating a category such as `aptitude` creates a table such as `questions_aptitude` with:

| Column | Type / rule |
|---|---|
| `id` | Integer primary key |
| `question` | Required text |
| `option_a`, `option_b`, `option_c`, `option_d` | Required text |
| `correct_option` | Required text; only `A`, `B`, `C`, or `D` |
| `explanation` | Text; empty by default |
| `fetched_count` | Integer; defaults to `0` |
| `last_fetched_at` | Nullable timestamp |
| `created_at` | Timestamp set when inserted |

`categories.slug` maps to the table name. Restrict slugs to lowercase letters, digits, and underscores; check the value against that rule before constructing a table name. Do not use the display name as SQL. If a category is referenced by exams or history, archive it rather than dropping its table.

## Bulk question import

Bulk import is a first-version requirement. Use **CSV** to avoid adding Excel libraries; users can save an Excel sheet as CSV before importing. Provide a downloadable example/template for the selected category.

### CSV columns

```csv
question,option_a,option_b,option_c,option_d,correct_option,explanation
```

`id`, `fetched_count`, `last_fetched_at`, and `created_at` are generated by the app and must not be supplied in the file. UTF-8 CSV is the supported format.

### Import workflow

1. Admin selects a category and chooses a CSV file.
2. The app parses and validates the whole file without writing questions.
3. Show import-ready questions and invalid rows with their line numbers and reasons. Let the admin edit and revalidate invalid rows or remove them; paginate large error lists.
4. On confirmation, insert valid rows in one database transaction and create a `question_imports` record.
5. Show the final inserted/rejected totals and keep the import summary in history.

### Validation and duplicate behavior

- Require all seven headers and non-empty question/options; `explanation` may be blank.
- Trim whitespace and require `correct_option` to be exactly A, B, C, or D after case normalization.
- Reject malformed rows and report their CSV line number; never silently shift columns or partially save a row.
- Detect repeated question text within the selected category/file (case-insensitive, whitespace-normalized); report duplicates instead of importing them.
- Import valid rows together only after explicit confirmation; a database failure rolls back the insert rather than leaving a partial import.
- Keep error messages actionable, for example: “Row 8: correct_option must be A, B, C, or D.”

## Timing and scoring rules

- **Total exam time:** one deadline applies across all sections.
- **Section-wise time:** each section has a deadline; expiry advances to the next section, and the final expiry submits the attempt.
- Score = `(correct × positive marks) − (wrong × negative marks)`. Unanswered questions earn zero.
- The server decides expiry and final score, not the browser.

## Local workflow

1. Install Node.js LTS and project dependencies with npm.
2. Start the Next.js app; it creates the SQLite database and required base tables automatically.
3. Open the local URL in a browser.
4. Create categories and questions, configure and publish an exam, then take it and review results.

Provide a small sample CSV and optional starter questions so the main flow can be tried immediately.

## Build order

1. Next.js app, SQLite setup, and local run instructions.
2. Category creation/deletion and question CRUD.
3. CSV import and validation.
4. Exam and section configuration.
5. Exam attempt, saved answers, navigation, and timers.
6. Scoring, results, answer review, and basic responsive styling.
7. Database overview, explicit cleanup controls, and SQLite compaction.
8. Test the complete admin-to-result and data-cleanup workflows.

## MVP checks

- Admin can create a category/table and add, edit, import, and delete its questions.
- Admin can publish exams with either timing mode and valid section settings.
- Attempt questions remain unchanged after refresh; answers are saved.
- Expired attempts submit and produce correct section and total scores.
- The app runs locally with the documented setup and without PostgreSQL, Docker, Python, or an internet connection during normal use.

## Deliberately not included

Cloud hosting, multi-user authentication, payments, proctoring, Excel `.xlsx` import, advanced analytics, and production security. This plan is for a simple local practice app; CSV is the import format for the first version.
