import { ATS_WEIGHTS, categorizeAtsScore, sanitizeNaturalWriting } from "./ats-engine.js";
import { normalizeCandidateProfile } from "./profile-parser.js";

const DEFAULT_MODEL = "gemini-2.5-flash";

export const FALLBACK_GEMINI_MODELS = [
  { id: "gemini-2.5-flash", displayName: "Gemini 2.5 Flash (Fallback)" },
  { id: "gemini-2.5-pro", displayName: "Gemini 2.5 Pro (Fallback)" },
];

const EXCLUDED_MODEL_RE = /(embedding|aqa|imagen|veo|lyria|tts|native-audio|robotics|computer-use|bisheng)/i;

function parseGeminiVersion(id) {
  const m = String(id).match(/^gemini-(\d+)(?:\.(\d+))?/i);
  if (!m) return [0, 0];
  return [Number(m[1]) || 0, Number(m[2]) || 0];
}

function modelTierRank(id) {
  const lower = id.toLowerCase();
  let rank = 0;
  if (lower.includes("pro")) rank += 30;
  else if (lower.includes("flash-lite")) rank += 10;
  else if (lower.includes("flash")) rank += 20;
  if (!/(preview|exp|-\d{3,4}$)/i.test(lower)) rank += 5;
  if (lower.includes("latest")) rank += 3;
  return rank;
}

export function filterAndSortGeminiModels(rawModels = []) {
  const seen = new Set();
  const filtered = [];

  for (const m of rawModels) {
    const id = String(m?.name || m?.id || "").replace(/^models\//, "").trim();
    if (!id || seen.has(id)) continue;
    if (!/^gemini-/i.test(id)) continue;
    if (EXCLUDED_MODEL_RE.test(id)) continue;

    const methods = Array.isArray(m?.supportedGenerationMethods) ? m.supportedGenerationMethods : [];
    if (methods.length > 0 && !methods.includes("generateContent")) continue;

    seen.add(id);
    filtered.push({
      id,
      displayName: String(m?.displayName || id).trim(),
      description: String(m?.description || "").trim(),
    });
  }

  filtered.sort((a, b) => {
    const [aMaj, aMin] = parseGeminiVersion(a.id);
    const [bMaj, bMin] = parseGeminiVersion(b.id);
    if (bMaj !== aMaj) return bMaj - aMaj;
    if (bMin !== aMin) return bMin - aMin;
    const rankDiff = modelTierRank(b.id) - modelTierRank(a.id);
    if (rankDiff !== 0) return rankDiff;
    return a.id.localeCompare(b.id);
  });

  return filtered;
}

export async function fetchAvailableGeminiModels(apiKey) {
  if (!apiKey || !apiKey.trim()) {
    throw new Error("Enter a Gemini API key to fetch live models.");
  }

  const allRaw = [];
  let pageToken = "";

  for (let page = 0; page < 5; page += 1) {
    const tokenParam = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : "";
    const url = `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey.trim())}&pageSize=100${tokenParam}`;
    const res = await fetch(url, { method: "GET" });

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`Failed to fetch Gemini models (${res.status}): ${errText.slice(0, 200)}`);
    }

    const data = await res.json();
    if (Array.isArray(data?.models)) {
      allRaw.push(...data.models);
    }
    if (!data?.nextPageToken) break;
    pageToken = data.nextPageToken;
  }

  const models = filterAndSortGeminiModels(allRaw);
  if (!models.length) {
    throw new Error("No compatible Gemini generateContent models returned.");
  }
  return models;
}

