import type { DomainError } from "~/common/error/domain-error.js";

export const authErrorCodes = {
  invalidCredentials: "auth.invalid_credentials",
  missingToken: "auth.missing_token",
  invalidToken: "auth.invalid_token",
  invalidRefreshToken: "auth.invalid_refresh_token",
  refreshTokenReused: "auth.refresh_token_reused",
  invalidActionToken: "auth.invalid_action_token",
  emailTaken: "auth.email_taken",
  forbidden: "auth.forbidden",
} as const;

export const authErrors = {
  invalidCredentials: (): DomainError => ({
    code: authErrorCodes.invalidCredentials,
    message: "Invalid email or password",
  }),
  missingToken: (): DomainError => ({
    code: authErrorCodes.missingToken,
    message:
      "Authentication required: send an Authorization: Bearer <token> header",
  }),
  invalidToken: (): DomainError => ({
    code: authErrorCodes.invalidToken,
    message: "The access token is invalid or has expired",
  }),
  invalidRefreshToken: (): DomainError => ({
    code: authErrorCodes.invalidRefreshToken,
    message: "The refresh token is invalid or has expired",
  }),
  refreshTokenReused: (): DomainError => ({
    code: authErrorCodes.refreshTokenReused,
    message:
      "This refresh token was already used. All sessions in its family were revoked; please sign in again",
  }),
  invalidActionToken: (): DomainError => ({
    code: authErrorCodes.invalidActionToken,
    message: "The token is invalid, expired or has already been used",
  }),
  emailTaken: (): DomainError => ({
    code: authErrorCodes.emailTaken,
    message: "An account with this email address already exists",
  }),
  forbidden: (): DomainError => ({
    code: authErrorCodes.forbidden,
    message: "You do not have permission to perform this action",
  }),
};
