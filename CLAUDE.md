# nwsnotes

## Testing
- Unit tests for `shared/` use Vitest (`shared/test/`). They take about a second: run them with `npm run test:unit` after changing anything in `shared/src/`.
- After a change, run only the e2e tests that cover what changed (e.g. `npx playwright test settings.spec.ts` from `e2e/`), not the full suite. The full suite takes about 10 minutes.
- Never run the full suite locally, including before opening a pull request. It runs automatically on GitHub when a pull request is opened or updated (`.github/workflows/test.yml`); check that run's result instead.

## Pull requests
- After opening a pull request, always watch it straight away (subscribe to its activity) without asking.
- When the test run on GitHub fails, find the cause, fix it, and push the fix to the pull request's branch. Keep doing this until the checks pass.
- Fix the code or the test properly. Never skip or disable a test to make the run pass.

## Answers
- Whenever an answer lists options, questions, decisions or points to choose between, label every item so it can be referred to: number the main points (1, 2, 3) and letter the sub-points under each (a, b, c). Never use unlabelled bullets for such lists.
