/** Standard API error envelope from Linkbook HTTP API. */
export type APIError = {
  code: string;
  message: string;
  /** Existing card id on 409 link_already_saved. */
  id?: string;
};

export type ErrorBody = {
  error: APIError;
};

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly id?: string;

  constructor(status: number, code: string, message: string, id?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.id = id;
  }
}
