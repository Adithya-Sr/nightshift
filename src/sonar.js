import { requestJson } from "./http.js";

const PAGE_SIZE = 500;
const SEARCH_LIMIT = 10_000; // Sonar refuses to page past this many results.

export class SonarClient {
  constructor({ url, token, projectKey, issueTypes }) {
    this.url = url;
    this.token = token;
    this.projectKey = projectKey;
    this.issueTypes = issueTypes;
  }

  #get(path, params) {
    return requestJson("SonarQube Cloud", `${this.url}/api/${path}?${new URLSearchParams(params)}`, {
      headers: { authorization: `Bearer ${this.token}` }
    });
  }

  /** Every open issue of the configured types on the main branch. */
  async openIssues() {
    const issues = [];
    for (let page = 1; ; page += 1) {
      const result = await this.#get("issues/search", {
        componentKeys: this.projectKey,
        types: this.issueTypes,
        resolved: "false",
        ps: String(PAGE_SIZE),
        p: String(page)
      });
      issues.push(...result.issues);
      const total = result.paging?.total ?? result.total;
      if (total > SEARCH_LIMIT) throw new Error(`SonarQube Cloud has ${total} matching issues, more than its API can list. Narrow SONAR_ISSUE_TYPES.`);
      if (result.issues.length === 0 || issues.length >= total) return issues;
    }
  }

  /**
   * The PR's gate for one exact commit: PASS, FAIL or WAITING. A result for any other commit is
   * WAITING, because after a retry Sonar still shows the previous attempt's gate until it re-analyses.
   */
  async pullRequestGate(prNumber, headSha) {
    const { pullRequests } = await this.#get("project_pull_requests/list", { project: this.projectKey });
    const analysed = pullRequests.find(({ key }) => key === String(prNumber));
    if (analysed === undefined) return { result: "WAITING", reason: "SonarQube Cloud hasn't analysed the PR yet" };
    const sha = analysed.commit?.sha ?? "";
    if (sha.length < 7 || !headSha.startsWith(sha)) {
      return { result: "WAITING", reason: `the latest analysis is for commit ${sha || "unknown"}, not ${headSha}` };
    }
    const status = analysed.status?.qualityGateStatus;
    if (status === "OK") return { result: "PASS" };
    if (status === "ERROR") return { result: "FAIL" };
    return { result: "WAITING", reason: `the quality gate status is ${status ?? "missing"}` };
  }

  /** Why a PR's gate failed: its failed conditions and the open issues the PR introduced. */
  async gateFailureDetail(prNumber) {
    const pullRequest = String(prNumber);
    const { projectStatus } = await this.#get("qualitygates/project_status", { projectKey: this.projectKey, pullRequest });
    const { issues } = await this.#get("issues/search", { componentKeys: this.projectKey, pullRequest, resolved: "false", ps: "20" });
    const conditions = (projectStatus.conditions ?? [])
      .filter(({ status }) => status === "ERROR")
      .map((c) => `${c.metricKey}: ${c.actualValue ?? "no value"} (fails when ${c.comparator} ${c.errorThreshold})`);
    const introduced = issues.map((i) => `${i.rule} at ${i.component}${i.line ? `:${i.line}` : ""}: ${i.message}`);
    return [`Failed conditions:`, ...conditions, ...(introduced.length > 0 ? ["Open issues on the PR:", ...introduced] : [])].join("\n");
  }
}
