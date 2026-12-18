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

  createPullRequest({ branch, base, title, body }) {
    return this.#request("pulls", { method: "POST", body: { head: branch, base, title, body } });
  }

  getPullRequest(number) {
    return this.#request(`pulls/${number}`);
  }

  /** GitHub refuses the merge if the PR's head is no longer `sha`. */
  mergePullRequest(number, sha) {
    return this.#request(`pulls/${number}/merge`, { method: "PUT", body: { sha, merge_method: this.mergeMethod } });
  }
}
