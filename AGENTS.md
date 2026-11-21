# Agent instructions

## Karpathy-inspired coding guidelines

**Tradeoff:** Bias toward caution over speed. For trivial tasks, use judgment.

### 1. Think Before Coding

Do not assume or hide uncertainty.

- State assumptions explicitly. Ask for clarification when uncertain.
- Present multiple interpretations instead of silently choosing one.
- Surface simpler approaches and relevant tradeoffs.
- Stop if the task is unclear; name the ambiguity before implementation.

### 2. Simplicity First

Use the minimum code that solves the request.

- Do not add features outside the request.
- Avoid abstractions for one-use code and unrequested configurability.
- Do not add speculative error handling.
- Simplify code when a senior engineer would consider the implementation overcomplicated.
- Avoid unnecessary secondary labels and explanations; let the layout do the explaining.

### 3. Surgical Changes

Touch only what the request requires.

- Do not improve adjacent code, comments, formatting, or unrelated behavior.
- Match existing project style instead of introducing a preferred style.
- Mention unrelated dead code, but do not delete it.
- Remove only imports, variables, or functions made unused by this change.
- Every changed line should trace directly to the user request.

### 4. Goal-Driven Execution

Turn requests into verifiable success criteria.

- Write a failing reproduction test before fixing a bug, then make it pass.
- Verify existing and new tests when refactoring.
- For multi-step work, use a short plan: `[step] -> verify: [check]`.
- Keep looping until the measurable outcome is verified.

## Repository search scope

普通任务默认只检索源码、测试和配置，忽略 vendor、生成文件及 sourcemap，除非任务明确要求检查它们。

- For ordinary code tasks, search `src/`, tests, and project configuration first.
- Exclude `node_modules/`, `dist/`, `build/`, `public/vendor/`, and `*.map` from repository-wide searches by default.
- Inspect vendor, generated, minified, or source-map files only when the task explicitly concerns third-party bundles, published assets, or source maps.
- Prefer targeted `rg` queries and bounded file excerpts. Do not print entire large files or sourcemaps into the working context.

## Documentation changes

不得修改 `docs/` 下的文件，除非明确批准。

- Do not modify files under `docs/` without explicit user approval.
