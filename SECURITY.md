# Security notes

Never include `.local/`, browser profiles, exports, OAuth tokens, client credentials, passwords or real account logs in commits, screenshots or issues. Ignore rules are a precaution, not a substitute for checking the files being published.

Do not post a suspected vulnerability with credentials or personal data in a public issue. A private reporting contact must be configured before this project is published. Until then, keep security findings in the local review.

If an active secret is accidentally published, revoke or rotate it first. Removing a file in a later commit does not erase it from history or from copies made by others.

The browser integrations and OAuth flow are experimental. Account verification, persistent action history and stop controls reduce specific mistakes; they do not guarantee security, platform permission or uninterrupted operation.
