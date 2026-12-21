import { UnprocessableEntityException } from "@nestjs/common";
import type { ValidationError } from "class-validator";

/**
 * Thrown by the global ValidationPipe when a request body, query or params
 * fail class-validator rules. A dedicated type, rather than the bare 422, so
 * the exception filter can tell a validation failure from any other
 * `UnprocessableEntityException` someone throws by hand.
 */
export class ValidationException extends UnprocessableEntityException {
  readonly errors: ValidationError[];

  constructor(errors: ValidationError[]) {
    super(errors);
    this.errors = errors;
  }
}
