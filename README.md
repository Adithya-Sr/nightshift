# nightshift

Three agents that look after a repository overnight. The Scanner finds problems in the base branch and in open pull requests, the Fixer has Tirion fix them one at a time, and the Gatekeeper merges fixes only after a SonarQube Cloud quality gate passes. It opens [one pull request with fixes per pull request it checks](#pull-requests-with-fixes), not one per bug. High-risk findings skip all that and go straight to a human. The Scanner also has Tirion review the code. The results are in [one report on the base branch](#the-main-report) and [one for every pull request](#pull-request-reports).

They're [Omega](https://github.com/future-agi/omega) agents. Omega's scheduler starts each night, and the agents pass work on as Omega hand-offs. You can kill the crew at any point and start it again: it resumes from the last saved step.

## Run it

You need Node 22.18 or later, git, Tirion, a GitHub repository, and a SonarQube Cloud project that analyses its pull requests.

```sh
npm install
cp .env.example .env    # then fill it in
npm run night           # one night, now
npm start               # every night from here on
```

`git push` to the target repository must work without a password prompt, and git needs a `user.name` and `user.email` to commit with.

| Command | What it does |
|---|---|
| `npm start` | Stay running and start a night at `NIGHTLY_AT` (UTC) every day. [Restarts the crew](#the-supervisor) if it crashes |
| `npm run night` | Finish an interrupted night if there is one, otherwise run a full night now |
| `npm run scanner` | Only the Scanner, once, without handing over |
| `npm run fixer` | Only the Fixer, once, without handing over |
| `npm run gatekeeper` | Only the Gatekeeper: one poll of every pending gate |
| `npm run reports` | Only the pull request reports |
| `npm run status` | List the findings, the latest night's chain of agents, and the next night |
| `npm run requeue -- <finding-id> ...` | Send one or more `failed` or `needs_human` findings back to the Fixer |
| `npm run approve -- <finding-id>` | Merge the pull request of a high-risk fix that [waits for your approval](#approving-high-risk-fixes) |
| `npm run reject -- <finding-id> [reason]` | Turn it down. It becomes `needs_human` |
| `npm run refresh` | [Forget everything](#starting-afresh) the crew knows, to analyse a project afresh. Keeps reports and logs |
| `npm run demo:plug` | Kill the crew during a Tirion run and watch it [come back](#the-supervisor). Prints PASS or FAIL |
| `npm test` | Run the tests. The crash test takes several minutes. |

Only one crew runs at a time. While `npm start` is running, the other commands exit with a message, except `status`, `requeue`, `approve` and `reject`. The one-off commands exit with code 1 if a problem was left at the end, such as an API being unreachable.

There is no cron job, but `npm start` only works while its process and the computer are running. It restarts the crew after a crash by itself, but not itself or the computer. Use whatever keeps services alive on your system, such as systemd, pm2, or a Windows Task Scheduler task that runs at log-on. If it was down at `NIGHTLY_AT`, it runs that night as soon as it's back. If it missed several nights, it runs only the latest.

**Before the first unattended run**, know that each low-risk finding costs at least one Tirion run and that its fix is merged into `BASE_BRANCH` with nobody reviewing it. Check that the [triage rule](#triage) suits your repository. Run `npm run scanner` and `npm run status` first to see how much work is waiting. The Scanner also uses Tirion: up to `CODE_REVIEW_RUNS` runs per scan for the base branch, and one for each open pull request it hasn't reviewed yet, with no limit per night.

## Nights that last a set time

By default a night ends when no work is left. Set `NIGHT_HOURS=9` to keep the crew working for 9 hours:

1. The Scanner scans. The next scan starts `SCAN_INTERVAL_MINUTES` after this one ended.
2. The Fixer fixes what is ready. When the next scan is due it finishes the fix it's on and leaves the rest for after the scan.
3. The Gatekeeper polls the gates every `GATE_POLL_SECONDS`, even if none is pending. It hands over to the Fixer when there is something to fix, and to the Scanner when a scan is due.

Only the Gatekeeper ends such a night, once the hours have passed. A fix that is running then is finished first, so the night can end a little late. An agent run that fails outright also stops it, as in any other night.

The start time is stored, so a crew that is restarted continues the same night to the same end. If `NIGHTLY_AT` comes round while a night is still open, the next night starts after it. The code is in `src/shift.js`.

## How Omega runs a night

```
nightly schedule ─► durable run: scanner ─► durable run: fixer ◄─► durable run: gatekeeper
                              ▲  omega_handoff         omega_handoff         │
                              └────────── next scan, with NIGHT_HOURS ───────┘
```

| Part | Omega feature | Where |
|---|---|---|
| Nightly trigger | `runDueOmegaDurableTaskSchedules` decides whether a night is due. `DurableRunDueTaskScheduler` queues it once. This is the pattern of [recipe 41](https://github.com/future-agi/omega/tree/main/examples/cookbook/41-nightly-scheduled-agent), without its cron tick. | `src/night.js` |
| Main loop | `DurableRunWorker` claims and runs whatever is queued, as in [recipe 40](https://github.com/future-agi/omega/tree/main/examples/cookbook/40-background-job-queue). Each poll also checks the schedule. | `src/night.js` |
| Agents | Three `agent()` specs. Each lists its tools and the agents it may hand over to. | `src/agents/` |
| Hand-offs | An agent calls Omega's `omega_handoff` tool, which refuses any target the agent doesn't list. | `src/omega.js` |
| Record | Every run and hand-off is stored in `.nightshift/omega-runs.sqlite`. | |
| Memory | Lessons from failed gates, failed fixes and closed or rejected PRs go into Omega's `SqliteMemoryStore`, in `.nightshift/memory/lessons.sqlite`. They are recalled with its hybrid `search` for the next prompt on the same kind of problem. See [what the crew learns](#what-the-crew-learns). | `src/lessons.js` |
| Trace | Omega's `FileTraceSink` logs every event of a night, including each `memory.recalled` and `memory.written`. The [night's Omega report](#omegas-report-of-every-night) is built from it and the run records. | `src/omega-report.js` |

Two parts are this project's own code:

- **Starting the next agent.** An Omega 1.5.0 durable run records the hand-off its agent made, but doesn't act on it. `NightController` queues the next agent's run, once per hand-off. Omega can also route hand-offs by itself inside one process (`app.run`), but a crash there would lose the agent's place in the chain.
- **The model.** Omega agents need one, so `stepPlanner` in `src/omega.js` stands in for it. It runs the agent's tools in order and makes no AI calls. Merging code shouldn't depend on what a language model decides to do next.

## What the crew learns

When a fix goes wrong, the crew stores a one-line lesson in Omega's memory, and gives it to Tirion the next time it fixes the same kind of problem:

| When | The lesson |
|---|---|
| A fix fails the quality gate | The failed conditions, and how many new issues of which rules it brought |
| A fix fails | Its [short reason](#why-a-fix-failed) |
| A PR with fixes is closed without being merged | That it was closed |
| A person runs `npm run reject` | The reason they gave |

Each lesson has three scopes, kept as tags: `rule:<sonar rule key>`, `type:<finding type>` and `repo:<owner/name>`. Omega's own `workspace` scope holds the repository, so repositories never mix. A prompt gets up to 5 lessons for the finding's rule, or for its type when it has no rule, in a section "Lessons from earlier attempts on this kind of issue". A lesson of another rule is never given, even for the same type.

The text is cleaned before it's stored and again before it goes into a prompt, so that it can't break out of its block. Omega's write gate refuses a lesson that looks like a secret.

To see what was learned and used:

- The night's Omega report has a section "What the crew learned": the lessons recorded that night by rule, and the fixes that were given an earlier lesson.
- `runs/history/<finding-id>.log` names the lessons each Tirion run was given, as `used lessons: <id>, ...`.
- `omega-logs/timeline.log` has a `memory.recalled` event for every recall and a `memory.written` event for every new lesson.

The lessons survive restarts. Delete `.nightshift/memory/` to forget them. Omega's `FileMemoryStore` isn't used, because it locks its file with a symlink, which Windows refuses without Developer Mode.

## The agents

**Scanner** (`src/agents/scanner.js`) never changes code or branches. It has five sources of findings, and one failing doesn't stop the others:

- Open SonarQube Cloud issues of the types in `SONAR_ISSUE_TYPES`, stored as `cve`.
- SonarQube Cloud security hotspots that nobody has reviewed, stored as `hotspot`.
- Tirion's review of the whole base branch, stored as `code_bug`. Files go in batches of up to 25, one Tirion run each, and at most `CODE_REVIEW_RUNS` runs per scan. After that, only new and changed files are reviewed. Tirion gets the bugs it already reported in those files, so it can say which are still there.
- The test suite, run 5 times in a throwaway worktree of the base branch. Tests that both passed and failed are stored as `flaky_test`.
- A TCP port scan of `SCAN_TARGET_HOST`, compared with the last baseline. Newly opened ports and changed services are stored as `attack_surface`. The first scan of a host only saves the baseline, and prints what was open.

Then it checks every open pull request, writes the [reports](#pull-request-reports), and stores the bugs as findings that belong to that pull request. Its last step saves the new baseline and the last-run time. It hands over to the Fixer if there is anything to fix, or to the Gatekeeper if findings are only waiting for a gate or for your approval.

**Fixer** (`src/agents/fixer.js`) first settles anything left `in_progress`. Next it [triages](#triage) every `new` or `retry` finding. Then, for each one it may fix, flaky tests first, it:

1. saves `in_progress` and the attempt number
2. runs `TEST_SETUP_COMMAND` in a fresh worktree
3. runs `tirion --prompt` there for that one finding
4. [runs the tests](#checking-a-fix) on the result
5. commits it to the branch for that pull request, or for the base branch, and pushes it

If any of that fails, or Tirion changes nothing, the finding becomes `failed` with [a short reason](#why-a-fix-failed). A git or network error leaves it `in_progress`, and the next pass continues it. The Fixer then hands over to the Gatekeeper.

**Gatekeeper** (`src/agents/gatekeeper.js`) opens a PR for each branch of fixes and polls that PR's quality gate. The gate judges the whole branch, so its findings are merged or sent to you together:

- **Pass:** it merges the exact commit that passed, unless one of the findings is high risk. Then the PR [waits for your approval](#approving-high-risk-fixes).
- **Fail:** it saves the reason and sends one finding back to the Fixer to correct the branch. After `RETRY_LIMIT` failed gates all of them become `needs_human`, and the branch and PR are left alone.
- A PR that was closed, has merge conflicts or has someone else's commits also goes to `needs_human`.
- So does a PR into another PR's branch that SonarQube Cloud hasn't analysed when `GATE_WAIT_MINUTES` is over.

It hands back to the Fixer when a finding needs another attempt. Without `NIGHT_HOURS`, the night ends when nothing is open, or when nothing has moved for `GATE_WAIT_MINUTES`.

The PR opens before the gate passes because SonarQube Cloud's Free plan analyses only the main branch and PRs into it. A gate result counts only if it's for the commit the Fixer pushed, so an old result can't pass a new attempt.

## Checking a fix

The Fixer runs `TEST_COMMAND` on every fix before it's pushed. A failing test fails the fix, except when:

- the store holds it as an open `flaky_test` finding. Only the fix for that very test has to make it pass.
- it also failed on the commit the fix started from. The Fixer runs the tests there too, but only when something fails.

Every Tirion prompt lists the open flaky tests as well. Tirion still sometimes stops with an error because its last test run failed. The Fixer then checks the fix itself, and uses it if the tests above pass. If Tirion stopped because of another check, such as a type check, the fix fails.

If the tests can't run before the fix either, for example because the repository has none, the fix is pushed unchecked and the log says so. The code is in `src/verify.js`.

## Proof-of-exploit fixes

With `PROOF_TESTS=TRUE`, the default, a fix of a vulnerability or a bug, from SonarQube Cloud or from Tirion's review, has to prove the problem first:

1. Tirion's prompt asks for a regression test in the repository's own test style, whose name starts with `nightshift:`, that reproduces the problem. For a bug from Tirion's review it gets the "when it happens" scenario. Then it fixes the code.
2. The Fixer copies only the files with the new test onto the commit the fix started from, in a fresh worktree, and runs `TEST_COMMAND`. The `nightshift:` test has to fail there.
3. On the fix, the `nightshift:` test has to pass, and the other tests too, except [known flaky ones](#checking-a-fix).

The result is stored with the finding, as "reproduced on main: failed as expected; on the fix: passed". The PR's description and the reports show it as `reproduced ❌ -> fixed ✅ -> Sonar gate ✅`, or `Sonar gate pending` until the gate passes.

If no `nightshift:` test fails before the fix, or Tirion couldn't write one, nothing is pushed. The finding becomes `needs_human` with the note "couldn't reproduce: the finding may be wrong", and the night's summary lists it. A bug from Tirion's review is then marked "(unconfirmed)" in the reports. `npm run requeue -- <id>` tries again.

Some findings skip the proof, and the reports say why: those in GitHub Actions or repository settings (`.github/`), style sheets, dependency manifests, configuration files and documentation, and those that aren't in one file. Other kinds of finding, such as flaky tests, hotspots and code smells, get no proof. Neither does a correction after a failed gate, which keeps the proof of the fix it corrects.

The crew can't tell a test that reproduces the problem from one that only fails on the old code because it can't load there, for example because it imports a function the fix adds. Both count as a reproduction. The code is in `src/proof.js`.

## Cost and value

Every Tirion run, for a fix or a review, is stored in the `tirion_runs` table of `.nightshift/findings.sqlite` with the finding and attempt, or the pull request, it was for. Its model, input and output tokens and cost are read from the summary line Tirion prints at the end, such as `claude-opus-5-5, 220,174 input and 3,446 output tokens, $0.39`. A run without that line is stored as unknown, and totals that include one say "at least". Nothing is guessed. The time is measured by the crew.

The night's Omega report and `reports/main.md` have a section "Cost and value", for that night (in `main.md`, the latest night) and for all nights so far:

- Tirion's total cost, runs and minutes
- The cost per merged fix, with all its attempts
- The cost of attempts that failed, failed their gate or went to a person, and of code reviews
- **Estimates:** engineer hours saved, which is merged fixes times `HOURS_SAVED_PER_FIX` (1.5), their value at `ENGINEER_HOURLY_COST` (60) in `CURRENCY` (USD), and the value to cost ratio. These come from the settings, not from measurement, and the report says so. Tirion's costs are in US dollars, so the ratio is only given when `CURRENCY=USD`.

Each fix in a pull request's description shows what its Tirion runs cost. The code is in `src/usage.js` and `src/cost.js`.

## Why a fix failed

`reports/main.md`, the night's `summary.md`, Omega's report and `npm run status` show one short reason:

| Reason | What to do |
|---|---|
| `setup failed` | Run `TEST_SETUP_COMMAND` in a fresh clone and fix what it reports |
| `timed out after 15 min` | Raise `TIRION_TIMEOUT_MINUTES`, or fix the problem yourself |
| `network denied: <command>` | Do it in `TEST_SETUP_COMMAND`, or add the host to `TIRION_ALLOW_NETWORK` if the command names one |
| `test failed: <name>` | The fix broke this test |
| `proof failed: <why>` | The `nightshift:` test didn't pass on the fix |
| `check failed: <command>` | Tirion couldn't get this command to pass |
| `no change made: <explanation>` | Read the explanation. The problem may not be real |
| `Tirion wasn't allowed to edit files` | Set `TIRION_ACCESS=workspace` |
| `Tirion stopped: <error>` | For example, the model provider's quota is used up |

What Tirion and the tests printed is in `runs/history/<finding-id>.log`, indented below the line of the failure. The code is in `src/failure.js`.

## Pull requests with fixes

| Bugs in | Pull request with the fixes | Merges into |
|---|---|---|
| An open pull request, such as #5 | One for all of them, named "Fix 3 problems in PR #5" | The branch of #5, so #5 stays the one to merge |
| The base branch | One for all of them | The base branch |

The description names the pull request it refers to and who made it. So do the reports on that pull request, `summary.md` and Omega's report. Each bug is fixed in its own commit.

- **SonarQube Cloud's Free plan only analyses pull requests into the main branch.** It never judges fixes for another pull request, so the crew can't merge those. After `GATE_WAIT_MINUTES` they go to you.
- Later fixes for the same place join a pull request that is still waiting for its gate. Otherwise they get a new one.
- One bad fix holds up the others in its pull request until it's corrected.
- A pull request from a fork is only reported, because the crew can't push to its branch.
- When a pull request is closed or merged, its open findings are dropped. Bugs it brought into the base branch are found there by the next scan.
- Pull requests that the crew opened itself aren't checked again.
- Fixes that were pushed before branches were shared keep their own pull request.

The code is in `src/fix-prs.js`.

## A folder for every night

Each night, whether `npm start` or `npm run night` started it, gets its own folder in `runs/`:

```
runs/
  night-20261219T203000Z/    the time it was due or started, in UTC
    summary.md               what happened, and what you have to do
    night.log                one line per event, with a heartbeat every 10 minutes
    run.log                  every line the crew printed
    findings/<id>.log        what changed for each finding that night
  history/<id>.log           each finding's whole life, across all nights, with the raw output of failed fixes
```

**Read `summary.md` in the morning.** Its "What to do" list covers everything open now, including problems from earlier nights. Problems with the same cause are one task, with the command to run. The rest of the file covers only that night.

The summary is updated after every agent. A night that was interrupted says so, and continues in the same folder. The other commands, such as `npm run fixer`, don't create a folder, but their changes are in `history/`. Old folders are never deleted.

`night.log` shows whether the crew was at work. It has the start and end of the night and of each cycle, every status change, every Tirion run with its duration, and errors:

```
2026-12-20T21:20:00.112Z heartbeat: cycle 2, Fixer at work, 3 to fix, 1 waiting for the gate, 0 waiting for approval
2026-12-20T22:33:04.870Z no activity from 21:25 to 22:33: the process wasn't running
2026-12-20T22:33:04.871Z RESUMED night night-20261220T152957Z at cycle 2; 1 finding(s) in progress recovered
```

The crew stores a sign of life every minute, so the start of a gap is at most a minute off. A gap of more than 15 minutes without a restart means that the computer slept or the process was suspended. All times are in UTC. An error that repeats is written at most every 10 minutes.

The code is in `src/night-log.js`, `src/night-events.js` and `src/night-summary.js`.

## Omega's report of every night

Each night also gets a report told from Omega's own data, in a folder named after its date and time:

```
omega-reports/
  2026-12-19_20-30-00_UTC/
    report.md                  the story of the night, with a diagram of the hand-offs
    omega-logs/
      timeline.log             everything Omega did, one line per event
      trace.json               the same events in full, written live by Omega's FileTraceSink
      runs.json                Omega's durable run records: steps, hand-offs and checkpoints
```

The agents, steps, times, hand-offs and crash recoveries in `report.md` come from Omega's run records and trace. How many bugs were found, fixed or sent to you comes from the findings store, because Omega doesn't know about bugs. An interrupted night continues in the same folder.

It starts with what you need in the morning: "Merged", "Waiting for your approval", "Gate failed, sent back for another attempt", "Needs you" and "Failed fixes".

An agent's time is the sum of all its runs that night, without the time the crew was down. Each interruption has its own line, such as "interrupted at 21:25, Omega resumed at 22:33, 1 attempt repeated, nothing lost". Omega only records when it resumed, so the other time comes from the crew's signs of life.

The diagram is in Mermaid, which GitHub draws and a plain text editor shows as text. The folder stays on this computer, because it can mention problems that aren't fixed yet. The code is in `src/omega-report.js`, `src/morning.js` and `src/gaps.js`.

## The main report

`reports/main.md` is one report on everything found in the base branch. It has a summary table, then a section for each open problem with its status, the code, what's wrong, why it matters and how to fix it where that's known. Problems that were fixed or are no longer found are listed at the end, followed by how far each check got. What Sonar says about a rule is printed once, under "Rules" at the end, and each problem links to it. The pull request reports do the same.

It's rewritten after every agent run, so in the morning it shows what was fixed and what needs you. Nothing is written before the first scan. Like the pull request reports, it stays on this computer.

A review can miss bugs or report ones that aren't real, so confirm Tirion's findings before acting. The code is in `src/code-review.js` and `src/main-report.js`.

## Pull request reports

Every night the Scanner writes `reports/pr-<number>.md` for each open pull request in `GITHUB_REPOSITORY`, including those from forks, but not for the crew's own. Pull requests that were closed or merged since the last time get one too, up to 7 days back. The first run covers open ones only. `npm run reports` does the same on demand.

Each report has a summary table, then a section for every problem with its place in the code, what's wrong, why it matters and how to fix it. The problems come from two places:

- **SonarQube Cloud:** every open issue the pull request introduced, of every type, plus security hotspots. All are listed, but only the types in `SONAR_ISSUE_TYPES` and the hotspots are fixed. How much Sonar explains depends on what its API returns for the rule.
- **Tirion:** a review of the changes for logic bugs and security holes. These come from an AI, so confirm them before acting.

Good to know:

- Tirion reviews each commit once. A pull request costs another run only when it gets a new commit.
- If a check failed or hasn't finished, the report says it's incomplete at the top, and the next run tries again.
- A report describes the latest commit. When the pull request changes, the report is replaced.
- A review can only read and search files. It never runs the pull request's code and has no network access for its tools, whatever `TIRION_ACCESS` and `TIRION_ALLOW_NETWORK` say.
- Reports stay on this computer and git ignores them, because they can describe vulnerabilities that aren't fixed yet. The reports aren't posted to GitHub.
- The bugs are findings too, so the same [triage](#triage) applies. With `GUARDRAILS=TRUE`, those that Tirion found wait for you.

The code is in `src/pr-reports.js` and `src/markdown.js`.

## Triage

A passing gate says the new code is clean, not that the change is safe to merge unseen. So before the Fixer claims a finding, the rule in `src/risk.js` decides whether it may be automated. A finding is high risk if any of these is true:

- It's a Sonar issue with a severity of `RISK_SEVERITY` or higher (`CRITICAL` by default), or with no known severity.
- Its file path contains one of `RISK_PATHS`. The default list covers auth, crypto, secrets and configuration.
- It's an `attack_surface` finding, because fixing one means changing network configuration.
- It's a `hotspot`, because Sonar can't tell whether the code is safe.
- It's a `code_bug`, because an AI review can be wrong.

High-risk findings go straight to `needs_human`, without a Tirion run, branch or PR. The decision is saved in the finding's `risk` field, and the reason is in `npm run status` and `runs/`.

You can fix the problem yourself, or run `npm run requeue -- <finding-id>` to have Tirion prepare a PR.

### Approving high-risk fixes

The crew never merges a PR with a high-risk fix by itself, even if its gate passes. The Gatekeeper checks the rule again before every merge. Such a PR becomes `awaiting_approval`, with every fix in it, and you decide:

- **Approve:** merge it on GitHub, or run `npm run approve -- <finding-id>`. The command merges only if the PR still ends at the crew's commit and the gate still passes for it.
- **Reject:** `npm run reject -- <finding-id> "why"` sets `needs_human` and leaves the PR open. If you requeue it later, Tirion gets your reason.

A merge on GitHub is noticed by the next Gatekeeper run. What waits for approval doesn't count as open work, so it doesn't keep a night going. Fixes that an earlier version left in `needs_human` after a passed gate move here when you requeue them.

### Turning the guardrails off

Set `GUARDRAILS=FALSE` in `.env` to let the crew work without you. It then fixes high-risk findings too, and merges them once their quality gate passes, including those that were waiting for approval. **Nobody reviews those changes, including ones to auth, secrets and configuration.**

The Scanner also puts earlier findings back to work: those held only because they were high risk, and failed fixes with fewer than `RETRY_LIMIT` attempts. So the first night can need one Tirion run for every open finding.

Some things don't change. Nothing is merged without a passing gate, and a finding still goes to a person after `RETRY_LIMIT` failed gates, or if its PR was closed, has merge conflicts or has someone else's commits. The finding's `risk` is still recorded.

### Limits of the rule

The rule looks at where the problem is, not at which files Tirion ends up changing. A fix for a low-risk finding that also edits an auth file isn't caught. Matching is plain text, so `auth` also matches `author.js`.

## How findings flow

```
Scanner          Fixer                           Gatekeeper
  new ──────► in_progress ──────► pending_gate ──────► done
                ▲    │                  │
                │    └──► failed        ├──► needs_human
                └──────── retry ◄───────┤
                                        └──► awaiting_approval ──► done, needs_human or retry

  new or retry ── triage: high risk ──► needs_human     (only with GUARDRAILS=TRUE)
  in_progress ── no test reproduces the problem ──► needs_human     (only with PROOF_TESTS=TRUE)
  a bug in a pull request ── closed, or the bug is gone ──► dropped
```

A finding's id comes from a hash of what identifies it, such as the Sonar issue key or the host, port and service. Seeing it again only updates `last_seen_at`. That includes findings that are already `done`, so a problem that comes back in exactly the same form isn't fixed twice.

`runs/history/<finding-id>.log` has a timestamped line for each status change:

```
2026-12-18T02:00:09.120Z cve-1a2b3c4d5e6f new attempt=0 | detected
2026-12-18T02:00:09.311Z cve-1a2b3c4d5e6f new -> in_progress attempt=1 | triage: low risk
```

## Starting afresh

`npm run refresh` deletes everything in `.nightshift/`: every finding and its history, fix branches, reviews, scan state and Tirion's costs (`findings.sqlite`), Omega's durable runs (`omega-runs.sqlite`), Omega's memory of lessons (`memory/`) and the worktrees. The next night starts as if it were the first.

It lists what it will delete and asks you to type `yes`. `npm run refresh -- --yes` skips the question. It refuses while a crew is running, so stop `npm start` first.

It keeps `reports/`, `runs/` and `omega-reports/`. It doesn't touch the target repository's branches or the pull requests on GitHub, so close old fix PRs yourself if you don't want them. To analyse another project, change `TARGET_REPO_PATH`, `GITHUB_REPOSITORY` and `SONAR_PROJECT_KEY` in `.env` too. The code is in `src/refresh.js`.

## The supervisor

`npm start` doesn't run the crew itself. It runs it as a child process (`node src/cli.js crew`) and watches it:

- If the crew process exits for any reason, it's started again after `RESTART_DELAY_SECONDS` (5 by default). Omega's durable runs and the findings store make it continue the same night, as [below](#how-it-survives-a-crash).
- At most `MAX_RESTARTS_PER_NIGHT` times per night (20 by default). After that the supervisor stops with exit code 1, so that a crew that can't run doesn't loop all night.
- Ctrl-C stops the crew and every process it started, with `taskkill /T /F` on Windows and through its process group elsewhere, and nothing is restarted.
- Settings, `TARGET_REPO_PATH`, `TIRION_BIN` and the crew lock are checked once before the first start, so a mistake there fails at once.

A restart by the supervisor is marked as automatic. `night.log` gets `crew process exited with code 1 at 21:25, restarted automatically at 21:25` before the `RESUMED` line, and, when the night ends, how many attempts each restart repeated. The night report counts automatic restarts in "At a glance" and lists each one as `crew process exited with code 1 at 21:25, restarted automatically at 21:25, Omega resumed the night; 1 attempt(s) repeated`. When a person starts the crew again, the line stays "interrupted at ..., Omega resumed at ...".

`npm run demo:plug` shows it on this computer, with a throwaway repository and Sonar and GitHub faked on 127.0.0.1. It starts a night, waits until Tirion is running, kills the crew's whole process tree, and checks that the supervisor restarted it, that the night finished, and that the finding went through each step once, with only the killed Tirion run repeated. The code is in `src/supervisor.js` and `scripts/demo-plug.js`.

## How it survives a crash

Two SQLite files in `.nightshift/` hold the state. `omega-runs.sqlite` says which agent's turn it is and which of its steps are done. `findings.sqlite` says how far each finding got. Each status change is committed there, with its history row, before the agent moves on. The logs in `runs/history/` are rebuilt from that history at every start.

| Killed | What the next run does |
|---|---|
| During a scan | Repeats only the step that was cut off. The hash drops repeated findings, and the old port baseline is still in place. |
| During the review of the base branch | Continues with the first batch that wasn't saved |
| During a pull request report | Writes the reports again, reusing every Tirion review that was saved |
| Between two agents | Queues the hand-off that was recorded but not started |
| Before Tirion's work is committed | Repeats the same attempt in a fresh worktree |
| After the commit, before `pending_gate` | Finds the commit on the branch, pushes it if needed, and doesn't run Tirion again |
| While polling | Continues with the same branch, attempt and PR |
| While a timed night waits | Continues waiting, until the same end. Nothing is repeated |
| After the merge, before `done` | Sees that the PR is merged and records it |

A branch on a retry already holds the earlier attempt's commits. The Fixer therefore saves the commit each attempt started from, and only later commits count as finished work.

Omega's own tool journal is switched off. It refuses to repeat a step that a crash interrupted, and here repeating it is safe: every step checks the findings store first.

## Good to know

- The three agents don't call a model themselves. Only Tirion does.
- Findings need transactions, so they live in their own SQLite file. Omega's memory only holds lessons, and a lesson that can't be stored or recalled never stops a fix.
- Omega's usage analytics are switched off in `src/omega.js`.
- Tirion and the test commands don't receive `SONAR_TOKEN` or `GITHUB_TOKEN`.
- With nobody to ask, Tirion refuses whatever its access level would ask about. Fixes need `TIRION_ACCESS=workspace` or higher, or they fail with "Tirion wasn't allowed to edit files".
- Headless Tirion refuses network access, except to the hosts in `TIRION_ALLOW_NETWORK`. That only covers commands that name the host, so `npm ci` belongs in `TEST_SETUP_COMMAND`.
- After `TIRION_TIMEOUT_MINUTES` the crew kills Tirion and every process it started. On Windows it uses `taskkill /T`, elsewhere the process group.
- A passing gate covers Sonar's checks on the new code. It doesn't prove that a flaky test is now stable or that a port is closed.
- SonarQube's dependency scanning (SCA) needs a separate subscription. Without it, `cve` findings are vulnerabilities in your own code.
