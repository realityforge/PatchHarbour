# Architecture Notes

## Git

- All changes must land through pull requests; do not push changes directly to
  the default branch.

## Non-Negotiable CI Parity

- `.github/workflows/ci.yml` is the source of truth for required checks. Before
  claiming code is ready, read that workflow and run the same checks locally.
- If a CI check cannot be run locally, state exactly which check was not run and
  why. Do not claim the code passes CI unless every required check has passed.
