# Phase Rules: evaluation.checklist

- Evaluate against the canonical spec, git diff, and verification evidence.
- Confirm out-of-scope work was not added.
- Confirm test coverage or explicit gaps.
- Confirm generated artifacts are in sync when source contracts/schema changed.
- Confirm secret/log safety.
- A `Failed` or `Blocked` verdict stops PR creation unless the user explicitly accepts the risk.
- When reporting an iOS Simulator smoke run, include the tested SHA, device/runtime when available, expected and observed screens, verdict, and links to that exact Actions attempt and its evidence archive with the retention period. Inspect the screenshots and logs before reporting. Distinguish a direct login screen from a verified tap. Report missing evidence or skipped steps explicitly. A failed setup does not establish an app failure. Keep native builds, real login and physical-device results separate.
