# ExamDesk — Local Exam Practice Portal

A locally run IBPS-style practice exam portal built with **Next.js, TypeScript, SQLite, and `better-sqlite3`**. The admin manages categories, questions, CSV imports, and exams. Users take timed exams and see automatic results.

## Run locally

Requirements: Node.js 18.18 or newer and npm.

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). The app creates `data/exam-portal.sqlite` and seeds Aptitude, Reasoning, Technical, English, Computer, and General Awareness categories on first use.

For a production-mode local run:

```bash
npm run build
npm start
```

The database file is local application data. Stop the app before copying it for a backup.

## Deploying on Render

Use `npm ci && npm run build` as the build command and `npm start` as the start command. The production server listens on `0.0.0.0`; Next.js uses Render's assigned `PORT` automatically.

The app uses SQLite, which has no database port. To keep data across deployments, attach a persistent disk mounted at `/var/data` and set `EXAM_PORTAL_DB_PATH` to `/var/data/exam-portal.sqlite`. Without a persistent disk, the database may be lost when the service is redeployed. The portal has no login, so do not expose it publicly without adding access protection.

## Using the portal

1. **Question Bank:** select or create a category, then add, edit, or delete questions. Each category has its own SQLite question table.
2. **Bulk import:** download `public/questions-template.csv`, fill in up to 25,000 rows (50 MB maximum), choose the category, preview validation results, then import valid rows. Excel workbooks should be saved as CSV first.
3. **Exams:** configure a total-time or section-time exam. Add sections with category, question count, marks, and section duration when applicable. Exams publish when created.
4. **Take Exam:** start an exam, answer and review questions in the exam screen, and submit. Active attempts and answers persist across refreshes.
5. **Results:** review total and section scores, then see correct answers and explanations.

CSV columns:

```csv
question,option_a,option_b,option_c,option_d,correct_option,explanation
```

The first row must contain those headers. All question and option cells are required; explanation may be blank. Correct option must be A, B, C, or D. Duplicate question text within the category is rejected.

## Local implementation notes

- The application has no login and is intended for use on the local machine only.
- Category/question and exam/result data are stored in one SQLite database file.
- Timers and scoring are validated by server-side route handlers.
- Database tables are initialized automatically; database files are excluded from source control.
- `npm run typecheck` checks TypeScript; `npm run build` verifies the production build.

## Planned scope limits

The first version does not include online hosting, authentication, proctoring, analytics, or `.xlsx` import.
