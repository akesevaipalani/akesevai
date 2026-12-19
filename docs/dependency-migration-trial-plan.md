# Dependency migration trial

This branch is an isolated CI-only compatibility experiment.

- Baseline locked dependencies are installed first.
- Mongoose 9.13.6 and @grpc/grpc-js 1.14.5 are trial-installed in the ephemeral GitHub Actions runner with `--no-save --package-lock=false`.
- The repository package manifest and lockfile are not intentionally changed by the trial install.
- CI checks the resolved dependency tree, backend syntax, test suite, frontend build, and post-trial npm audit.
- No production or staging environment, database, secrets, deployment, or merge is used.
