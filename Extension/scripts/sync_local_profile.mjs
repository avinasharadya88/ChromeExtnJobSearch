#!/usr/bin/env node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseCandidateProfileMarkdown } from "../lib/profile-parser.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoExtDir = path.resolve(__dirname, "..");

const defaultSource = path.join(
  os.homedir(),
  ".gemini",
  "config",
  "plugins",
  "ai-skills",
  "skills",
  "human-resume",
  "references",
  "candidate-profile.md"
);

const sourcePath = process.argv[2] ? path.resolve(process.argv[2]) : defaultSource;
const outJsonPath = path.join(repoExtDir, "profile", "candidate-profile.local.json");

if (!fs.existsSync(sourcePath)) {
  console.error(`Candidate profile not found at: ${sourcePath}`);
  process.exit(1);
}

const markdown = fs.readFileSync(sourcePath, "utf8");
const parsed = parseCandidateProfileMarkdown(markdown);
fs.writeFileSync(outJsonPath, JSON.stringify(parsed, null, 2) + "\n", "utf8");
console.log(`Synced local profile -> ${outJsonPath}`);
console.log(
  `Roles: ${parsed.experience.length}, Skills: ${parsed.technicalSkills.length}, Projects: ${parsed.projects.length}`
);
