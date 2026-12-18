# nightshift

Three agents that look after a repository overnight. The Scanner finds problems, the Fixer has Tirion fix them one at a time, and the Gatekeeper merges a fix only after its SonarQube Cloud quality gate passes. High-risk findings skip all that and go straight to a human.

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
| `npm start` | Stay running and start a night at `NIGHTLY_AT` (UTC) every day |
| `npm run night` | Finish an interrupted night if there is one, otherwise run a full night now |
| `npm run scanner` | Only the Scanner, once, without handing over |
| `npm run fixer` | Only the Fixer, once, without handing over |
| `npm run gatekeeper` | Only the Gatekeeper: one poll of every pending gate |
| `npm run status` | List the findings, the latest night's chain of agents, and the next night |
| `npm run requeue -- <finding-id>` | Send a `failed` or `needs_human` finding back to the Fixer |
| `npm test` | Run the tests. The crash test takes several minutes. |

Only one crew runs at a time. While `npm start` is running, the other commands exit with a message, except `status` and `requeue`. The one-off commands exit with code 1 if a problem was left at the end, such as an API being unreachable.

There is no cron job, but `npm start` only works while its process and the computer are running. Use whatever keeps services alive on your system, such as systemd, pm2, or a Windows Task Scheduler task that runs at log-on. If it was down at `NIGHTLY_AT`, it runs that night as soon as it's back. If it missed several nights, it runs only the latest.

