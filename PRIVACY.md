# GogoTab Privacy Policy

Effective date: December 25, 2026

GogoTab (the "Extension") is a Chrome tab organization and restoration tool developed and maintained by 1018ji. This policy explains how the Extension handles and protects user data.

## 1. Data We Process

### 1.1 Stashed tab data (web history)

When you use the stashing feature or import a backup, the Extension stores the following information locally to create and restore your tab list:

- Titles, URLs, creation times, and stash times of stashed tabs;
- Group names, group creation and update times, collapsed state, and locked state;
- Pinned state of tabs;
- Trash entries for groups and tabs, including deletion times and original group and tab positions.

The Extension **does not** read page content, form data, input history, images, audio, video, or other content within web pages, and it does not inject content scripts into pages.

### 1.2 Extension settings

The Extension stores your preferences locally, including duplicate URL skipping, skipping pinned tabs, whether restored groups open in a new window, whether single restored tabs open in the background, toolbar icon click behavior, URL display format, and backup settings.

### 1.3 WebDAV configuration (authentication information, only when you provide it)

If you configure WebDAV automatic backup, the Extension stores locally:

- The WebDAV directory URL;
- Optional username and password;
- Backup interval, whether automatic backup is enabled, the last backup or attempt time, the last error message, and the last backup filename.

Your username and password are used only to access the WebDAV server you configure.

### 1.4 Data we do not collect

The Extension does not collect personally identifiable information, health information, financial or payment information, personal communications, location information, or user activity (clicks, mouse, or keyboard input). It does not include advertising, analytics, or user profiling services.

## 2. How We Use Data and Limited Use

The data above is used only to provide the following user-facing features:

- Stashing tabs into local groups for later restoration;
- Searching, editing, pinning, locking, drag-and-drop organizing, collapsing, deleting, and restoring from the trash;
- Importing and exporting your own backups;
- Running WebDAV automatic and manual backups according to your settings.

The Extension's use of user data complies with the Chrome Web Store User Data Policy, including the Limited Use requirements. Specifically:

- We do not sell, rent, or use data for advertising;
- We do not use data for creditworthiness, lending, or analytics unrelated to the Extension's features;
- We do not use data to determine creditworthiness or for other purposes related to user benefits;
- We do not disclose data to third parties except as necessary to provide these features, with user consent, as required by law, or for security investigations permitted by policy;
- We do not use user data for purposes not described in this policy. If uses change, we will update this policy and obtain consent again where required.

## 3. Where Data Is Stored

### Local storage

By default, all stashed data, settings, and WebDAV configuration are stored only in the current Chrome user's `chrome.storage.local` and are not sent to the developer or any third-party server.

### WebDAV uploads triggered by you

Only after you actively save WebDAV configuration, enable automatic backup, or click "Back Up Now" will the Extension upload a backup JSON file to **the WebDAV server you specify**.

The upload includes groups and their tab titles, URLs, creation times, pinned/locked/collapsed state, and trash entries. Backups do not include Extension settings or WebDAV credentials.

Backup files are unencrypted JSON. Data is encrypted in transit only when HTTPS is used; plain HTTP provides no transport encryption. WebDAV usernames and passwords are sent to your configured server in Basic Auth request headers, and Base64 encoding is not encryption. Use only WebDAV services you trust and prefer HTTPS. That server is selected and managed by you, and its handling of data is governed by your configuration and the server provider's policies. The developer cannot access backups stored on that server.

### Import and export

Exported backup files are downloaded to your local computer and are yours to keep and share. Imported files are read only locally and are not uploaded to the developer.

## 4. Third-Party Sharing

- The Extension does not sell, trade, or share user data with unrelated third parties;
- The Extension contains no advertising SDKs, analytics SDKs, or tracking beacons;
- The "GitHub" link and the local sponsor dialog in the top bar open external pages or local payment QR images only when you actively click them. GitHub's privacy policy applies when you open GitHub pages;
- Site icons are displayed through Chrome's built-in favicon API, which may request favicons according to Chrome's own behavior. The Extension does not obtain your browsing history for any other purpose.

## 5. Permissions

| Permission | Purpose |
| --- | --- |
| `tabs` | Read tab titles and URLs, close tabs when stashing, and create tabs when restoring |
| `storage`, `unlimitedStorage` | Store groups, tabs, trash, settings, and WebDAV configuration locally |
| `contextMenus` | Provide right-click menu actions for stashing and opening the list |
| `favicon` | Display site icons through Chrome's local favicon API |
| `alarms` | Run backups at the configured interval when WebDAV automatic backup is enabled |
| Optional HTTP/HTTPS host permissions | Requested only for the server you enter when saving WebDAV configuration, used to upload backups |

## 6. Retention and Deletion

- Local data remains in the current Chrome user profile until you delete it, empty the trash, remove groups, or uninstall the Extension;
- You can empty the trash or delete groups and tabs within the Extension, or clear the Extension's data or uninstall it to remove all local data;
- The trash is designed to keep at most the 100 most recent entries, removing older entries when the limit is exceeded;
- Exported backup files and backups uploaded to a WebDAV server you manage are under your control. Uninstalling the Extension does not automatically delete these external copies.

## 7. Security

The Extension does not load remote code, inject scripts into web pages, or upload data to the developer's servers. Keep your computer, Chrome profile, exported backups, and WebDAV credentials secure. When using HTTP WebDAV or an untrusted WebDAV service, data transmission and storage security cannot be guaranteed.

## 8. Children

The Extension is not directed to children under 14 and does not knowingly collect personal information from children.

## 9. Policy Updates

If this policy changes, it will be updated on this page with a new effective date. Significant changes will be noted in the Extension or on the project page.

## 10. Contact

For questions about this privacy policy or data handling:

- Email: hyy126126@126.com
- Repository: https://github.com/1018ji/GogoTab
