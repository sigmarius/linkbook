/** Standard API error envelope from Linkbook HTTP API. */
export type APIError = {
  code: string;
  message: string;
};

export type ErrorBody = {
  error: APIError;
};

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}
