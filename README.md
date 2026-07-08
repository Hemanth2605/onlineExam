# Online Exam

An online exam application where an admin creates multiple-choice questions and students take the exam and get an instant score.

**Stack:** React + Vite + TypeScript · Supabase (database, auth, scoring) · Cloudflare Pages (hosting)

## How it works

- `/` — students enter their name, answer the questions, and submit to see their score.
- `/admin` — admin signs in (Supabase auth) and adds/deletes questions with options.
- Correct answers never reach the browser: students read questions through the `exam_questions` view (which excludes the answer key), and scoring happens server-side in the `submit_exam` Postgres function.

## Setup

### 1. Supabase

1. Create a project at [supabase.com](https://supabase.com).
2. Open **SQL Editor** and run the contents of [`supabase/schema.sql`](supabase/schema.sql). This creates the tables, security policies, scoring function, and a few sample questions.
3. Create the admin user: **Authentication → Users → Add user** (email + password, check "Auto Confirm User").

### 2. Local development

```bash
npm install
cp .env.example .env   # then fill in your Supabase URL and anon key
npm run dev
```

The Supabase URL and anon key are under **Project Settings → API** in the Supabase dashboard.

### 3. Deploy to Cloudflare Pages

Option A — CLI:

```bash
npx wrangler login
npm run deploy
```

Option B — Git integration: push this repo to GitHub, then in the Cloudflare dashboard create a Pages project from the repo with build command `npm run build` and output directory `dist`.

Either way, set the environment variables `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in the Pages project settings (they are baked in at build time).

`public/_redirects` makes Cloudflare serve `index.html` for all routes so client-side routing works.

## Project structure

```
src/
  lib/supabase.ts      Supabase client (reads env vars)
  types/index.ts       Shared TypeScript types
  pages/
    ExamPage.tsx       Student exam form (/)
    ResultPage.tsx     Score display (/result)
    AdminPage.tsx      Admin login + question management (/admin)
supabase/
  schema.sql           Database schema, RLS policies, scoring function
```
