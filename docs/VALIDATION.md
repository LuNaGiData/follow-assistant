# Validation record

Checked on 15 December 2026. These results describe the tested setup, not a general reliability or security guarantee.

## Fresh source installation on the development Mac

- Exported the tracked source into a new temporary directory without `.local/`, dependencies or account files.
- Generated a lockfile from the npm registry and installed it using `npm ci --ignore-scripts`.
- Installed Playwright 1.62.1, playwright-core 1.62.1 and the optional macOS fsevents dependency.
- npm reported no known advisories for the installed dependency tree at the time of this check.
- Created a separate Python 3.12.0 environment; Tk 8.6 was available.
- Ran the regular JavaScript tests: 51 passed; one optional browser fixture disabled by default.
- Ran the Python isolation tests: 3 passed.
- Started the offline demo from the fresh source copy and separate Python environment through a temporary local launcher.
- Inspected and captured `docs/screenshots/demo.jpg`: fictional profiles, visible DEMO DATA label, no connected account.

## Browser fixture limitation

An attempt to run the optional browser fixture locally with system Chrome failed during browser startup (process aborted; process termination also reported EPERM). The fixture assertions did not run in that attempt. This does not establish a defect in profile detection or a successful browser test.

The optional fixture now uses Playwright's installed Chromium, matching the documented setup and the GitHub workflow. Its requests are intercepted with synthetic HTML; it does not send follows to Instagram. The independent [GitHub Actions run](https://github.com/LuNaGiData/follow-assistant/actions/runs/49556177646) passed all 52 JavaScript tests, including the Chromium fixture, and all 3 Python isolation tests. An initial run exposed missing UTF-8 encoding in the synthetic page; that fixture was corrected before the successful run.

## Still not verified

- Installation on another Mac, Windows or a Linux desktop.
- A self-contained, signed or notarized macOS installer.
- Current live platform layout compatibility or platform permission/compliance.
- Reliable TikTok login or a public YouTube OAuth deployment.
- The claim that a follow caused a follow-back or a business outcome.

No live follows were sent as part of this validation.
