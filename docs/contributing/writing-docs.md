# Writing docs

How to keep `docs/` useful and accurate.

## Principles

- **Docs change with code.** If a pull request changes behaviour, configuration, commands or structure, it updates the page that describes it, in the same pull request.
- **One home per fact.** Describe something fully in one page and link to it from the others. Environment variables live in [the reference](../reference/environment-variables.md), so other pages link there.
- **Explain why.** The code shows what. Docs record the reasoning, the trade-off, and the failure you'll see if you get it wrong.
- **Point at source files** with paths in backticks, such as `src/app.setup.ts`. Paths are relative to the repository root.
- **Show commands and code that work.** Copy them from a real run.
- **Write plainly.** Short sentences, active voice, and no filler. Say what a thing does and when to use it. Skip adjectives that don't carry information.

## Where things go

| Folder             | Purpose                                              | Voice                    |
| ------------------ | ---------------------------------------------------- | ------------------------ |
| `getting-started/` | Orientation and first run                            | tutorial                 |
| `architecture/`    | How and why the system works                         | explanation              |
| `guides/`          | Step-by-step tasks, such as "add a feature module"   | how-to                   |
| `reference/`       | Lookup tables: variables, scripts, routes, schema    | dry, complete, scannable |
| `operations/`      | Running it: deploy, Docker, CI, security, monitoring | runbook                  |
| `contributing/`    | Working on the repository itself                     | process                  |
| `adr/`             | Decisions that are hard to reverse                   | record                   |

Keep each page to one purpose. If a guide turns into explanation, move the explanation to `architecture/` and link to it.

## Format

- Plain Markdown (CommonMark plus GitHub tables). No MDX, no custom components.
- One `# H1` per file, matching its topic, followed by a one or two line summary.
- Headings in sentence case. Don't skip levels.
- **Relative links** between pages (`../guides/testing.md`), with `#anchors` where useful. Never absolute GitHub URLs for in-repo pages.
- Fenced code blocks always have a language: `bash`, `ts`, `sql`, `json`, `yaml`, `text` or `mermaid`.
- Tables for reference data, prose for reasoning, checklists for procedures.
- Name files in lowercase kebab-case.

## Diagrams

Use [Mermaid](https://mermaid.js.org/) fenced blocks. GitHub renders them, so there are no image files to keep in sync.

- Draw a diagram when it shows something prose can't do well: an order of steps, a decision, a set of relationships. Don't add one to decorate a page.
- Keep it small. If it needs more than about a dozen nodes, split it or use a table.
- Put text in double quotes when a label contains punctuation, and use `<br/>` for line breaks.
- Use `sequenceDiagram` for who-calls-whom over time, `flowchart` for decisions and pipelines, and `erDiagram` for tables.
- Check that it renders before you commit. With the Mermaid CLI: `npx -p @mermaid-js/mermaid-cli mmdc -i diagram.mmd -o diagram.svg`.

## Add a page

1. Create it in the right folder.
2. Link it from [`docs/README.md`](../README.md).
3. Link to it from the pages that should lead there.
4. Run the link check below.

## Check links

Docs rely on relative links and heading anchors, which break silently when files or headings are renamed. Before committing docs changes, check that every relative link points to an existing file and that every `#anchor` matches a heading. GitHub lowercases the heading, drops punctuation and joins words with hyphens.

Any Markdown link checker works. This one-off Node script checks both the file and the anchor of each link:

````bash
node --input-type=module -e '
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
const walk = (d) => readdirSync(d).flatMap((f) => {
  const p = join(d, f);
  return statSync(p).isDirectory() ? walk(p) : p.endsWith(".md") ? [p] : [];
});
const slug = (h) => h.trim().toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, "").replace(/\s/g, "-");
const anchors = (file) => {
  const out = new Set();
  let fenced = false;
  for (const line of readFileSync(file, "utf8").split("\n")) {
    if (line.startsWith("```")) fenced = !fenced;
    const m = !fenced && line.match(/^#{1,6}\s+(.*)$/);
    if (m) out.add(slug(m[1].replace(/`/g, "")));
  }
  return out;
};
let bad = 0;
for (const file of [...walk("docs"), "README.md", "CONTRIBUTING.md", "SECURITY.md"]) {
  const text = readFileSync(file, "utf8").replace(/```[\s\S]*?```/g, "");
  for (const [, target, hash] of text.matchAll(/\]\(([^)#\s]*)(#[^)]*)?\)/g)) {
    if (/^(https?:|mailto:)/.test(target)) continue;
    const path = target ? resolve(dirname(file), target) : resolve(file);
    if (!existsSync(path)) { console.log(`${file}: broken link ${target}`); bad++; continue; }
    if (hash && path.endsWith(".md") && !anchors(path).has(hash.slice(1))) {
      console.log(`${file}: missing anchor ${target}${hash}`); bad++;
    }
  }
}
process.exit(bad ? 1 : 0);
'
````

## Keep it accurate

When you change one of these, update the matching page.

| You changed                              | Update                                                                                    |
| ---------------------------------------- | ----------------------------------------------------------------------------------------- |
| `src/configs/*` or `.env.example`        | [Environment variables](../reference/environment-variables.md)                            |
| `package.json` scripts                   | [Scripts](../reference/scripts.md), [Makefile](../reference/makefile.md)                  |
| `Makefile` targets                       | [Makefile](../reference/makefile.md)                                                      |
| A controller, route or the global prefix | [Routes and endpoints](../reference/routes.md)                                            |
| An entity or migration                   | [Database schema](../reference/database-schema.md)                                        |
| Rate limits, fail mode or IP handling    | [Rate limiting](../architecture/rate-limiting.md), [Security](../operations/security.md)  |
| Auth flows, token lifetimes or roles     | [Authentication](../architecture/authentication.md)                                       |
| Cache keys or behaviour                  | [Caching](../architecture/caching.md)                                                     |
| Queue settings or jobs                   | [Queues](../architecture/queues.md)                                                       |
| `Dockerfile` or `docker-compose.yaml`    | [Docker](../operations/docker.md)                                                         |
| `.github/workflows/*`                    | [CI/CD](../operations/ci-cd.md)                                                           |
| Helmet options, CORS or trust proxy      | [Security](../operations/security.md)                                                     |
| Logging, tracing or health probes        | [Observability](../operations/observability.md)                                           |
| Test setup or helpers                    | [Testing](../guides/testing.md)                                                           |
| Node or pnpm versions                    | [Configuration files](../reference/configuration-files.md#version-pins), the README badge |

## Formatting on commit

`lint-staged` runs `ultracite fix` on staged `.md` files as well. If it rewrites a file, stage the result and commit again.
