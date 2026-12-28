import type { ErrorCode } from "./schema";

/** An expected failure. The browser turns the code into wording. */
export class AppError extends Error {
  constructor(
    readonly code: ErrorCode,
    readonly status: number,
  ) {
    super(code);
    this.name = "AppError";
  }
}
