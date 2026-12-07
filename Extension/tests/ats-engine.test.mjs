import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  ATS_WEIGHTS,
  calculateAverageAtsScore,
  categorizeAtsScore,
  formatAtsAnalysisMarkdown,
  sanitizeNaturalWriting,
  scoreJobAgainstProfile,
} from "../lib/ats-engine.js";
import { parseCandidateProfileMarkdown } from "../lib/profile-parser.js";
import { filterAndSortGeminiModels } from "../lib/gemini-client.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TEMPLATE_PATH = path.resolve(__dirname, "../profile/candidate-profile.template.json");
const templateProfile = JSON.parse(fs.readFileSync(TEMPLATE_PATH, "utf8"));

const SAMPLE_PROFILE_MD = `# Verified Candidate Profile

## Contact Information
- **Name:** Jane Doe
- **Target Roles / Headline:** Senior Product Manager | Data Platforms
- **Location:** Bengaluru, India
- **Email:** jane@example.com

## Professional Summary
Product leader with 14+ years of experience building data platforms, REST APIs, and Databricks products for aviation and regulated systems.

## Career Highlights
- Built governed data products on Databricks using Delta Sharing, serving 20 internal and external teams.
- Reduced authoring effort by 40% with Generative AI workflows.

## Core Expertise
- **Product Management:** Product strategy, roadmaps, discovery, prioritization, APIs, data products.
- **AI & Data Products:** Generative AI, Databricks, Delta Sharing, data governance, access controls.

## Professional Experience
### Senior Product Manager
**AeroData Corp** | Bengaluru, India | May 2022 to Present
- Owned product strategy, roadmap, backlog prioritization, and stakeholder alignment for Databricks APIs.
- Led data governance, access controls, and FAA compliance reviews.

### Technical Product Manager
**RailTech** | Bengaluru, India | Jan 2019 to Apr 2022
- Led a 12-person engineering and verification team, reducing defects by 25%.

## Technical Skills
- **Programming & Data:** Python, TypeScript, SQL, REST APIs, Databricks, Delta Sharing
- **Product Tools:** Jira, Aha!, Confluence, Agile, Scrum

## Education
- **Executive MBA, Finance** | Manipal University | 2014

## Certifications & Professional Development
- Certified Scrum Product Owner (CSPO)
`;

test("ATS weights sum to exactly 100", () => {
  const sum = Object.values(ATS_WEIGHTS).reduce((a, b) => a + b, 0);
  assert.equal(sum, 100);
});

test("parseCandidateProfileMarkdown extracts roles, skills, and years", () => {
  const parsed = parseCandidateProfileMarkdown(SAMPLE_PROFILE_MD);
  assert.equal(parsed.contact.name, "Jane Doe");
  assert.equal(parsed.yearsOfExperience, 14);
  assert.equal(parsed.experience.length, 2);
  assert.equal(parsed.experience[0].company, "AeroData Corp");
  assert.ok(parsed.technicalSkills.includes("Databricks"));
  assert.ok(parsed.certifications[0].includes("CSPO"));
});

test("scoreJobAgainstProfile scores aligned PM Data Platform JD higher than unrelated JD", () => {
  const profile = parseCandidateProfileMarkdown(SAMPLE_PROFILE_MD);

  const strongJd = {
    title: "Senior Product Manager, Data Platform",
    company: "SkyMetrics",
    description: `
      We are looking for a Senior Product Manager with 10+ years of experience leading data platforms,
      REST APIs, Databricks, Delta Sharing, data governance, and Generative AI product discovery.
      Responsibilities include owning product strategy, roadmap prioritization, backlog management,
      stakeholder communication, and Agile delivery using Jira and Confluence.
      Requirements: Bachelor's or MBA degree, CSPO preferred, SQL and Python familiarity.
    `,
  };

  const weakJd = {
    title: "Staff iOS Metal Graphics Engineer",
    company: "PixelForge",
    description: `
      Seeking a Staff iOS Metal Graphics Engineer with 8+ years of Swift, Objective-C, Metal shaders,
      ARKit, CoreAnimation, Xcode Instruments profiling, and 3D rendering pipeline optimization.
    `,
  };

  const strongResult = scoreJobAgainstProfile(strongJd, profile);
  const weakResult = scoreJobAgainstProfile(weakJd, profile);

  assert.ok(strongResult.score >= 70, `Expected >= 70, got ${strongResult.score}`);
  assert.ok(weakResult.score < strongResult.score - 20);
  assert.equal(strongResult.category.tier, "Priority Apply");
  assert.ok(weakResult.honestGaps.length > 0);
  assert.match(strongResult.scoreLabel, /not an employer ATS result/i);
});

test("calculateAverageAtsScore and categorizeAtsScore compute averages and track buckets", () => {
  const jobs = [
    { score: 82, track: "AI & Data Products", category: categorizeAtsScore(82) },
    { score: 64, track: "Product Management", category: categorizeAtsScore(64) },
    { score: 48, track: "Systems & Verification", category: categorizeAtsScore(48) },
  ];

  const stats = calculateAverageAtsScore(jobs);
  assert.equal(stats.count, 3);
  assert.equal(stats.averageScore, 64.7);
  assert.equal(stats.byTier["Priority Apply"], 1);
  assert.equal(stats.byTier["Tailor & Apply"], 1);
  assert.equal(stats.byTier["Stretch / Gap Review"], 1);
});

test("sanitizeNaturalWriting removes em and en dashes", () => {
  const cleaned = sanitizeNaturalWriting("Led strategy — across 2022–2026 — for APIs.");
  assert.ok(!cleaned.includes("—"));
  assert.ok(!cleaned.includes("–"));
});

test("formatAtsAnalysisMarkdown formats template profile cleanly", () => {
  const res = scoreJobAgainstProfile(
    { title: "Product Manager", company: "Example", description: "Own product strategy, roadmaps, APIs, Jira, SQL, Agile." },
    templateProfile
  );
  const md = formatAtsAnalysisMarkdown({ title: "Product Manager", company: "Example" }, res);
  assert.match(md, /Weighted Category Breakdown/);
  assert.match(md, /Honest Gaps/);
});

test("filterAndSortGeminiModels keeps generateContent gemini models and sorts newest first", () => {
  const raw = [
    { name: "models/gemini-2.0-flash", displayName: "Gemini 2.0 Flash", supportedGenerationMethods: ["generateContent"] },
    { name: "models/text-embedding-004", displayName: "Embedding 004", supportedGenerationMethods: ["embedContent"] },
    { name: "models/gemini-embedding-001", displayName: "Gemini Embedding", supportedGenerationMethods: ["embedContent"] },
    { name: "models/imagen-3.0-generate-002", displayName: "Imagen 3", supportedGenerationMethods: ["predict"] },
    { name: "models/gemini-2.5-flash", displayName: "Gemini 2.5 Flash", supportedGenerationMethods: ["generateContent"] },
    { name: "models/gemini-3.0-pro-preview", displayName: "Gemini 3.0 Pro Preview", supportedGenerationMethods: ["generateContent"] },
    { name: "models/gemini-3.5-flash", displayName: "Gemini 3.5 Flash", supportedGenerationMethods: ["generateContent"] },
    { name: "models/gemini-2.5-flash-preview-tts", displayName: "Gemini 2.5 TTS", supportedGenerationMethods: ["generateContent"] },
  ];

  const models = filterAndSortGeminiModels(raw);
  assert.deepEqual(
    models.map((m) => m.id),
    [
      "gemini-3.5-flash",
      "gemini-3.0-pro-preview",
      "gemini-2.5-flash",
      "gemini-2.0-flash",
    ]
  );
});
