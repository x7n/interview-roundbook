/** A failure whose message is written for the person using the app. */
export class AppError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const notFound = (what: string): AppError => new AppError(404, `${what} was not found. It may have been removed.`);
