<!-- CODEGRAPH_START -->
## CodeGraph

In repositories indexed by CodeGraph (a `.codegraph/` directory exists at the repo root), reach for it BEFORE grep/find or reading files when you need to understand or locate code:

- **MCP tool** (when available): `codegraph_explore` answers most code questions in one call — the relevant symbols' verbatim source plus the call paths between them, including dynamic-dispatch hops grep can't follow. Name a file or symbol in the query to read its current line-numbered source. If it's listed but deferred, load it by name via tool search.
- **Shell** (always works): `codegraph explore "<symbol names or question>"` prints the same output.

If there is no `.codegraph/` directory, skip CodeGraph entirely — indexing is the user's decision.
<!-- CODEGRAPH_END -->

## Project context (read first)

1. `PROJECT.md` is the short, current overview of K4: features, folders, what's done and not done. Read it before reviewing or changing code.
2. Feature details: `docs/docs/features/` (index `features/README.md`). Architecture, DB, security: `docs/docs/architecture/`.
3. **Before any review or audit**, read `docs/docs/audits/settled-findings.md`. Don't report anything listed there unless the code it names has changed.
4. The big docs can lag the code. Check the code before calling a doc's "bug" current.
5. When a finding turns out to be by design or gets fixed, add it to `settled-findings.md` in the same change. When a feature changes, update `PROJECT.md` and its feature doc.
