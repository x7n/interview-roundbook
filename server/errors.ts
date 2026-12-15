/** A failure whose message is written for the person using the app. */
export class AppError extends Error {
  readonly status: number;
  /** Extra fields sent beside the message, such as the token that confirms a choice. */
  readonly detail: Record<string, unknown>;
  constructor(status: number, message: string, detail: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.detail = detail;
  }
}

export const notFound = (what: string): AppError => new AppError(404, `${what} was not found. It may have been removed.`);
