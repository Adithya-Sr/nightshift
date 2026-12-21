import { requestJson } from "./http.js";

export class GitHubClient {
  constructor({ url, token, repository, mergeMethod }) {
    this.url = url;
    this.token = token;
    this.repository = repository;
    this.mergeMethod = mergeMethod;
  }

  #request(path, options = {}) {
    return requestJson("GitHub", `${this.url}/repos/${this.repository}/${path}`, {
      ...options,
      headers: {
        accept: "application/vnd.github+json",
        authorization: `Bearer ${this.token}`,
        "user-agent": "nightshift",
        "x-github-api-version": "2022-11-28"
      }
    });
  }

  /** The PR to use for a branch: an open one, or a closed one that already ends at `headSha`. */
  async findPullRequest(branch, base, headSha) {
    const owner = this.repository.split("/")[0];
    const query = new URLSearchParams({ head: `${owner}:${branch}`, base, state: "all", per_page: "100" });
    const pulls = await this.#request(`pulls?${query}`);
    return pulls.find(({ state }) => state === "open") ?? pulls.find(({ head }) => head.sha === headSha);
  }

  /** Every open PR, and the closed ones updated since `since` (a Date), so one merged between two nights isn't missed. */
  async pullRequestsToReport(since) {
    const open = await this.#pages({ state: "open" });
    if (since === undefined) return open;
    const isRecent = (pull) => Date.parse(pull.updated_at) >= since.getTime();
    const closed = await this.#pages({ state: "closed", sort: "updated", direction: "desc" }, (page) => !isRecent(page.at(-1)));
    return [...open, ...closed.filter(isRecent)];
  }

  async #pages(params, isDone = () => false) {
    const pulls = [];
    for (let page = 1; ; page += 1) {
      const found = await this.#request(`pulls?${new URLSearchParams({ ...params, per_page: "100", page: String(page) })}`);
      pulls.push(...found);
      if (found.length < 100 || isDone(found)) return pulls;
    }
  }

  createPullRequest({ branch, base, title, body }) {
    return this.#request("pulls", { method: "POST", body: { head: branch, base, title, body } });
  }

  updatePullRequest(number, { title, body }) {
    return this.#request(`pulls/${number}`, { method: "PATCH", body: { title, body } });
  }

  getPullRequest(number) {
    return this.#request(`pulls/${number}`);
  }

  /** GitHub refuses the merge if the PR's head is no longer `sha`. */
  mergePullRequest(number, sha) {
    return this.#request(`pulls/${number}/merge`, { method: "PUT", body: { sha, merge_method: this.mergeMethod } });
  }
}
