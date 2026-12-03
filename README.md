# ai-browser-agent

Browser agent that signs in to a web app, reads a table of records, finds data problems and
proposes fixes. It is **read-only by default**: nothing is written to the site until a person
approves each change. Every step is logged with a screenshot, and transient failures are retried.

![Proposed actions waiting for review](docs/screenshots/run-approval.png)

## Features

- **Read-only scan** of a paginated table behind a login form.
- **Rule checks** for 12 kinds of problems, plus optional analysis by a language model.
- **Approval page** with sign-in, where a reviewer approves, rejects or edits every change.
- **Execute** applies only approved changes, re-checks each value first and verifies the result.
- **Step log** with a screenshot for every attempt, retries with exponential backoff.
- **Durable workflow** (optional): scan, wait for review and execute as one Temporal workflow.
- **Model-based extraction** (optional): Stagehand cross-checks the table and takes over when
  selectors break.
- **File or Postgres** run storage.

## How it works

```
scan (read-only)                approval page                execute (write)
────────────────                ─────────────                ───────────────
login                           review findings              re-check current value
read all pages        ──►       approve / reject /   ──►     apply single change
rules + model analysis          edit each change             verify result
findings + proposals                                         log + screenshot
```

The demo site (`apps/demo-site`) is a small CRM with 20 seeded customers and deliberate data
problems: an empty name, an uppercase email, a typo in a status, a duplicate, a date in the
future, a negative amount and others. The agent treats it as an external site and never imports
its code.

![Demo site with seeded data problems](docs/screenshots/demo-site.png)

## Safety

Safety is enforced in code, not by convention:

- **Write gate.** Every request from the browser goes through a network guard. In read-only mode
  any `POST/PUT/PATCH/DELETE` is aborted, except the login form. In write mode a single path is
  opened only for the duration of one approved action.
- **Allowlist of actions.** Only `update_field` on known fields (`name`, `email`, `phone`,
  `status`, `amount`) can be proposed or executed. Model suggestions for other fields are dropped.
- **Human approval.** Execute processes only actions with the `approved` status. Each decision
  stores who made it and when.
- **Stale check.** Before writing, the current value is compared with the value seen during the
  scan. If the record changed, the action fails instead of overwriting.
- **Safe re-runs.** Executed actions are skipped, and a field that already has the target value is
  not written again.
- **No changes from model-read data.** If the table had to be read by the model, the run shows
  findings only, proposes nothing and is marked with a warning.

## Requirements

