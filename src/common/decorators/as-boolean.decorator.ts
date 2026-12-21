import { Transform, type TransformFnParams, Type } from "class-transformer";

import { parseBoolean } from "../utils/parse-boolean.js";

/**
 * Converts text (env var or query string) to a boolean: true/false, 1/0,
 * yes/no, on/off, case-insensitive. Empty or missing stays `undefined`.
 *
 * Text it does not recognise is passed through unchanged, so the paired
 * `@IsBoolean()` rejects it instead of it being read as `false`.
 */
export function AsBoolean(): PropertyDecorator {
  const typeDecorator = Type(() => String);
  const transformDecorator = Transform(
    ({ value }: TransformFnParams): unknown => {
      if (value === null || value === undefined) {
        return;
      }
      const parsed = parseBoolean(String(value));
      if (parsed !== undefined) {
        return parsed;
      }
      return String(value).trim() === "" ? undefined : value;
    }
  );
  return function transformToBoolean(
    target: object,
    propertyName: string | symbol
  ) {
    typeDecorator(target, propertyName);
    transformDecorator(target, propertyName);
  };
}
