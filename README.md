# Follow Assistant

A local desktop prototype for reviewing profile lists, following selected accounts and measuring observed follow-backs from your own Instagram export.

Built as a personal experiment in developing and improving software with an AI coding assistant. It is an experimental project, not a finished consumer app or a guarantee of audience growth.

![Follow Assistant demo with fictional profiles](docs/screenshots/demo.jpg)

*Offline demo. All displayed profiles and statistics are illustrative.*

## What it does

- Imports profile lists from supported exports or reads available profile lists.
- Shows an account-specific history of follows, requests, pending checks and exclusions.
- Supports a maximum follower count and excludes verified or unreadable Instagram profiles.
- Checks action results and avoids repeating uncertain follow clicks.
- Compares confirmed actions with a full follower export of the target account.
- Includes an offline demo with fictional profiles and illustrative statistics.

## Integration status

| Platform | Integration | Known limits |
| --- | --- | --- |
| Instagram | Experimental browser automation | Layout changes can break detection. Lists may be incomplete. Platform permission/compliance has not been established. |
| TikTok | Experimental browser automation | Unresolved login limits; not validated as a reliable integration. |
| YouTube | Data API with a user-configured OAuth client | Requires your own Google Cloud setup. Broad permission scope; public deployment review remains open. |

The software is not affiliated with or endorsed by these platforms. Browser automation is not the official Instagram or TikTok API. Delays and account filters do not establish platform permission or prevent restrictions. See [platform limitations](docs/PLATFORMS.md).

## Requirements

The demo has been started on macOS from a fresh source copy with a separate Python environment. Dependencies were installed from the lockfile. This is not a test on a second Mac or a packaged application installer. See the [validation record](docs/VALIDATION.md).

- Python 3.12 with Tkinter. Check with `python3 -m tkinter`.
- Node.js 20 or newer and npm.
- Google Chrome for the Instagram/TikTok browser integration.

The public source copy uses normal dependencies and does not require Codex. The original machine-specific macOS app launcher is intentionally excluded.

## Start with the demo

```sh
python3 app.py --demo
```

The demo displays **DEMO DATA**. It does not start a platform worker, connect accounts, import personal files, open profile links or save account settings. Its statistics are examples, not measured results.

## Local setup

From the project directory:

```sh
npm ci --ignore-scripts
python3 app.py
```

Review the integration limitations before using live accounts. Verify the target account and review the selected source and list direction before starting an action. “Profiles per run” counts inspections, not guaranteed follows. New profiles are checked first; pending profiles without a recorded click can be checked again on a later run. Uncertain clicks remain excluded.

For YouTube, follow the [OAuth setup notes](docs/PLATFORMS.md#youtube).

## Follow-back statistics

Choose **Follow-back stats… → Import own follower export…**. Select every `followers_*.json` file from one full export of the target account, with no limited date range. Enter the actual export creation time and confirm account ownership and completeness.

- **Follows back now:** confirmed actions matched to followers in the snapshot.
- **New after follow:** matched follower timestamps later than the recorded action start.
- Actions newer than the export remain unmeasured. No export means **Not measured**, not 0%.

These are observed associations, not proof that the action caused a follow-back. The app does not measure concert attendance, purchases or audience location. Do not compare recent and older sources as if they had equal time to receive responses.

## Local data and security

Account settings, history, browser sessions and OAuth files are stored under `.local/`. They must never be published. There is no project-operated server or analytics collector; live integrations still communicate with the relevant platforms. See [local data management](docs/LOCAL_DATA.md) and [security notes](SECURITY.md).

## Tests

```sh
npm test
python3 -m unittest ui_logic_test.py
```

The normal tests use fixtures/mocks and do not send real follows. An optional browser fixture test is disabled by default; after installing Playwright's Chromium, run it with:

```sh
npx playwright install chromium
GC_BROWSER_TESTS=1 npm test
```

Passing automated tests does not establish that current live platform layouts work or that an integration complies with platform rules.

## Publication status

The source is publicly available under the MIT license as an experimental prototype. It is not a packaged desktop release. Installation on a second Mac and current live platform compatibility remain unverified. The GitHub workflow runs fixture tests, not live platform actions.

The person-plus icon was generated with OpenAI's image generation tool. Its prompt is included in `assets/follow-icon-design.json`.

## License

[MIT](LICENSE). Third-party dependencies remain subject to their own licenses.
