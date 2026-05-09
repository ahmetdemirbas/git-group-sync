/** Shared GitLab REST retry / backoff (rate limits & transient faults). */

const RETRYABLE = new Set([408, 425, 429, 500, 502, 503, 504]);

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function backoffMsFromHeaders(
  headers: Headers,
  attemptIndex: number,
): number {
  const ra = headers.get("retry-after");
  if (ra) {
    const sec = /^[0-9]+$/.exec(ra.trim()) ? Number.parseInt(ra.trim(), 10) : NaN;
    if (Number.isFinite(sec)) {
      return Math.min(sec * 1000, 120_000);
    }
  }
  const pow = Math.min(32000, 400 * Math.pow(2, attemptIndex));
  return pow + Math.floor(Math.random() * 280);
}

/**
 * Executes a GitLab API request function with exponential backoff on 429 / 5xx.
 * @param doRequest Performs one fetch-like call and returns `{ ok, status, headersClone, jsonOrText }` or throws.
 */
export async function gitlabRequestWithRetries<T>(
  doRequest: () => Promise<{
    ok: boolean;
    status: number;
    headers: Headers;
    json(): Promise<T>;
    text(): Promise<string>;
  }>,
  opts?: { maxAttempts?: number; label?: string },
): Promise<T> {
  const maxAttempts = opts?.maxAttempts ?? 6;
  let lastStatus = 0;
  let lastBody = "";

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const res = await doRequest();

    if (res.ok) {
      return await res.json();
    }

    lastStatus = res.status;
    lastBody = await res.text();

    const retryable =
      RETRYABLE.has(res.status) && attempt + 1 < maxAttempts;

    if (retryable) {
      const ms = backoffMsFromHeaders(res.headers, attempt);
      await sleep(ms);
      continue;
    }

    throw new Error(
      `GitLab ${res.status}${opts?.label ? ` (${opts.label})` : ""}: ${lastBody.slice(0, 500)}`,
    );
  }

  throw new Error(
    `GitLab ${lastStatus} after ${maxAttempts} attempts${opts?.label ? ` (${opts.label})` : ""}: ${lastBody.slice(0, 400)}`,
  );
}