const HUMAN_RESUME_SYSTEM_RULES = `
You are executing the human-resume ATS evaluation and tailoring workflow.
Strict factual safeguard:
- Treat the supplied Candidate Profile JSON as the absolute factual ceiling.
- Keep every employer, job title, date, qualification, tool, skill, and metric strictly factual.
- Rephrasing and reordering for relevance are allowed. Never invent, extrapolate, or inflate experience, tools, certifications, or metrics.
- Label every ATS score explicitly as an estimate, not an employer ATS result.

Weighted ATS scoring rubric (100 points total):
- keywords: 0 to ${ATS_WEIGHTS.keywords}
- relevantExperience: 0 to ${ATS_WEIGHTS.relevantExperience}
- responsibilityAlignment: 0 to ${ATS_WEIGHTS.responsibilityAlignment}
- tools: 0 to ${ATS_WEIGHTS.tools}
- educationAndCertifications: 0 to ${ATS_WEIGHTS.educationAndCertifications}
- atsReadability: 0 to ${ATS_WEIGHTS.atsReadability}

Natural writing rules:
- Use direct, specific sentences. Vary sentence length and avoid repetitive openings.
- Remove staged introductions, inflated claims, sales language, forced contrasts, dramatic fragments, and chatbot residue.
- Do NOT use em dashes or en dashes. Use commas, periods, colons, or parentheses.
- Keep genuine technical terms (AI, ML, LLM, API, Databricks, etc.) only where supported by the candidate profile.
`.trim();

async function callGemini({ apiKey, model = DEFAULT_MODEL, prompt, responseMimeType = "application/json" }) {
  if (!apiKey || !apiKey.trim()) {
    throw new Error("Gemini API key is not configured.");
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey.trim())}`;
  const body = {
    systemInstruction: {
      parts: [{ text: HUMAN_RESUME_SYSTEM_RULES }],
    },
    contents: [
      {
        role: "user",
        parts: [{ text: prompt }],
      },
    ],
    generationConfig: {
      temperature: 0.2,
      responseMimeType,
    },
  };

  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Gemini API error (${res.status}): ${errText.slice(0, 240)}`);
  }

  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) {
    throw new Error("Gemini API returned an empty response.");
  }
  return text;
}

