import type { DomainError } from "~/common/error/domain-error.js";

export const todoErrorCodes = {
  notFound: "todo.not_found",
} as const;

export const todoErrors = {
  notFound: (id: string): DomainError => ({
    code: todoErrorCodes.notFound,
    message: `Todo with id ${id} was not found`,
  }),
};
