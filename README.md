# nocturn

**A crew of three AI agents that scans a repository overnight, fixes what it finds, and merges only what SonarQube Cloud's quality gate passes. You read one report in the morning.**

Security and reliability backlogs grow because the fixes are small but tedious: a missing `await`, a regex open to backtracking, an unescaped value, a flaky test. Each takes an engineer half an hour of context switching, so they wait. nocturn does them while nobody is working. It finds problems with SonarQube Cloud and an AI code review, has the Tirion coding agent fix each one with a test that proves it, and merges a fix only after SonarQube Cloud has judged the exact commit. It stops for a person whenever a change is risky.

In a [5 h 20 min run on a demo app](#evidence) it found 38 problems, merged 16 fixes, sent 10 to a person with a reason, and survived an interruption without losing work. Tirion cost at least $11.98, which is $0.29 per merged fix. An earlier run took 8 h 54 min.

- [Quick start](#quick-start)
- [The crew](#the-crew)
- [How Tirion, SonarQube and Omega work together](#how-tirion-sonarqube-and-omega-work-together)
- [Why a team can leave it running](#why-a-team-can-leave-it-running)
- [The pull-the-plug test](#the-pull-the-plug-test)
- [Evidence](#evidence)
- [What you get in the morning](#what-you-get-in-the-morning)
- [Commands](#commands)
- [Configuration reference](#configuration-reference)
- [Limits](#limits)
- [Roadmap](#roadmap)

## Quick start

You need:

- Node 22.18 or later, and git with a `user.name` and `user.email`
- The Tirion CLI, signed in to a model provider (We used Claude Opus 5.5)
- A local checkout of the GitHub repository to look after, where `git push` works without a password prompt
- A SonarQube Cloud project for that repository that analyses its pull requests, for example from a GitHub Actions workflow with `SONAR_TOKEN`

```sh
git clone https://github.com/Adithya-Sr/nocturn.git
cd nocturn
npm install
cp .env.example .env
```

Fill in `.env`. These are the settings without which a night can't run:

| Setting | What to put there |
|---|---|
| `TARGET_REPO_PATH` | The path of the local checkout of the repository to look after |
| `GITHUB_REPOSITORY` | `owner/name` of that repository |
| `GITHUB_TOKEN` | A fine-grained token with "Pull requests" and "Contents" write access to that one repository |
| `SONAR_TOKEN` | A SonarQube Cloud token with Browse permission on the project |
| `SONAR_PROJECT_KEY` | The project's key, such as `Adithya-Sr_restaurant-demo` |
| `TEST_COMMAND` | A command that runs the tests and writes a JUnit report to `{report}`. The default works for `node --test` |
| `TEST_SETUP_COMMAND` | What a fresh checkout needs before its tests run, such as `npm ci` |

Then run one night now:

```sh
npm run night
```

Check what it found and did:

```sh
npm run status
```

Run it every night at `NIGHTLY_AT` (02:00 UTC by default), until you stop it with Ctrl-C:

```sh
npm start
```

`npm start` only runs while its terminal and computer do. To keep it running, start it from systemd, pm2 or a Windows Task Scheduler task at log-on. A night it missed runs as soon as it's back.

To see the crash recovery without any setup, run `npm run demo:plug`. It needs no `.env`: it uses a throwaway repository and fakes GitHub and SonarQube Cloud on 127.0.0.1.

Before leaving it alone for a night, run `npm run scanner` and `npm run status` to see how much work is waiting. Each finding costs at least one Tirion run.

## The crew

The three agents are [Omega](https://github.com/future-agi/omega) agents. Each agent runs as an Omega durable run, and they pass work to each other with Omega hand-offs:

```
 Omega scheduler (NIGHTLY_AT)
        │
        ▼
 ┌─────────────┐  omega_handoff  ┌─────────────────┐  omega_handoff  ┌───────────────────────────┐
 │   Scanner   │ ──────────────► │      Fixer      │ ──────────────► │        Gatekeeper         │
 │ Sonar, AI   │                 │ Tirion: test,   │ ◄────────────── │ SonarQube Cloud PR gate   │
 │ review,     │                 │ fix, verify,    │  gate failed:   │ on the exact commit,      │
 │ flaky tests │                 │ push            │  try again      │ then merge or ask a person│
 └─────────────┘                 └─────────────────┘                 └───────────────────────────┘
        ▲                                │                                     │
        │                                ▼                                     │
        │                       Omega memory: lessons ◄──── failures ──────────┤
        └──────────── next scan, with NIGHT_HOURS ─────────────────────────────┘

 Every run, step and hand-off is saved in Omega's durable run store and traced by Omega's FileTraceSink.
```

- **Scanner** (`src/agents/scanner.js`) changes no code. It stores as findings: open SonarQube Cloud issues and security hotspots, bugs from Tirion's read-only review of the code, tests that both pass and fail across 5 runs, and newly opened ports if `SCAN_TARGET_HOST` is set. It also checks every open pull request and writes a report for each.
- **Fixer** (`src/agents/fixer.js`) first [triages](#why-a-team-can-leave-it-running) every finding. Then, for each one it may fix, it sets up a fresh git worktree, gives Tirion one focused prompt, checks the result with the tests, and pushes it to one fix branch per checked pull request, plus one for the base branch.
- **Gatekeeper** (`src/agents/gatekeeper.js`) opens a pull request for each fix branch and polls its SonarQube Cloud quality gate. It merges only if the gate passed for the commit the Fixer pushed. A failed gate goes back to the Fixer with the failed conditions, and after `RETRY_LIMIT` failures to a person.

Omega pieces in use, all from `@future-agi/omega-core` and `@future-agi/omega-sdk` 1.5.0:

| What | Omega API | Where |
|---|---|---|
| The agents and their tools | `agent()`, `tool()` | `src/omega.js` |
| Nightly trigger | `runDueOmegaDurableTaskSchedules`, `DurableRunDueTaskScheduler` | `src/night.js` |
| Main loop | `DurableRunWorker`, `DurableRunController` | `src/night.js` |
| Durable runs | `SqliteDurableRunStore`, in `.nightshift/omega-runs.sqlite` | `src/cli.js` |
| Hand-offs | Omega's `omega_handoff` tool, which refuses an agent the sender doesn't list | `src/omega.js` |
| Memory | `SqliteMemoryStore`, in `.nightshift/memory/lessons.sqlite` | `src/lessons.js` |
| Tracing | `FileTraceSink`, plus `memory.recalled` and `memory.written` events | `src/omega-report.js`, `src/night-log.js` |

The agents make no model calls of their own. A small planner in `src/omega.js` runs each agent's steps in order, so what gets merged never depends on a model choosing its next step. Only Tirion calls a model.

## How Tirion, SonarQube and Omega work together

Here is one finding's path through a night:

1. **Sonar finds it and explains it.** The Scanner reads open issues from SonarQube Cloud's API, and the rule's guidance: why it matters and how to fix it. Tirion also reviews the code read-only for logic bugs and security holes that Sonar doesn't report, such as SQL injection through a sort parameter.
2. **Omega remembers what went wrong before.** Before a fix, the Fixer asks Omega's memory for up to 5 lessons with the same Sonar rule, or the same finding type, in the same repository, such as "A fix of this kind failed: check failed: npx tsc --noEmit". The recall is traced, so it shows in `omega-logs/timeline.log`.
3. **Tirion fixes it, proving the problem first.** The prompt has the finding, Sonar's guidance, the lessons, the known flaky tests and rules for running tests. For a vulnerability or bug, Tirion first writes a test named `nightshift: …` that reproduces the problem, then fixes the code.
4. **The crew checks Tirion's work.** The new test has to fail on the old code and pass on the fix, and the other tests have to keep passing, except known flaky ones. If no test reproduces the problem, nothing is pushed, and a person is told "couldn't reproduce: the finding may be wrong".
5. **Sonar's gate judges the exact commit.** The Gatekeeper opens a pull request and waits for SonarQube Cloud's quality gate on it. A result counts only if Sonar analysed the commit the Fixer pushed. Then it merges that commit and nothing else, with GitHub's SHA check.
6. **Failures become lessons.** A failed gate (its conditions and the new issues it reports), a failed fix (its one-line reason) and a closed or rejected pull request are each stored as a lesson in Omega's memory. The next attempt on the same rule gets it.
7. **Omega resumes the night after a crash.** Every run is saved after every step, and every status change is committed to the findings store before the crew moves on. A crew that is killed and started again repeats only the step that was cut off.

## Why a team can leave it running

- **High-risk fixes wait for approval.** A finding is high risk if it's a Sonar issue of `RISK_SEVERITY` or higher, sits in a path such as `auth` or `config` (`RISK_PATHS`), is a security hotspot, or comes from the AI review. With `GUARDRAILS=TRUE` such findings go to a person before any work. If a person sends one back with `npm run requeue -- <id>`, its pull request is never merged by the crew: once the gate passes it waits for `npm run approve -- <id>`, a merge on GitHub, or `npm run reject -- <id> "why"`. `approve` first checks that the pull request still ends at the crew's commit and that the gate still passes.
- **Guardrails are one switch.** `GUARDRAILS=FALSE` lets the crew fix and merge high-risk findings too, but never without a passing gate, and never past a merge conflict or someone else's commit.
- **Every fix is verified.** The tests run on every fix before it's pushed. A proof test has to fail before the fix and pass after it. The gate has to pass for the pushed commit.
- **Timeouts cover the whole process tree.** After `TIRION_TIMEOUT_MINUTES` the crew kills Tirion and everything it started, with `taskkill /T /F` on Windows and the process group elsewhere, and records "timed out after N min". Tests have `TEST_TIMEOUT_MINUTES`.
- **Budgets.** `CODE_REVIEW_RUNS` caps Tirion review runs per scan, `RETRY_LIMIT` caps failed gates per fix, `MAX_RESTARTS_PER_NIGHT` caps automatic restarts, and `NIGHT_HOURS` caps how long a night runs. Every Tirion run's model, tokens and cost are stored, and the reports total them. There is no dollar cap yet, see the [roadmap](#roadmap).
- **Secrets stay with the crew.** Tirion and the test commands never receive `SONAR_TOKEN` or `GITHUB_TOKEN`. Reviews can only read and search files. Headless Tirion gets no network access except to the hosts in `TIRION_ALLOW_NETWORK`. Omega's memory refuses a lesson that looks like a secret.
- **The night log is honest.** `runs/<night>/night.log` has every status change, every Tirion run with its duration, every error, and a heartbeat every 10 minutes. A gap of more than 15 minutes is written as what it was, for example `no activity from 21:25 to 22:33: the process wasn't running`, or that the computer slept. Restarts say whether a person or the supervisor started the crew again.
- **It restarts itself.** `npm start` runs the crew as a child process and restarts it `RESTART_DELAY_SECONDS` after a crash.
- **Nothing is reported as done unless it is.** Fix PR titles and commit messages name no vulnerability, because a branch can be public before it's merged. Reports stay on your computer and git ignores them.

## The pull-the-plug test

The automatic version runs the real crew on a throwaway repository, with GitHub and SonarQube Cloud faked on 127.0.0.1:

```sh
npm run demo:plug
```

It starts a night under the `npm start` supervisor, waits until Tirion is running, kills the crew's whole process tree, and checks that:

- the supervisor restarted it and the night finished;
- the finding went through each step once, with one pull request merged once;
- only the Tirion run that was killed was repeated.

It ends with `PASS`, and prints what the logs say:

```
crew process exited with code 1 at 00:00, restarted automatically at 00:00
RESUMED night night-20261222T000043Z at cycle 1; 1 finding(s) in progress recovered
automatic restart 1: crew process exited with code 1 at 00:00, restarted automatically at 00:00, Omega resumed the night; 1 attempt(s) repeated
```

To do it by hand on your own repository:

1. Start a night with `npm run night`.
2. Wait until `runs/<night>/night.log` has a line `Tirion started: <finding-id> attempt 1`.
3. Kill the crew in the middle of the fix. Ctrl-C in its terminal works everywhere: the crew kills Tirion's process tree and exits. For a hard kill on Windows, run this in another PowerShell window:

   ```powershell
   $crew = Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" | Where-Object CommandLine -like '*src/cli.js night*'
   taskkill /PID $crew.ProcessId /T /F
   ```

4. Start it again with `npm run night`.

What to expect:

- The terminal prints `omega: resuming the interrupted night`, then `fixer: <id> has no finished commit, repeating attempt 1`. If the kill came after the fix was committed, it prints `recovered a finished commit without running Tirion again` instead.
- `night.log` gets `RESUMED night <night> at cycle 1; 1 finding(s) in progress recovered`, and a `no activity from … to …` line if you waited more than 15 minutes.
- The night's report lists `Interruption 1 | interrupted at HH:MM, Omega resumed at HH:MM, 1 attempt repeated, nothing lost`.
- `runs/history/<id>.log` shows each status once. The night continues in the same folder.

The crash test in `npm test` does the same automatically: it kills the crew after each of about 70 side effects, such as a commit, a push, a merge or a stored lesson, restarts it, and checks that no work was lost or repeated.

## Evidence

These are from one night on [restaurant-demo](https://github.com/Adithya-Sr/restaurant-demo), a small Express and Next.js app with planted bugs. The night started at 07:52 UTC on 22 December 2026 and ran 5 h 20 min. An earlier night, on 20 December 2026, ran 8 h 54 min:

| File | What it shows |
|---|---|
| [docs/evidence/night.log](docs/evidence/night.log) | Every event of the night, the heartbeats and the `RESUMED` line after the interruption at 09:31 |
| [docs/evidence/night-report.md](docs/evidence/night-report.md) | Omega's report: 38 found, 16 merged, 12 failed, 10 sent to a person. It also has the lessons learned, cost and value, and the hand-off diagram. Its link to `summary.md` points to a file that isn't in `docs/` |
| [docs/evidence/omega-timeline.log](docs/evidence/omega-timeline.log) | Omega's trace, one line per event, with every `memory.recalled` and `memory.written` |
| [docs/evidence/main-report.md](docs/evidence/main-report.md) | The report on the base branch, with the "Cost and value" section and each Sonar rule explained once |

The merged fixes are in [restaurant-demo PR #29](https://github.com/Adithya-Sr/restaurant-demo/pull/29). The fixes for the three checked pull requests are in #30, #31 and #32. They went to a person, because SonarQube Cloud's Free plan doesn't analyse pull requests into other branches.

SonarQube Cloud projects:

- [restaurant-demo](https://sonarcloud.io/project/overview?id=Adithya-Sr_restaurant-demo): the gates the crew merged by
- [nocturn itself](https://sonarcloud.io/project/overview?id=Adithya-Sr_nightshift): this code

## What you get in the morning

| File | What's in it |
|---|---|
| `omega-reports/<date-time>/report.md` | The night told from Omega's data. Sections: Merged, Waiting for your approval, Gate failed, Needs you, Failed fixes, What the crew learned, Cost and value, and how the night unfolded |
| `runs/<night>/summary.md` | What to do, as a checklist with the commands to run |
| `runs/<night>/night.log` | One line per event, with heartbeats |
| `reports/main.md` | Every problem in the base branch, its status and what Sonar says about its rule |
| `reports/pr-<number>.md` | The same for each open pull request |
| `runs/history/<finding-id>.log` | A finding's whole life, with the raw output of failed fixes |

A fix PR's description lists each fix with its proof and cost, such as `reproduced ❌ -> fixed ✅ -> Sonar gate ✅; Tirion cost $0.29`.

## Commands

| Command | What it does |
|---|---|
| `npm run night` | Finish an interrupted night if there is one, otherwise run a full night now |
| `npm start` | Run a night at `NIGHTLY_AT` every day, under a supervisor that restarts the crew after a crash. Ctrl-C stops it |
| `npm run status` | List the findings, the latest night and the next one |
| `npm run scanner` | Only the Scanner, once |
| `npm run fixer` | Only the Fixer, once |
| `npm run gatekeeper` | Only the Gatekeeper: one poll of every pending gate |
| `npm run reports` | Only the pull request reports |
| `npm run requeue -- <finding-id> ...` | Send `failed` or `needs_human` findings back to the Fixer |
| `npm run approve -- <finding-id>` | Merge the pull request of a high-risk fix that waits for approval |
| `npm run reject -- <finding-id> "reason"` | Turn it down. The reason is a lesson, and Tirion gets it if the finding is requeued |
| `npm run refresh` | Forget all findings, Omega's runs and memory, to analyse a project afresh. Keeps reports and logs. `npm run refresh -- --yes` skips the question |
| `npm run demo:plug` | The [pull-the-plug test](#the-pull-the-plug-test) |
| `npm test` | All tests, including the crash test, which takes about 15 minutes |

Only one crew runs at a time. While one runs, the other commands refuse, except `status`, `requeue`, `approve` and `reject`.

## Configuration reference

Everything is set in `.env`, copied from `.env.example`. Real environment variables win over the file.

**Schedule**

| Setting | Default | Meaning |
|---|---|---|
| `NIGHTLY_AT` | `02:00` | When `npm start` begins each night, in UTC |
| `RESTART_DELAY_SECONDS` | `5` | How long `npm start` waits before it restarts a crew that exited unexpectedly |
| `MAX_RESTARTS_PER_NIGHT` | `20` | Automatic restarts per night before the supervisor gives up |
| `NIGHT_HOURS` | `0` | 0 ends a night when no work is left. 1 to 23 keeps scanning, fixing and polling for that many hours |
| `SCAN_INTERVAL_MINUTES` | `60` | With `NIGHT_HOURS`, how long after a scan the next one starts |

**Repository**

| Setting | Default | Meaning |
|---|---|---|
| `TARGET_REPO_PATH` | | Local checkout whose `origin` is `GITHUB_REPOSITORY` |
| `BASE_BRANCH` | `main` | The branch to scan and merge fixes into |

**SonarQube Cloud**

| Setting | Default | Meaning |
|---|---|---|
| `SONAR_TOKEN` | | Token with Browse permission on the project |
| `SONAR_PROJECT_KEY` | | The project's key |
| `SONAR_HOST_URL` | `https://sonarcloud.io` | The SonarQube Cloud address |
| `SONAR_ISSUE_TYPES` | `VULNERABILITY` | Which issue types become findings: `VULNERABILITY`, `BUG`, `CODE_SMELL`, comma-separated. Reports list every type |

**GitHub**

| Setting | Default | Meaning |
|---|---|---|
| `GITHUB_TOKEN` | | Fine-grained token with "Pull requests" and "Contents" write access to the repository |
| `GITHUB_REPOSITORY` | `owner/name` | The repository |
| `MERGE_METHOD` | `squash` | `merge`, `squash` or `rebase` |

**Tirion**

| Setting | Default | Meaning |
|---|---|---|
| `TIRION_BIN` | `tirion` | The Tirion command |
| `TIRION_ACCESS` | `workspace` | `manual`, `workspace`, `auto` or `full`. Fixes need one that edits files without asking, so not `manual` |
| `TIRION_ALLOW_NETWORK` | | Hosts Tirion may reach, comma-separated. Only helps commands that name the host, so installs belong in `TEST_SETUP_COMMAND` |
| `TIRION_TIMEOUT_MINUTES` | `15` | After this, Tirion and everything it started is killed and the fix fails |
| `CODE_REVIEW_RUNS` | `10` | Tirion review runs per scan, 25 files each. 0 turns the review off |

**Tests**

| Setting | Default | Meaning |
|---|---|---|
| `TEST_COMMAND` | `node --test --test-reporter=junit --test-reporter-destination={report}` | Runs the tests and writes a JUnit XML report to `{report}` |
| `TEST_SETUP_COMMAND` | | Runs first in every fresh worktree, such as `npm ci --prefix backend && npm ci --prefix frontend` |
| `TEST_TIMEOUT_MINUTES` | `15` | Time limit of one test or setup run |

**Port scan**

| Setting | Default | Meaning |
|---|---|---|
| `SCAN_TARGET_HOST` | | A host you're allowed to scan. Empty turns the port scan off |
| `SCAN_PORTS` | | Ports and ranges. Empty scans 1-1024 and common service ports |
| `SCAN_TIMEOUT_MS` | `1000` | Time limit per port |

**Cost and value**

| Setting | Default | Meaning |
|---|---|---|
| `HOURS_SAVED_PER_FIX` | `1.5` | Engineer hours one merged fix saves, for the estimate in the reports |
| `ENGINEER_HOURLY_COST` | `60` | What an engineer's hour costs, for the same estimate |
| `CURRENCY` | `USD` | Currency of `ENGINEER_HOURLY_COST`. Tirion's costs are in USD, so the value-to-cost ratio is only shown for USD |

**Proof, guardrails and triage**

| Setting | Default | Meaning |
|---|---|---|
| `PROOF_TESTS` | `TRUE` | A fix of a vulnerability or bug needs a `nightshift:` test that fails without it and passes with it |
| `GUARDRAILS` | `TRUE` | `TRUE`: high-risk findings wait for a person. `FALSE`: the crew fixes and merges them once the gate passes |
| `RISK_SEVERITY` | `CRITICAL` | Sonar issues at or above this severity are high risk: `INFO`, `MINOR`, `MAJOR`, `CRITICAL`, `BLOCKER` |
| `RISK_PATHS` | `auth,login,passw,…,.tf` | Findings in a path containing one of these are high risk |

**Quality gate**

| Setting | Default | Meaning |
|---|---|---|
| `RETRY_LIMIT` | `2` | Failed gates before a finding goes to a person |
| `GATE_POLL_SECONDS` | `30` | How often the Gatekeeper polls |
| `GATE_WAIT_MINUTES` | `30` | A night without `NIGHT_HOURS` ends after this long with no change. It's also how long to wait for Sonar to analyse a pull request into another pull request's branch |

## Limits

- **SonarQube Cloud's Free plan** analyses only pull requests into the main branch. Fixes for other pull requests therefore go to a person after `GATE_WAIT_MINUTES`.
- **The AI review can be wrong.** Its findings are high risk by default, and with proof tests on, one that no test can reproduce is marked unconfirmed.
- **Proof tests:** a test that fails on the old code only because it can't load there, for example because it imports a function the fix adds, still counts as a reproduction.
- **Triage checks the problem, not the fix.** A low-risk fix that also edits an auth file isn't caught.
- **Costs are a lower bound** when Tirion prints no cost line for a run. The value is an estimate from the settings, and the reports say so.
- **Tested on Windows.** The process-group kill used elsewhere has tests, but they have only run on Windows.

## Roadmap

- A dollar budget per night, stopping new fixes once Tirion's spend reaches it
- Post the pull request reports as PR comments, behind a setting
- A GitHub App instead of a personal token
- Run the crash and supervisor tests on Linux and macOS in CI
- Tell a proof test that fails because it can't load from one that reproduces the problem
- Fix several findings at once in separate worktrees
- Install `npm start` as a service with one command
