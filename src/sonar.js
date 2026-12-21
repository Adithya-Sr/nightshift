import { HttpError, requestJson } from "./http.js";

const PAGE_SIZE = 500;
const SEARCH_LIMIT = 10_000; // Sonar refuses to page past this many results.

/** Whether Sonar's commit, which can be shortened, is `headSha`. */
export const isSameCommit = (sha, headSha) => sha.length >= 7 && headSha.startsWith(sha);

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

  /** Every page of a search whose results are under `key`. */
  async #searchAll(path, key, params) {
    const found = [];
    for (let page = 1; ; page += 1) {
      const result = await this.#get(path, { ...params, ps: String(PAGE_SIZE), p: String(page) });
      found.push(...result[key]);
      const total = result.paging?.total ?? result.total;
      if (total > SEARCH_LIMIT) throw new Error(`SonarQube Cloud has ${total} matching ${key}, more than its API can list. SONAR_ISSUE_TYPES narrows the nightly scan.`);
      if (result[key].length === 0 || found.length >= total) return found;
    }
  }

  /** Every open issue of the configured types on the main branch. */
  openIssues() {
    return this.#searchAll("issues/search", "issues", { componentKeys: this.projectKey, types: this.issueTypes, resolved: "false" });
  }

  /** Every security hotspot on the main branch that nobody has reviewed yet. */
  async openHotspots() {
    return this.#withRules(await this.#searchAll("hotspots/search", "hotspots", { projectKey: this.projectKey, status: "TO_REVIEW" }));
  }

  /** Adds each hotspot's rule, which only a separate request explains. Hotspots of one rule share it. */
  async #withRules(hotspots) {
    const rules = new Map();
    for (const { key, ruleKey } of hotspots) {
      if (!rules.has(ruleKey)) rules.set(ruleKey, (await this.#get("hotspots/show", { hotspot: key })).rule);
    }
    return hotspots.map((hotspot) => ({ ...hotspot, rule: rules.get(hotspot.ruleKey) }));
  }

  /** Sonar's latest analysis of a PR, or undefined if it has none. */
  async #pullRequestAnalysis(prNumber) {
    const { pullRequests } = await this.#get("project_pull_requests/list", { project: this.projectKey });
    return pullRequests.find(({ key }) => key === String(prNumber));
  }

  /**
   * Everything open that a PR introduced, of every type, with the commit it was found in.
   * Returns undefined if Sonar hasn't analysed the PR.
   */
  async pullRequestProblems(prNumber) {
    const analysis = await this.#pullRequestAnalysis(prNumber);
    if (analysis === undefined) return undefined;
    const pullRequest = String(prNumber);
    const issues = await this.#searchAll("issues/search", "issues", { componentKeys: this.projectKey, pullRequest, resolved: "false" });
    const found = await this.#searchAll("hotspots/search", "hotspots", { projectKey: this.projectKey, pullRequest, status: "TO_REVIEW" });
    return { sha: analysis.commit?.sha ?? "", issues, hotspots: await this.#withRules(found) };
  }

  /** A rule's name and, if Sonar gives one, its description. Undefined for rules Sonar doesn't know, such as another linter's. */
  async rule(key, organization) {
    try {
      return (await this.#get("rules/show", { key, organization })).rule;
    } catch (error) {
      if (error instanceof HttpError && (error.status === 400 || error.status === 404)) return undefined;
      throw error;
    }
  }

  /** The page where a person can see one issue or hotspot, of a PR or else of the main branch. */
  pageFor(kind, key, prNumber) {
    const query = new URLSearchParams({ id: this.projectKey, ...(prNumber === undefined ? {} : { pullRequest: String(prNumber) }), [kind]: key });
    return `${this.url}/project/${kind === "hotspots" ? "security_hotspots" : "issues"}?${query}`;
  }

  /**
   * The PR's gate for one exact commit: PASS, FAIL or WAITING. A result for any other commit is
   * WAITING, because after a retry Sonar still shows the previous attempt's gate until it re-analyses.
   */
  async pullRequestGate(prNumber, headSha) {
    const analysed = await this.#pullRequestAnalysis(prNumber);
    if (analysed === undefined) return { result: "WAITING", analysed: false, reason: "SonarQube Cloud hasn't analysed the PR yet" };
    const sha = analysed.commit?.sha ?? "";
    if (!isSameCommit(sha, headSha)) {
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
