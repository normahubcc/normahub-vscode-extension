# Changelog

All notable changes to `normahub-ai-gateway` are documented in this file.

## [1.1.1] - 2026-12-05

### Security

- Stop reading `OPENAI_API_KEY` as a fallback so third-party OpenAI keys are
  never sent to NormaHub unexpectedly.
- Replace plaintext API keys in generated project configuration files
  (`.cursorrules`, `.aider.conf.yml`, `.env.normahub.example`, etc.) with the
  safe placeholder `nr_hub_YOUR_API_KEY`.
- Shorten API key masking for short keys so secret characters are not exposed
  in UI diagnostics.

### Fixed

- Buffer SSE chunks across TCP boundaries and support `data:` frames without
  a trailing space in Playground streaming.
- Route network ping checks through configured `normahub.baseUrl` and classify
  non-2xx responses (404/500) as gateway errors.
- Avoid double slashes in gateway endpoint URLs and surface concise HTTP
  error details.
- Exclude `.test-dist/`, `test/`, `.github/`, `build_vsix.py`, and internal
  files in `.vscodeignore`.

### Testing & CI

- Extract pure modules (`src/lib/{config,http,sse,scaffold}.ts`) and add 26
  unit tests (`pnpm test`).
- Update GitHub Actions CI to use `pnpm` and run typecheck, unit tests, bundle
  build, and VSIX packaging.

## [1.1.0] - 2026-10-12

- Initial marketplace release with AI Playground, context menu code actions,
  project config generator, and SecretStorage key handling.
