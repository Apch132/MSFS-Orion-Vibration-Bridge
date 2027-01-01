# Distribution security qualification — v1.1.0

Distribution remains on hold pending investigation of antivirus reports. Do not treat successful tests, checksums or a clean dependency audit as a malware verdict.

Original release artifact SHA-256: 4ce25db36e856308534caec8a2cc6ea75f031fd32ec797fd3daa91acb88217d1. Original executable hashes:

- NSIS: fc08c5615f3cc29b51f09f9b68b8bbba283e29b32e420b5c4a28c576549ccfc2
- CLI: 77ecd657da3f5faea639c85c078f1c2c059d5d3e21668fc96b6aaf8264a872ad

The original CLI PE code section matches the official Node.js 22.24.0 executable exactly; the read-only data section differs by one byte (SEA activation marker). The certificate directory references an invalid WIN_CERTIFICATE header. This is a packaging anomaly, not proof of the cause of the detections. The library version 6.26.3 uses postject for the SEA injection; version 6.27.0 still uses the same approach and has no verified fix for this issue. See https://github.com/nodejs/postject/issues/75 for a related upstream discussion.

The development dependency fixes bring semver to 7.8.6 and tar to 8.2.4. No functional source or packaging strategy is changed. The qualification workflow records independent SHA-256 and Windows Authenticode status for the CLI, installed sidecar, installed native launcher, NSIS installer and the build-host Node executable. Microsoft Defender is queried without changing its configuration, and any detected threat blocks candidate artifact publication. A disabled or unavailable Defender must not be reported as a successful scan.

Submit the original Microsoft-detected installer to Microsoft Security Intelligence as a software developer, with the original SHA-256, source tag, build logs and results. Submit the CLI to Gridinsoft for review. Obtain vendor assessment and record the actual results for each exact candidate file before public distribution. Never disable protection or modify binaries solely to change scanner decisions. A legitimate code-signing certificate and upstream support for valid PE metadata are separate follow-up work.

No release is created or modified by this workflow.
