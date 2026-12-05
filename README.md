# Gumtree Quote Helper for Firefox

**A personal-use Firefox browser extension for streamlining Gumtree quote requests with controlled form filling, submission tracking, configurable delays, and duplicate prevention.**

Gumtree Quote Helper is a lightweight Firefox extension designed to simplify the process of submitting *Request a Quote* forms on [Gumtree](https://www.gumtree.com/).

It automates repetitive browser interactions, helps manage multiple quote requests, and maintains a local history to reduce accidental duplicate submissions.

> **Personal Project:** This extension was developed exclusively for personal use and experimentation. It is not an official Gumtree product, commercial service, or publicly supported automation platform.

---

## Features

- **Gumtree Quote Automation:** Automates the repetitive process of interacting with Request a Quote buttons on Gumtree service listings.
- **Automatic Form Filling:** Populates available name, phone number, email, and message fields.
- **Configurable Request Limits:** Set the maximum number of quote requests per run (1–10).
- **Randomized Delays:** Configure minimum and maximum intervals between submissions.
- **Dry Run Mode:** Test form detection and automatic form filling without submitting the request.
- **Duplicate Prevention:** Uses listing IDs and content fingerprints to identify previously processed listings.
- **Persistent Local History:** Maintains a local ledger of pending, sent, and unverified requests.
- **Submission Verification:** Checks for visible success indicators after form submission.
- **Automatic Navigation:** Handles navigation between listing pages and quote forms.
- **Stop Control:** Allows the user to stop an active operation.
- **Diagnostic Tool:** Provides information about listing cards, form fields, and relevant page elements for troubleshooting.
- **Captcha Detection:** Stops automation when a visible CAPTCHA is detected. CAPTCHA challenges must be completed manually.

## How It Works

The extension operates directly within Firefox and interacts with the Gumtree website.

1. Detects eligible service listings containing a Request a Quote button.
2. Identifies each listing using its URL-based ID and content fingerprint.
3. Checks the local ledger to prevent processing previously recorded listings.
4. Opens the quote form and fills in the available fields.
5. Validates the form before submission.
6. Records the listing status to reduce the risk of duplicate requests.
7. Waits for the configured delay before processing another listing.
8. Returns to the listing page and continues until the configured limit is reached or the operation is stopped.

The extension uses browser-native APIs and DOM interaction rather than an external automation server.

## Configuration

| Setting | Description |
|---|---|
| Name | Optional contact name |
| Phone | Contact phone number |
| Email | Optional email address |
| Message | Custom quote request message |
| Maximum Requests | Between 1 and 10 |
| Minimum Delay | Between 15 and 300 seconds |
| Maximum Delay | Between the minimum delay and 300 seconds |
| Dry Run | Fill the form without submitting it |

Configuration and request history are stored using Firefox's local extension storage.

## Installation

This project is intended for personal installation in Mozilla Firefox.

### 1. Download the Project

Clone the repository:

```bash
git clone https://github.com/haj-mirza-mmd/gumtree-quote-firefox.git
```

Or download the ZIP archive and extract it.

### 2. Open Firefox Debugging

Navigate to:

```text
about:debugging#/runtime/this-firefox
```

### 3. Load the Extension

1. Select **This Firefox**.
2. Click **Load Temporary Add-on**.
3. Navigate to the project directory.
4. Select `manifest.json`.

The extension should now appear in Firefox.

**Note:** Temporary add-ons are removed when Firefox restarts. Load the extension again when needed.

### 4. Grant Website Access

If the extension cannot interact with Gumtree:

1. Open `about:addons`.
2. Find Gumtree Quote Helper.
3. Open its permissions settings.
4. Enable access to `gumtree.com`.

## Usage

1. Open a Gumtree service listing or search results page.
2. Click the Gumtree Quote Helper extension icon.
3. Enter your contact information.
4. Write your custom quote request message in English.
5. Configure the request limit and delay intervals.
6. Enable **Dry Run** for the initial test.
7. Click **Start**.
8. Review the form and verify the behavior before using normal submission mode.

The extension provides an on-page status indicator and a stop button while running.

## Duplicate Prevention and Request Tracking

One of the important design considerations is avoiding accidental repeated quote requests.

The extension uses a local ledger with the following states:

| Status | Meaning |
|---|---|
| `pending` | Listing reserved before submission |
| `sent` | Submission confirmed |
| `unverified` | Submission outcome could not be confirmed |

Listing identification uses:

- The numeric listing ID extracted from the listing URL.
- A content fingerprint based on the listing title, services, and location metadata.

A write-ahead record is created before clicking the final submission button. This helps prevent accidental resubmission if navigation or browser interruptions occur.

**Important:** An unverified submission is treated as potentially completed to reduce the risk of sending the same request twice.

## Troubleshooting

### Extension cannot connect to Gumtree

Refresh the Gumtree page and try again.

### Request a Quote buttons are not detected

Open the diagnostic panel and select **Diagnose**.

The diagnostic output includes:

- Detected listing cards.
- Listing IDs and titles.
- Relevant `data-q` attributes.
- Visible form fields.
- Available submission buttons.

### Form submission is not confirmed

The website may have changed its form structure, introduced additional required fields, or displayed an error.

Check the form manually before restarting the extension.

### CAPTCHA detected

The extension stops when it detects a visible CAPTCHA challenge. Complete the challenge manually where permitted.

---

## Technical Information

| Component | Technology |
|---|---|
| Platform | Mozilla Firefox |
| Extension Architecture | WebExtensions |
| Manifest | Manifest V3 |
| Programming Language | JavaScript |
| User Interface | HTML5 and CSS3 |
| Storage | Firefox `storage.local` API |
| Website Integration | Content Scripts and DOM Interaction |
| Background Processing | Firefox Background Script |

### Project Structure

```text
gumtree-quote-firefox/
│
├── manifest.json
├── background.js
├── content.js
├── popup.html
├── popup.js
├── styles.css
└── README.md
```

## Permissions and Privacy

The extension requests access to:

- `storage`: To save configuration, execution state, and local request history.
- `https://www.gumtree.com/*`: To interact with Gumtree listing pages and quote forms.

The project does not implement an external backend, cloud database, or third-party API integration.

Contact information and request history are stored in Firefox's local extension storage.

**Security recommendation:** Do not use shared or untrusted browser profiles when storing personal contact information.

## Limitations

- Designed specifically for the Gumtree website structure.
- Changes to Gumtree's HTML or DOM may affect functionality.
- Requires Firefox with Manifest V3 WebExtensions support.
- Does not bypass CAPTCHA or website security mechanisms.
- Submission confirmation depends on visible website behavior.
- Does not guarantee that Gumtree accepts or delivers a request.
- Intended for controlled personal use, not bulk messaging or commercial lead generation.

## Disclaimer

Gumtree Quote Helper is an independent personal project and is not affiliated with, endorsed by, or officially connected to Gumtree.

Gumtree is a trademark of its respective owner.

Users are responsible for ensuring that their use of this extension complies with Gumtree's applicable Terms of Use, policies, and local laws.

The extension is provided as-is, without guarantees of compatibility, availability, or successful submission.

## Project Scope

This repository documents a personal browser automation project developed to reduce repetitive manual interactions with Gumtree's quote request forms.

It is shared for technical reference, personal experimentation, and educational purposes.

---

**Project:** Gumtree Quote Helper  
**Platform:** Firefox  
**Version:** 3.1.0  
**Project Type:** Personal Browser Automation Tool  
**Status:** Personal Use
