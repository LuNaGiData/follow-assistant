# Local data management

The app writes account data under `.local/` in its project directory. Keep the directory on a trusted local machine and out of shared folders and public archives.

| Location | Contents |
| --- | --- |
| `.local/profiles.json` | Saved Instagram account selection and candidates |
| `.local/history.json` | Account-specific action history and diagnostic details |
| `.local/source-lists.json` | Cached source lists |
| `.local/follower-snapshots.json` | Imported follower snapshots used for metrics |
| `.local/last-profile-check.json` | Diagnostic profile-control information |
| `.local/chrome/` | Instagram browser session, cookies and local browser data |
| `.local/tiktok/` | TikTok settings, history and browser session |
| `.local/youtube/` | YouTube settings, history and OAuth client/token files |

## Clearing data

“Clear list” removes candidates from the app's saved list. It deliberately keeps action history to prevent repeated clicks.

For a complete local reset, stop the run, close the app and its dedicated browser, and back up anything you need before deleting `.local/`. This removes the app's duplicate-prevention history as well as local account sessions. Re-importing the same candidates after a reset can make previously processed profiles eligible again.

Deleting `.local/` does not delete Instagram/TikTok/YouTube account data, undo follows, delete the original export in Downloads or revoke an OAuth grant at Google.

To disconnect YouTube fully, also remove the app's access through your Google account's third-party connections settings. Do not publish the OAuth files to let other users share your authorization; each user needs their own setup.

There is currently no unified in-app “delete all account data” control or automatic retention policy.
