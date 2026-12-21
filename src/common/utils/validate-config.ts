import { type ClassConstructor, plainToInstance } from "class-transformer";
import { type ValidationError, validateSync } from "class-validator";

/**
 * Validates and transforms environment configuration using class-validator decorators.
 *
 * @template Config - The configuration class type
 * @param config - Raw configuration object (typically process.env)
 * @param validator - Configuration class with validation decorators
 * @param options - Optional validation options
 * @returns Validated and transformed configuration instance
 * @throws {Error} When validation fails with detailed error messages
 *
 * @example
 * ```typescript
 * const config = validatedConfig(process.env, DatabaseConfig);
 * ```
 */
export function validatedConfig<Config extends object>(
  config: Record<string, unknown>,
  validator: ClassConstructor<Config>,
  options?: {
    /**
     * Custom error message prefix
     * @default 'Configuration validation failed'
     */
    errorPrefix?: string;
  }
): Config {
  const transformedConfig = plainToInstance(validator, config, {
    enableImplicitConversion: true,
    excludeExtraneousValues: true,
    exposeDefaultValues: true,
    exposeUnsetFields: false,
  });

  const errors = validateSync(transformedConfig, {
    skipMissingProperties: false,
    skipUndefinedProperties: false,
    skipNullProperties: false,
  });

  if (errors.length > 0) {
    const errorPrefix =
      options?.errorPrefix ?? "Configuration validation failed";
    const formattedErrors = formatConfigErrors(errors);

    throw new Error(`${errorPrefix}:\n${formattedErrors}`);
  }

  return transformedConfig;
}

/**
 * Formats validation errors into a readable error message. Not the same as
 * `format-validation-errors.ts`, which shapes HTTP request errors into JSON.
 *
 * @param errors - Array of validation errors
 * @param parentPath - Dotted path of the enclosing property, for nested errors
 */
function formatConfigErrors(
  errors: ValidationError[],
  parentPath = ""
): string {
  return errors
    .map((error) => {
      const propertyPath = parentPath
        ? `${parentPath}.${error.property}`
        : error.property;
      const constraints = error.constraints
        ? Object.entries(error.constraints)
            .map(([key, value]) => `  • ${key}: ${value}`)
            .join("\n")
        : "";

      const childErrors = error.children?.length
        ? `\n${formatConfigErrors(error.children, propertyPath)}`
        : "";

      return `\nProperty: ${propertyPath}${constraints ? `\n${constraints}` : ""}${childErrors}`;
    })
    .join("\n");
}
