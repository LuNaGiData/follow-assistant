# Platform limitations

## Instagram and TikTok

These integrations use a dedicated local Chrome profile and browser automation. They are not official follow APIs. Platform permission/compliance has not been established; a project disclaimer does not establish it.

Instagram layouts can change. Some lists are only partially available. Filters require readable evidence and do not infer a person's location or musical interests. A five-second pause is a timing setting, not a published safe rate or permission from Instagram.

TikTok login has encountered “Maximum attempts reached” in the app browser while Safari worked. The cause remains unresolved. Do not present TikTok as a reliably supported public integration.

Review the current platform terms before any live use or distribution:

- https://help.instagram.com/581066165581870/
- https://www.tiktok.com/legal/

## YouTube

YouTube uses the official Data API, but API availability alone does not establish that a specific use complies with YouTube policies.

Create your own Google Cloud project, enable the YouTube Data API, configure the OAuth audience/test users as required, and create a Desktop OAuth client. Choose **YouTube setup** in the app and select the client JSON. Connect, select the intended channel and verify it before any subscription action.

The requested scope is `https://www.googleapis.com/auth/youtube.force-ssl`. It grants broad YouTube access beyond the channel/subscription operations currently used by this app. Read Google's consent screen. Reducing the scope and completing public OAuth, privacy and verification requirements remain publication work.

OAuth credentials and tokens are stored under `.local/youtube/`. Never share them. Other channels' subscriber lists are not available through this integration.

- https://developers.google.com/youtube/terms/developer-policies
- https://support.google.com/youtube/answer/3399767
