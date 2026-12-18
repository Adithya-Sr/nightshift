const wait = (ms) => new Promise((done) => setTimeout(done, ms));

export class HttpError extends Error {
  constructor(service, method, path, status, body) {
    super(`${service} ${method} ${path} returned ${status}: ${body.slice(0, 300)}`);
    this.status = status;
  }
}

/** Sends a JSON request. Only GETs are retried: repeating a write could apply it twice. */
export async function requestJson(service, url, { method = "GET", headers = {}, body, retryDelayMs = 1000 } = {}) {
  const attempts = method === "GET" ? 3 : 1;
  for (let attempt = 1; ; attempt += 1) {
    let response;
    try {
      response = await fetch(url, {
        method,
        headers: { ...headers, ...(body === undefined ? {} : { "content-type": "application/json" }) },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(30_000)
      });
      const text = await response.text();
      if (response.ok) return text === "" ? null : JSON.parse(text);
      throw new HttpError(service, method, new URL(url).pathname, response.status, text);
    } catch (error) {
      const transient = !(error instanceof HttpError) || error.status === 429 || error.status >= 500;
      if (!transient || attempt === attempts) {
        if (error instanceof HttpError) throw error;
        throw new Error(`${service} ${method} ${new URL(url).pathname} failed: ${error.cause?.message ?? error.message}`);
      }
      await wait(retryDelayMs * attempt);
    }
  }
}
