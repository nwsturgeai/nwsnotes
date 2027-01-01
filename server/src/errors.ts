/** An error caused by the request, reported to the website with this HTTP status. */
export class RequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
    /** More for the website to read, sent alongside `error` (e.g. `guestInvite: true`). */
    readonly extra?: Record<string, unknown>,
  ) {
    super(message);
  }
}
