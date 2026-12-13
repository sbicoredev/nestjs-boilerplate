import { readFileSync } from "node:fs";
import { join } from "node:path";

import Handlebars from "handlebars";
import { describe, expect, it } from "vitest";

const TEMPLATES = ["verify-email", "reset-password"] as const;
const CONTEXT = {
  name: "Ada",
  appName: "Boilerplate",
  actionUrl: "https://app.example.com/verify-email?token=abc123",
  expiresIn: "24 hours",
};

function compile(template: string) {
  const source = readFileSync(
    join(import.meta.dirname, "templates", `${template}.hbs`),
    "utf8"
  );
  // Same option EmailModule passes to MailerModule.
  return Handlebars.compile(source, { strict: true });
}

describe.each(TEMPLATES)("email template %s", (template) => {
  it("renders every required variable", () => {
    const html = compile(template)(CONTEXT);
    expect(html).toContain("Hi Ada,");
    expect(html).toContain("Boilerplate");
    // Handlebars HTML-escapes values (`=` becomes `&#x3D;`), which is
    // correct inside an href attribute.
    expect(html).toContain(Handlebars.escapeExpression(CONTEXT.actionUrl));
    expect(html).toContain("24 hours");
  });

  it.each(Object.keys(CONTEXT))(
    "fails (strict mode) when `%s` is missing",
    (missing) => {
      const context: Record<string, string> = { ...CONTEXT };
      delete context[missing];
      expect(() => compile(template)(context)).toThrow();
    }
  );

  it("HTML-escapes values", () => {
    const html = compile(template)({ ...CONTEXT, name: "<script>x</script>" });
    expect(html).not.toContain("<script>x</script>");
  });
});
