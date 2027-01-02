# Qualification and publication

## Application runtime

The application, lockfile installs and SEA packaging stay on Node.js **22.24.0**. GitHub Actions may run their own internal Node 24 runtime. Those two runtimes are independent.

## Pull-request qualification

Workflow: `.github/workflows/qualify-windows.yml`

Triggers:

- pull requests targeting `main`, including forks
- manual `workflow_dispatch`

The job uses read-only `contents` permission. It does not publish a release and does not receive publication secrets.

Stable check name: `qualify`

The job installs locked dependencies, runs CLI and launcher tests, typechecks the launcher, builds the CLI, sidecar and NSIS installer, performs a silent install, verifies the embedded Node runtime, writes SHA-256 checksums and uploads qualification artifacts.

## Publication

Workflow: `.github/workflows/publish.yml`

Publication is **manual only**. A maintainer must:

1. Confirm the manifests, release notes and intended tag all use the same version.
2. Create the Git tag separately.
3. Run **Publish Windows release** with that version and the confirmation text `PUBLISH`.

The workflow checks that `package.json`, the launcher package, `tauri.conf.json`, the tag commit and `docs/RELEASE_NOTES_vX.Y.Z.md` agree. It rebuilds and qualifies the binaries, then creates the GitHub release.

A tag push does not publish. A pull request does not publish. The previous v1.1.0 path-filtered auto-publish workflow has been removed.

Do not publish from a fork pull request. The publish job is the only job with `contents: write`.

## Actions

| Action | Version | Commit |
|--------|---------|--------|
| `actions/checkout` | v6.1.0 | `d23441a48e516b6c34aea4fa41551a30e30af803` |
| `actions/setup-node` | v6.5.0 | `249970729cb0ef3589644e2896645e5dc5ba9c38` |
| `actions/upload-artifact` | v6.0.0 | `b7c566a772e6b6bfb58ed0dc250532a479d7789f` |
| `actions/download-artifact` | v7.0.0 | `37930b1c2abaa49bbe596cd826c3c89aef350131` |

These majors were requested for this change. Newer majors exist and were not adopted here. The Node 24 action runtime needs GitHub-hosted runners, which already meet that requirement.