**Before the first unattended run**, know that each low-risk finding costs at least one Tirion run and that its fix is merged into `BASE_BRANCH` with nobody reviewing it. Check that the [triage rule](#triage) suits your repository. Run `npm run scanner` and `npm run status` first to see how much work is waiting.

## How Omega runs a night

```
nightly schedule ─► durable run: scanner ─► durable run: fixer ◄─► durable run: gatekeeper
                              omega_handoff            omega_handoff
```

| Part | Omega feature | Where |
|---|---|---|
| Nightly trigger | `runDueOmegaDurableTaskSchedules` decides whether a night is due. `DurableRunDueTaskScheduler` queues it once. This is the pattern of [recipe 41](https://github.com/future-agi/omega/tree/main/examples/cookbook/41-nightly-scheduled-agent), without its cron tick. | `src/night.js` |
| Main loop | `DurableRunWorker` claims and runs whatever is queued, as in [recipe 40](https://github.com/future-agi/omega/tree/main/examples/cookbook/40-background-job-queue). Each poll also checks the schedule. | `src/night.js` |
| Agents | Three `agent()` specs. Each lists its tools and the agents it may hand over to. | `src/agents/` |
| Hand-offs | An agent calls Omega's `omega_handoff` tool, which refuses any target the agent doesn't list. | `src/omega.js` |
| Record | Every run and hand-off is stored in `.nightshift/omega-runs.sqlite`. | |

Two parts are this project's own code:

- **Starting the next agent.** An Omega 1.5.0 durable run records the hand-off its agent made, but doesn't act on it. `NightController` queues the next agent's run, once per hand-off. Omega can also route hand-offs by itself inside one process (`app.run`), but a crash there would lose the agent's place in the chain.
- **The model.** Omega agents need one, so `stepPlanner` in `src/omega.js` stands in for it. It runs the agent's tools in order and makes no AI calls. Merging code shouldn't depend on what a language model decides to do next.

## The agents

**Scanner** (`src/agents/scanner.js`) never changes code or branches. It has three sources, and one failing doesn't stop the others:

- Open SonarQube Cloud issues of the types in `SONAR_ISSUE_TYPES`, stored as `cve`.
- The test suite, run 5 times in a throwaway worktree of the base branch. Tests that both passed and failed are stored as `flaky_test`.
- A TCP port scan of `SCAN_TARGET_HOST`, compared with the last baseline. Newly opened ports and changed services are stored as `attack_surface`. The first scan of a host only saves the baseline, and prints what was open.

Its last step saves the new baseline and the last-run time. It hands over to the Fixer if there is anything to fix, or to the Gatekeeper if findings are only waiting for a gate.

**Fixer** (`src/agents/fixer.js`) first settles anything left `in_progress`. Next it [triages](#triage) every `new` or `retry` finding. Then, for each one it may fix, it:

1. saves `in_progress` and the attempt number
2. runs `tirion --prompt` for that one finding in a fresh worktree
3. commits the result to a branch named after the finding, and pushes it

If Tirion fails or changes nothing, the finding becomes `failed`. A git or network error leaves it `in_progress`, and the next pass continues it. The Fixer then hands over to the Gatekeeper.

**Gatekeeper** (`src/agents/gatekeeper.js`) opens a PR for each `pending_gate` finding and polls that PR's quality gate:

- **Pass:** it merges the exact commit that passed, unless the finding is high risk. Then it leaves the PR for you and sets `needs_human`.
- **Fail:** it saves the reason and sends the finding back for another attempt. After `RETRY_LIMIT` failed gates the finding becomes `needs_human`, and its branch and PR are left alone.
- A PR that was closed, has merge conflicts or has someone else's commits also goes to `needs_human`.

It hands back to the Fixer when a finding needs another attempt. The night ends when nothing is open, or when nothing has moved for `GATE_WAIT_MINUTES`.

The PR opens before the gate passes because SonarQube Cloud's Free plan analyses only the main branch and PRs into it. A gate result counts only if it's for the commit the Fixer pushed, so an old result can't pass a new attempt.

## Triage

A passing gate says the new code is clean, not that the change is safe to merge unseen. So before the Fixer claims a finding, the rule in `src/risk.js` decides whether it may be automated. A finding is high risk if any of these is true:

- It's a Sonar issue with a severity of `RISK_SEVERITY` or higher (`CRITICAL` by default), or with no known severity.
- Its file path contains one of `RISK_PATHS`. The default list covers auth, crypto, secrets and configuration.
- It's an `attack_surface` finding, because fixing one means changing network configuration.

High-risk findings go straight to `needs_human`, without a Tirion run, branch or PR. The decision is saved in the finding's `risk` field, and the reason is in `npm run status` and `runs/`.

You can fix the problem yourself, or run `npm run requeue -- <finding-id>` to have Tirion prepare a PR. The crew still won't merge that PR, even if its gate passes. The Gatekeeper checks the rule again before every merge.

The rule looks at where the problem is, not at which files Tirion ends up changing. A fix for a low-risk finding that also edits an auth file isn't caught. Matching is plain text, so `auth` also matches `author.js`.

## How findings flow

```
Scanner          Fixer                           Gatekeeper
  new ──────► in_progress ──────► pending_gate ──────► done
                ▲    │                  │
                │    └──► failed        ├──► needs_human
                └──────── retry ◄───────┘

  new or retry ── triage: high risk ──► needs_human
```

A finding's id comes from a hash of what identifies it, such as the Sonar issue key or the host, port and service. Seeing it again only updates `last_seen_at`. That includes findings that are already `done`, so a problem that comes back in exactly the same form isn't fixed twice.

`runs/<finding-id>.log` has a timestamped line for each status change:

```
2026-12-18T02:00:09.120Z cve-1a2b3c4d5e6f new attempt=0 | detected
2026-12-18T02:00:09.311Z cve-1a2b3c4d5e6f new -> in_progress attempt=1 | triage: low risk
```

## How it survives a crash

Two SQLite files in `.nightshift/` hold the state. `omega-runs.sqlite` says which agent's turn it is and which of its steps are done. `findings.sqlite` says how far each finding got. Each status change is committed there, with its history row, before the agent moves on. The logs in `runs/` are rebuilt from that history at every start.

| Killed | What the next run does |
|---|---|
| During a scan | Repeats only the step that was cut off. The hash drops repeated findings, and the old port baseline is still in place. |
| Between two agents | Queues the hand-off that was recorded but not started |
| Before Tirion's work is committed | Repeats the same attempt in a fresh worktree |
| After the commit, before `pending_gate` | Finds the commit on the branch, pushes it if needed, and doesn't run Tirion again |
| While polling | Continues with the same branch, attempt and PR |
| After the merge, before `done` | Sees that the PR is merged and records it |

A branch on a retry already holds the earlier attempt's commits. The Fixer therefore saves the commit each attempt started from, and only later commits count as finished work.

Omega's own tool journal is switched off. It refuses to repeat a step that a crash interrupted, and here repeating it is safe: every step checks the findings store first.

## Good to know

- The three agents don't call a model themselves. Only Tirion does.
- `@future-agi/omega-memory` is installed but not imported. Findings need transactions, so they live in SQLite.
- Omega's usage analytics are switched off in `src/omega.js`.
- Tirion and the test commands don't receive `SONAR_TOKEN` or `GITHUB_TOKEN`.
- Headless Tirion refuses network access unless you allow it. Dependency upgrades usually need `TIRION_ALLOW_NETWORK`.
- A passing gate covers Sonar's checks on the new code. It doesn't prove that a flaky test is now stable or that a port is closed.
- SonarQube's dependency scanning (SCA) needs a separate subscription. Without it, `cve` findings are vulnerabilities in your own code.