- Node.js 22.12+ (see `.nvmrc`) and npm 10
- Docker, only for Postgres or Temporal
- [Ollama](https://ollama.com) or another model server, only for model analysis and extraction

## Quick start

```bash
npm ci
npm run setup:browsers        # downloads Chromium for Playwright
cp .env.example .env
```

The approval page requires sign-in. Create a reviewer and a session secret, then put them in
`.env`:

```bash
npm run reviewer:hash -- 'your-password'
# REVIEWERS=alice:<printed hash>      several reviewers are separated by commas
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
# SESSION_SECRET=<printed value>
```

Start the demo site, the approval page and a scan in three terminals:

```bash
npm run demo                  # http://localhost:3000 (demo / demo)
npm run approval              # http://localhost:4000
npm run agent:scan
```

The scan prints a run id and a summary such as
`Records: 20, findings: 9, proposed actions: 2`.

## Review and execute

Open http://localhost:4000 and sign in. The list shows every run with its status and notes.

![List of runs](docs/screenshots/runs-list.png)

Open a run to see proposed actions and findings that need manual handling. Approve or reject each
action; the value can be edited before approval. Then apply the approved ones:

```bash
npm run agent:execute -- --run <runId>
```

Approved actions become `executed` or `failed`, rejected ones stay untouched.

![Run after execute](docs/screenshots/run-executed.png)

## Logs, screenshots and retries

Every step is retried up to `MAX_ATTEMPTS` times with exponential backoff. Login errors and stale
records are not retried. Each attempt is logged with its duration, details and a screenshot, and
the run page shows the full log:

![Step log with retries and screenshots](docs/screenshots/run-steps.png)

Run artifacts are stored in `runs/<runId>/`: `run.json`, `records.json`, `findings.json`,
`proposals.json` (with review decisions), `steps.jsonl` and `screenshots/`.

To see retries, start the demo site with random failures:

```bash
DEMO_FAILURE_RATE=0.3 npm run demo
```

## Checks

| Rule                   | Severity | Proposed fix         |
| ---------------------- | -------- | -------------------- |
| `empty_name`           | high     | –                    |
| `name_whitespace`      | low      | trim spaces          |
| `missing_email`        | high     | –                    |
| `invalid_email`        | medium   | –                    |
| `email_not_normalized` | low      | lowercase and trim   |
| `invalid_phone`        | medium   | –                    |
| `unknown_status`       | medium   | closest valid status |
| `invalid_date`         | medium   | –                    |
| `future_date`          | medium   | –                    |
| `invalid_amount`       | medium   | –                    |
| `negative_amount`      | high     | –                    |
| `duplicate`            | high     | –                    |

Findings without a safe automatic fix are shown for manual handling.

## Model analysis (optional)

A language model can look for problems the rules do not cover. The agent calls the
`/chat/completions` endpoint, so any compatible server works, including a local one. Example with
Ollama:

```bash
ollama pull qwen2.5:7b
```

```
LLM_API_KEY=local
LLM_MODEL=qwen2.5:7b
LLM_BASE_URL=http://localhost:11434/v1
```

Model findings are marked with the `model` source. Every item in the reply is validated: broken
items are skipped, findings that repeat rule results are dropped, and suggested fixes for fields
that cannot be edited are removed. If the model is not configured or fails, the scan continues
with rule results.

## Model-based extraction (optional)

With `STAGEHAND=true` and the model variables above, [Stagehand](https://github.com/browserbase/stagehand)
attaches to the same browser session, so the write gate still applies:

- **Cross-check.** On each page the model extracts the table separately and the agent compares it
  with what selectors read. Differences are logged as `mismatches` in the `read page` step.
- **Fallback.** If selectors stop working, for example after a redesign, the model reads the rows
  (`reader: model`). Model output can be inaccurate, so such a run proposes no changes:

![Run read by the model](docs/screenshots/model-warning.png)

To try the fallback, start the demo site without test ids:

```bash
DEMO_PLAIN_TABLE=true npm run demo
STAGEHAND=true npm run agent:scan
```

## Temporal workflow (optional)

The same steps can run as a durable workflow: scan, wait for review, then execute. The approval
page sends a signal when the last pending action is decided, so execute starts on its own. If
nobody reviews within `APPROVAL_TIMEOUT_HOURS`, only already approved actions are executed.

```bash
npm run temporal:up           # dev server, UI on http://localhost:8233
# TEMPORAL_ADDRESS=localhost:7233 in .env
npm run agent:worker          # terminal 1
npm run agent:start           # terminal 2: starts a workflow run-<runId>
```

![Workflow in Temporal UI](docs/screenshots/temporal-workflow.png)

Activities are retried up to 3 times, except for login errors and stale records.

## Run storage

Runs are stored in files under `RUNS_DIR` by default (`STORE=file`). To keep them in Postgres:

```bash
npm run db:up
# STORE=postgres and DATABASE_URL in .env
```

Tables are created on first use. Screenshots are always written to `RUNS_DIR`.

## Configuration

| Variable                 | Default                 | Description                                   |
| ------------------------ | ----------------------- | --------------------------------------------- |
| `DEMO_PORT`              | `3000`                  | Demo site port                                |
| `DEMO_USER`              | `demo`                  | Login used by the agent                       |
| `DEMO_PASSWORD`          | `demo`                  | Password used by the agent                    |
| `DEMO_FAILURE_RATE`      | `0`                     | Share of demo requests that return 503        |
| `DEMO_PLAIN_TABLE`       | `false`                 | Render the table without test ids             |
| `BASE_URL`               | `http://localhost:3000` | Site the agent works with                     |
| `RUNS_DIR`               | `./runs`                | Run artifacts and screenshots                 |
| `HEADLESS`               | `true`                  | Run the browser without a window              |
| `MAX_ATTEMPTS`           | `3`                     | Attempts per step                             |
| `BROWSER_PATH`           |                         | Custom Chromium executable                    |
| `APPROVAL_PORT`          | `4000`                  | Approval page port                            |
| `REVIEWERS`              |                         | `name:hash` pairs, separated by commas        |
| `SESSION_SECRET`         |                         | Signs session cookies, at least 16 characters |
| `LLM_API_KEY`            |                         | Model server key                              |
| `LLM_MODEL`              |                         | Model name                                    |
| `LLM_BASE_URL`           |                         | Model server URL ending with `/v1`            |
| `STAGEHAND`              | `false`                 | Enable model-based extraction                 |
| `STORE`                  | `file`                  | `file` or `postgres`                          |
| `DATABASE_URL`           |                         | Postgres connection string                    |
| `TEMPORAL_ADDRESS`       |                         | Temporal server, empty disables the workflow  |
| `TEMPORAL_NAMESPACE`     | `default`               | Temporal namespace                            |
| `TEMPORAL_TASK_QUEUE`    | `aba-agent`             | Task queue of the worker                      |
| `APPROVAL_TIMEOUT_HOURS` | `24`                    | How long the workflow waits for review        |

## Tests

```bash
npm test                      # unit tests
npm run test:e2e              # browser tests against the demo site
```

- **Unit tests** cover rules, retries, the write gate, model replies, Stagehand helpers, both
  stores, sign-in and the workflow (with the Temporal test server, downloaded on first run).
- **E2E tests** run the real demo site, approval page and CLI: the full scan, approve and execute
  cycle, writes blocked in read-only mode, sign-in and CSRF checks, and the model fallback with a
  mock model server.
- **CI** (GitHub Actions) runs typecheck, lint, formatting and unit tests with Postgres, then the
  e2e tests for both stores.

Store tests against Postgres run only when `DATABASE_URL` is set.

## Project structure

```
apps/
  demo-site/            demo CRM with seeded data problems (Express)
  agent/
    src/
      domain/           zod schemas and run stores (file, Postgres)
      browser/          Playwright session, write gate, demo site page, Stagehand
      analysis/         rule checks, model analysis, model client
      core/             retries, step log with screenshots, errors
      run/              scan and execute logic shared by the CLI and the workflow
      workflow/         Temporal workflow, activities, worker and client
      cli/              scan, execute, start workflow, password hash
      ui/               approval page and sign-in
    test/               unit tests
    e2e/                browser tests and a mock model server
infra/
  docker-compose.yml    Postgres and Temporal dev server
docs/
  screenshots/
```

## Scripts

| Command                  | Description                                |
| ------------------------ | ------------------------------------------ |
| `npm run demo`           | Start the demo site                        |
| `npm run approval`       | Start the approval page                    |
| `npm run agent:scan`     | Read-only scan, creates a new run          |
| `npm run agent:execute`  | Apply approved actions: `-- --run <runId>` |
| `npm run agent:worker`   | Start the Temporal worker                  |
| `npm run agent:start`    | Start a review workflow                    |
| `npm run reviewer:hash`  | Hash a reviewer password                   |
| `npm run setup:browsers` | Download Chromium for Playwright           |
| `npm run db:up`          | Start Postgres (Docker)                    |
| `npm run temporal:up`    | Start the Temporal dev server (Docker)     |
| `npm run infra:down`     | Stop Postgres and Temporal                 |
| `npm test`               | Unit tests                                 |
| `npm run test:e2e`       | E2E tests                                  |
| `npm run typecheck`      | TypeScript checks for all packages         |
| `npm run lint`           | ESLint                                     |
| `npm run format`         | Prettier                                   |

## Limitations

- The agent is built for the demo site: page navigation and the edit form use its markup.
- The Temporal dev server keeps history in memory, so workflows are lost when it restarts.
- Small local models are slow (tens of seconds per page) and may copy values inaccurately, which
  is why model-read data never leads to proposed changes.