export async function runHybridAtsAnalysis({
  apiKey,
  model = DEFAULT_MODEL,
  job,
  profile,
  localBaseline,
  avgStats,
}) {
  const normalized = normalizeCandidateProfile(profile);
  const prompt = `
Evaluate the candidate profile against the target job description using the exact weighted rubric (35/25/15/10/5/10).
Return ONLY valid JSON matching this schema:
{
  "breakdown": {
    "keywords": { "score": number, "note": string },
    "relevantExperience": { "score": number, "note": string },
    "responsibilityAlignment": { "score": number, "note": string },
    "tools": { "score": number, "note": string },
    "educationAndCertifications": { "score": number, "note": string },
    "atsReadability": { "score": number, "note": string }
  },
  "presentKeywords": [string],
  "missingKeywords": [string],
  "emphasizedKeywords": [string],
  "highestImpactChanges": [string],
  "honestGaps": [string],
  "tailoredHeadline": string,
  "tailoredSummary": string
}

Target Job:
Title: ${job.title || "Unknown"}
Company: ${job.company || "Unknown"}
Description:
${(job.description || "").slice(0, 9000)}

Local Baseline Estimate: ${localBaseline.score}/100

Verified Candidate Profile (factual ceiling):
${JSON.stringify(normalized)}
`.trim();

  const rawJson = await callGemini({ apiKey, model, prompt, responseMimeType: "application/json" });
  const parsed = JSON.parse(rawJson);

  const clamp = (val, max) => Math.max(0, Math.min(max, Math.round(Number(val || 0) * 10) / 10));
  const b = parsed.breakdown || {};
  const breakdown = {
    keywords: { score: clamp(b.keywords?.score, ATS_WEIGHTS.keywords), max: ATS_WEIGHTS.keywords, note: sanitizeNaturalWriting(b.keywords?.note || "") },
    relevantExperience: { score: clamp(b.relevantExperience?.score, ATS_WEIGHTS.relevantExperience), max: ATS_WEIGHTS.relevantExperience, note: sanitizeNaturalWriting(b.relevantExperience?.note || "") },
    responsibilityAlignment: { score: clamp(b.responsibilityAlignment?.score, ATS_WEIGHTS.responsibilityAlignment), max: ATS_WEIGHTS.responsibilityAlignment, note: sanitizeNaturalWriting(b.responsibilityAlignment?.note || "") },
    tools: { score: clamp(b.tools?.score, ATS_WEIGHTS.tools), max: ATS_WEIGHTS.tools, note: sanitizeNaturalWriting(b.tools?.note || "") },
    educationAndCertifications: { score: clamp(b.educationAndCertifications?.score, ATS_WEIGHTS.educationAndCertifications), max: ATS_WEIGHTS.educationAndCertifications, note: sanitizeNaturalWriting(b.educationAndCertifications?.note || "") },
    atsReadability: { score: clamp(b.atsReadability?.score, ATS_WEIGHTS.atsReadability), max: ATS_WEIGHTS.atsReadability, note: sanitizeNaturalWriting(b.atsReadability?.note || "") },
  };

  const score = Math.round(
    breakdown.keywords.score +
      breakdown.relevantExperience.score +
      breakdown.responsibilityAlignment.score +
      breakdown.tools.score +
      breakdown.educationAndCertifications.score +
      breakdown.atsReadability.score
  );

  const category = categorizeAtsScore(
    score,
    avgStats?.count ? avgStats.averageScore : null,
    avgStats?.count || 0
  );

  return {
    ...localBaseline,
    mode: "hybrid",
    modelUsed: model,
    score,
    localBaselineScore: localBaseline.score,
    breakdown,
    category,
    presentKeywords: (parsed.presentKeywords || localBaseline.presentKeywords).map(sanitizeNaturalWriting),
    missingKeywords: (parsed.missingKeywords || localBaseline.missingKeywords).map(sanitizeNaturalWriting),
    emphasizedKeywords: (parsed.emphasizedKeywords || localBaseline.emphasizedKeywords).map(sanitizeNaturalWriting),
    highestImpactChanges: (parsed.highestImpactChanges || localBaseline.highestImpactChanges).map(sanitizeNaturalWriting),
    honestGaps: (parsed.honestGaps || localBaseline.honestGaps).map(sanitizeNaturalWriting),
    tailoredHeadline: sanitizeNaturalWriting(parsed.tailoredHeadline || ""),
    tailoredSummary: sanitizeNaturalWriting(parsed.tailoredSummary || ""),
  };
}

export async function generateTailoredResumeDraft({
  apiKey,
  model = DEFAULT_MODEL,
  job,
  profile,
  analysis,
}) {
  const normalized = normalizeCandidateProfile(profile);
  const prompt = `
Create a complete, natural-sounding two-page ATS-safe Markdown resume tailored to this target job, using ONLY verified facts from the Candidate Profile.
Follow these rules strictly:
- Single-column clean Markdown with standard headings (PROFESSIONAL SUMMARY, CORE EXPERTISE, PROFESSIONAL EXPERIENCE, SELECTED PRODUCT AND PROGRAM WORK, TECHNICAL SKILLS, EDUCATION, CERTIFICATIONS).
- Keep official job titles, companies, locations, dates, and metrics 100% factual.
- Put the strongest matching evidence in the summary, core expertise, and first bullets of each relevant role.
- Shorten older engineering roles slightly if the target role is primarily product or program management, while preserving technical depth.
- Do not use em dashes or en dashes anywhere.
- Avoid decorative bold labels inside bullet lists and avoid promotional fluff.
- At the end, include a brief "ESTIMATED SCORE AFTER TAILORING" note labeling both before (${analysis.score}/100) and estimated after scores as estimates, not employer ATS results.

Target Job:
Title: ${job.title || "Target Role"}
Company: ${job.company || "Company"}
Description:
${(job.description || "").slice(0, 9000)}

Verified Candidate Profile:
${JSON.stringify(normalized)}
`.trim();

  const markdown = await callGemini({ apiKey, model, prompt, responseMimeType: "text/plain" });
  return sanitizeNaturalWriting(markdown);
}
