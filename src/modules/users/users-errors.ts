import type { DomainError } from "~/common/error/domain-error.js";

export const usersErrorCodes = {
  notFound: "users.not_found",
  cannotDeleteSelf: "users.cannot_delete_self",
} as const;

export const usersErrors = {
  notFound: (id: string): DomainError => ({
    code: usersErrorCodes.notFound,
    message: `User with id ${id} was not found`,
  }),
  cannotDeleteSelf: (): DomainError => ({
    code: usersErrorCodes.cannotDeleteSelf,
    message: "You cannot delete your own account through this endpoint",
  }),
};
