# HumanResume ATS Categorizer — Chrome Extension & macOS Launcher

A Manifest V3 Chrome extension and lightweight macOS installer/launcher (`ChromeExtn.app`) that evaluates job postings against your verified [`human-resume`](https://github.com/avinasharadya88/ai-skills) profile, calculates estimated ATS compatibility scores (`35 / 25 / 15 / 10 / 5 / 10`), and categorizes your job search based on rolling average ATS scores.

## Architecture

- **`Extension/`** — Google Chrome Manifest V3 extension:
  - `manifest.json`, `background.js`: Side Panel UI + toolbar action launcher.
  - `content/extractor.js`: Extracts job title, company, URL, and description from LinkedIn, Indeed, Greenhouse, Lever, Workday, Ashby, JSON-LD `JobPosting`, and generic web pages.
  - `lib/profile-parser.js`: Parses `human-resume` `candidate-profile.md` Markdown or JSON into a normalized candidate profile.
  - `lib/ats-engine.js`: Local deterministic ATS scorer using the `human-resume` rubric (Keywords 35, Relevant Experience 25, Responsibility Alignment 15, Tools 10, Education & Certifications 5, ATS Readability 10), rolling average calculator, and job tier categorizer (`Priority Apply`, `Tailor & Apply`, `Stretch / Gap Review`).
  - `lib/gemini-client.js`: Optional Hybrid AI mode using a user-supplied Gemini API key (stored locally in `chrome.storage.local`) with real-time live model discovery (`v1beta/models`), semantic ATS scoring, and natural-prose tailored resume drafting.
  - `sidepanel.html`, `sidepanel.css`, `sidepanel.js`: Chrome Side Panel UI with **Analyze**, **Pipeline & Avg** (with CSV export), and **Profile & AI** tabs.
- **`ChromeExtn/`** — Lightweight macOS SwiftUI installer & launcher (`ChromeExtn.xcodeproj`):
  - Bundles `Extension/` inside `ChromeExtn.app/Contents/Resources/Extension`.
  - Exports/updates the extension folder locally, imports `candidate-profile.md` into `candidate-profile.local.json`, reveals the folder in Finder, and opens Google Chrome while copying `chrome://extensions`.

## Privacy & Git-Ignored Profile

Personal profile files are excluded from version control via `.gitignore`:
- `Extension/profile/candidate-profile.template.json` — committed sample template (no personal data).
- `Extension/profile/candidate-profile.local.json` — git-ignored private profile.

To sync your local `human-resume` `candidate-profile.md` into `Extension/profile/candidate-profile.local.json`:

```bash
cd Extension
npm run sync-profile
```

You can also import any `candidate-profile.md` or `.json` file directly in the `ChromeExtn` macOS app or inside the extension's **Profile & AI** tab.

---

## How to Install & Enable the Extension in Chrome (macOS)

### Option A: Install via the `ChromeExtn` Xcode App (Recommended)

1. Open `ChromeExtn.xcodeproj` in Xcode and run the `ChromeExtn` scheme (`Cmd + R`).
2. In the **HumanResume ATS Categorizer** window:
   - Click **Choose Folder...** and pick a visible folder such as `Documents` (creates `Documents/HumanResumeExtension`), **or** click **Install Extension** to install into the default App Support container path and click **Copy Path**.
   - *(Optional)* Under **2. Local Candidate Profile**, verify your local profile is detected or click **Import candidate-profile.md or .json...**.
   - Click **Open Chrome & Copy chrome://extensions**.

### Option B: Load Directly from This Repository

If you are iterating on extension code, you can load the `Extension/` directory directly from your clone without copying it via the macOS app.

### Enable & Pin the Extension in Google Chrome

1. In Chrome, open `chrome://extensions` (paste from clipboard if you used Option A).
2. Turn **Developer mode** **ON** using the toggle in the top-right corner.
3. Click **Load unpacked** in the top-left toolbar.
4. Select your extension folder:
   - If you chose `Documents/HumanResumeExtension` (or `Extension/` in this repo), select that folder.
   - If you used the default App Support container path, press `Cmd + Shift + G` in the file picker, paste the copied path, and press **Enter**.
5. Confirm the **HumanResume ATS Categorizer** card appears and its enable toggle (bottom-right of the card) is **ON**.
6. Click the **Extensions (puzzle piece)** icon in Chrome's top-right toolbar and click the **Pin** icon next to **HumanResume ATS Categorizer**.
7. Click the pinned extension icon to open the **Side Panel**.
8. Open the **Profile & AI** tab in the Side Panel:
   - Verify the header pill displays **`Profile: Verified`** (or click **Import .md / .json** / **Load Bundled Local** to load your profile).
   - *(Optional Hybrid AI)* Paste your Gemini API key, click the **Gemini Model** dropdown (or **Refresh live**) to fetch the latest compatible Gemini models in real time, and click **Save AI Settings**.

### Updating After Code Changes

- **Option A:** Rebuild/run `ChromeExtn` in Xcode, click **Reinstall / Update**, then click the **Reload (`↻`)** icon on the extension card in `chrome://extensions`.
- **Option B:** Click the **Reload (`↻`)** icon directly on the extension card in `chrome://extensions`.

---

## Using the Extension

1. Navigate to a job posting (LinkedIn, Indeed, Greenhouse, Lever, Workday, Ashby, or any career page).
2. Click **Capture Active Tab** (or paste the job description manually), then click **Analyze (Local)** or **Hybrid AI Analyze**.
3. Review the `0–100` estimated ATS score, weighted breakdown (`35 / 25 / 15 / 10 / 5 / 10`), missing keywords, and honest gaps.
4. Click **Save to Pipeline** to add the job to **Pipeline & Avg**, which tracks your rolling **Average ATS** score, track averages, category tiers (**Priority Apply**, **Tailor & Apply**, **Stretch / Gap Review**), and CSV export.

## Running Tests

### Extension Unit Tests (Node)

```bash
cd Extension
npm test
```

### macOS App Unit Tests (Xcode)

```bash
xcodebuild -project ChromeExtn.xcodeproj -scheme ChromeExtn -configuration Debug test -only-testing:ChromeExtnTests
```
