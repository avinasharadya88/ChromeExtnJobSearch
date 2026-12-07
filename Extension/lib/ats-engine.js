import { flattenProfileText, normalizeCandidateProfile } from "./profile-parser.js";

export const ATS_WEIGHTS = {
  keywords: 35,
  relevantExperience: 25,
  responsibilityAlignment: 15,
  tools: 10,
  educationAndCertifications: 5,
  atsReadability: 10,
};

const STOP_WORDS = new Set([
  "about", "above", "across", "after", "again", "against", "align", "aligned", "all",
  "almost", "alone", "along", "already", "also", "although", "always", "among", "and",
  "another", "any", "anyone", "anything", "applicant", "applicants", "apply", "applying",
  "are", "area", "areas", "around", "ask", "based", "because", "become", "been", "before",
  "being", "below", "benefits", "best", "better", "between", "both", "bring", "build",
  "building", "built", "business", "but", "can", "candidate", "candidates", "capabilities",
  "capability", "career", "closely", "collaborate", "collaboration", "company", "compare",
  "compensation", "competitive", "complex", "consider", "consideration", "continue",
  "core", "could", "create", "creating", "cross", "culture", "current", "currently",
  "customer", "customers", "daily", "day", "define", "deliver", "delivering", "delivery",
  "demonstrate", "demonstrated", "department", "describe", "description", "design",
  "desired", "develop", "developing", "development", "different", "disability", "diverse",
  "diversity", "does", "doing", "domain", "drive", "driving", "during", "each", "easy",
  "effective", "effectively", "either", "employee", "employees", "employer", "employment",
  "enable", "end", "ensure", "ensuring", "environment", "equal", "equity", "equivalent",
  "especially", "essential", "etc", "every", "everyone", "excellent", "existing",
  "expect", "expectations", "experience", "experienced", "expertise", "fast", "field",
  "find", "first", "focus", "focused", "following", "for", "from", "full", "function",
  "functional", "functions", "future", "gender", "general", "get", "give", "global",
  "goals", "good", "great", "group", "grow", "growing", "growth", "hands", "have",
  "having", "help", "helping", "here", "high", "highly", "hiring", "how", "ideal",
  "identify", "impact", "implement", "implementation", "important", "improve", "improving",
  "include", "includes", "including", "inclusion", "inclusive", "individual", "industry",
  "information", "initiative", "initiatives", "innovation", "innovative", "inside",
  "internal", "into", "join", "joining", "just", "keep", "key", "know", "knowledge",
  "large", "lead", "leader", "leaders", "leadership", "leading", "learn", "learning",
  "least", "level", "levels", "like", "likely", "location", "long", "look", "looking",
  "maintain", "make", "making", "manage", "management", "manager", "managing", "many",
  "may", "member", "members", "methods", "metrics", "minimum", "mission", "modern",
  "more", "most", "multiple", "must", "national", "need", "needs", "new", "next",
  "nice", "not", "now", "number", "offer", "office", "often", "one", "only", "open",
  "operate", "operating", "operational", "operations", "opportunity", "opportunities",
  "optimize", "order", "organization", "organizational", "other", "others", "our",
  "out", "outcomes", "over", "overall", "own", "owner", "ownership", "part", "partner",
  "partnering", "partners", "passion", "passionate", "people", "per", "perform",
  "performance", "person", "place", "plan", "planning", "platform", "platforms",
  "plus", "position", "possible", "post", "posted", "practice", "practices", "prefer",
  "preferred", "prior", "problems", "process", "processes", "product", "products",
  "professional", "program", "programs", "project", "projects", "promote", "proven",
  "provide", "providing", "qualifications", "qualified", "quality", "race", "range",
  "related", "relationship", "relationships", "relevant", "religion", "remote",
  "require", "required", "requirement", "requirements", "requires", "research",
  "resources", "respect", "responsibilities", "responsibility", "responsible", "results",
  "right", "role", "roles", "salary", "same", "scale", "scaling", "search", "see",
  "seeking", "self", "senior", "serve", "service", "services", "set", "setting",
  "several", "share", "should", "similar", "since", "skills", "solutions", "solve",
  "solving", "some", "someone", "specific", "stakeholder", "stakeholders", "standards",
  "start", "status", "strategic", "strategy", "strong", "structure", "structured",
  "success", "successful", "such", "support", "supporting", "systems", "take", "talent",
  "team", "teams", "technical", "technologies", "technology", "term", "terms", "than",
  "that", "the", "their", "them", "then", "there", "these", "they", "thing", "think",
  "this", "those", "through", "throughout", "time", "together", "tools", "top", "track",
  "translate", "understand", "understanding", "united", "use", "used", "user", "users",
  "using", "various", "very", "veteran", "vision", "want", "way", "well", "what",
  "when", "where", "whether", "which", "while", "who", "will", "with", "within",
  "without", "work", "working", "workplace", "world", "would", "year", "years", "you",
  "your"
]);

const KNOWN_TOOLS = [
  "python", "typescript", "javascript", "java", "c++", "c#", "go", "golang", "rust",
  "embedded c", "react", "angular", "vue", "node.js", "express", "fastapi", "django",
  "flask", "sql", "postgresql", "mysql", "nosql", "mongodb", "redis", "graphql",
  "rest api", "rest apis", "api", "apis", "json", "xml", "html", "css",
  "databricks", "delta sharing", "delta lake", "snowflake", "bigquery", "redshift",
  "spark", "pyspark", "kafka", "airflow", "dbt", "aws", "azure", "gcp", "google cloud",
  "kubernetes", "docker", "terraform", "github actions", "ci/cd", "git",
  "jira", "aha!", "aha", "confluence", "rally", "doors", "jama", "linear",
  "microsoft project", "asana", "notion", "figma", "tableau", "power bi", "looker",
  "recharts", "leaflet", "geojson", "openstreetmap", "overture maps",
  "robot framework", "selenium", "playwright", "cypress", "pytest",
  "scade", "ascet", "inca", "matlab", "simulink",
  "generative ai", "gen ai", "genai", "llm", "llms", "rag", "langchain",
  "prompt engineering", "openai", "gemini", "claude", "anthropic",
  "agile", "scrum", "kanban", "safe"
];

const KNOWN_DOMAIN_PHRASES = [
  "product management", "product manager", "technical product manager", "product owner",
  "program management", "program manager", "engineering management", "engineering manager",
  "product strategy", "product vision", "roadmap", "product roadmap", "backlog",
  "prioritization", "product discovery", "product lifecycle", "requirements engineering",
  "acceptance criteria", "buy-versus-build", "buy vs build", "platform product",
  "platform products", "data platform", "data platforms", "data product", "data products",
  "data governance", "data quality", "access controls", "responsible ai",
  "ai product", "ai products", "rapid prototyping", "vibe coding",
  "delivery governance", "dependency management", "risk management", "change control",
  "executive reporting", "stakeholder management", "cross-functional",
  "aviation", "aerospace", "aeronautical", "avionics", "uav", "uncrewed aircraft",
  "geospatial", "telematics", "automotive", "functional safety", "safety-critical",
  "faa", "easa", "do-200b", "do-178b", "do-178c", "iso 26262",
  "system verification", "verification and validation", "requirements traceability",
  "automated testing", "integration testing", "embedded software",
  "b2b", "b2c", "saas", "e-commerce", "ecommerce", "fintech", "payments",
  "a/b testing", "experimentation", "analytics", "go-to-market", "gtm", "pricing",
  "p&l", "okr", "okrs", "kpi", "kpis", "machine learning", "ml", "ai"
];

const RESPONSIBILITY_PATTERNS = [
  { label: "Product strategy & vision", patterns: ["product strategy", "product vision", "strategic direction", "market strategy"] },
  { label: "Roadmap & prioritization", patterns: ["roadmap", "prioritiz", "backlog", "product increment"] },
  { label: "Requirements & specifications", patterns: ["requirements", "prd", "acceptance criteria", "user stories", "traceability"] },
  { label: "Cross-functional leadership", patterns: ["cross-functional", "engineering team", "mentor", "direct report", "people management", "team of"] },
  { label: "Stakeholder & executive communication", patterns: ["stakeholder", "executive", "c-suite", "leadership review", "align"] },
  { label: "Delivery & program governance", patterns: ["program", "delivery", "risk management", "dependency", "release cycle", "milestone"] },
  { label: "Data governance & platform architecture", patterns: ["data governance", "data quality", "access control", "privacy", "data platform", "api"] },
  { label: "AI/ML discovery & prototyping", patterns: ["generative ai", "ai ", "llm", "prototyp", "discovery", "validation"] },
  { label: "Regulatory & safety compliance", patterns: ["faa", "easa", "iso 26262", "do-178", "do-200", "regulatory", "compliance", "safety-critical"] },
  { label: "Verification, testing & quality", patterns: ["verification", "validation", "automated test", "regression", "qa", "defect"] },
  { label: "Go-to-market & growth metrics", patterns: ["go-to-market", "gtm", "a/b test", "experimentation", "conversion", "retention", "revenue"] },
];

const EDUCATION_SIGNALS = [
  { label: "MBA / Business Masters", jd: ["mba", "master of business"], profile: ["mba", "executive mba"] },
  { label: "Engineering / CS Bachelors", jd: ["bachelor", "b.e", "b.tech", "b.s", "computer science", "engineering degree", "stem"], profile: ["bachelor of engineering", "electronics and communication"] },
  { label: "Masters / Advanced Degree", jd: ["master's", "masters", "ms ", "m.s.", "m.tech"], profile: ["executive mba", "mba"] },
  { label: "CSPO / Agile Certification", jd: ["cspo", "scrum", "safe", "agile certification", "pmp"], profile: ["cspo", "certified scrum product owner", "safe agile"] },
  { label: "AI / Data Certification", jd: ["ai certification", "anthropic", "databricks certified"], profile: ["ai product manager", "ai fluency", "anthropic"] },
];

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function containsTerm(haystackLower, termLower) {
  if (!termLower) return false;
  if (/[^a-z0-9]/i.test(termLower)) {
    return haystackLower.includes(termLower);
  }
  const re = new RegExp(`\\b${escapeRegExp(termLower)}\\b`, "i");
  return re.test(haystackLower);
}

function extractYearsRequirement(jdLower) {
  const matches = [...jdLower.matchAll(/(\d{1,2})\s*(?:\+|to|-|–)?\s*(?:\d{1,2})?\s*years?\s+(?:of\s+)?(?:experience|relevant|product|program|engineering|industry)/g)];
  if (!matches.length) {
    const fallback = jdLower.match(/minimum\s+(?:of\s+)?(\d{1,2})\s*\+?\s*years?/);
    return fallback ? Number(fallback[1]) : 0;
  }
  return Math.max(...matches.map((m) => Number(m[1])).filter((n) => n <= 25));
}

function inferTrack(titleLower, jdLower) {
  const combined = `${titleLower} ${jdLower.slice(0, 800)}`;
  if (/\b(ai|ml|llm|generative ai|data platform|databricks)\b/.test(combined) && /\bproduct\b/.test(combined)) {
    return "AI & Data Products";
  }
  if (/\b(engineering manager|director of engineering|head of engineering|vp engineering)\b/.test(titleLower)) {
    return "Engineering Management";
  }
  if (/\b(program manager|technical program manager|tpm|delivery manager|project manager)\b/.test(titleLower)) {
    return "Program & Delivery";
  }
  if (/\b(product manager|product owner|group product|head of product|director of product|vp product)\b/.test(titleLower)) {
    return "Product Management";
  }
  if (/\b(verification|validation|embedded|systems engineer|qa|test)\b/.test(titleLower)) {
    return "Systems & Verification";
  }
  return "Product / Technical Leadership";
}

function extractJdKeywords(jdText, profileTerms) {
  const lower = jdText.toLowerCase();
  const found = new Map(); // keyword -> weight

  const addTerm = (term, weight) => {
    const norm = term.trim().toLowerCase();
    if (!norm || norm.length < 2) return;
    if (STOP_WORDS.has(norm)) return;
    found.set(norm, Math.max(found.get(norm) || 0, weight));
  };

  // 1. High-signal domain phrases
  for (const phrase of KNOWN_DOMAIN_PHRASES) {
    if (containsTerm(lower, phrase)) {
      addTerm(phrase, 2.0);
    }
  }

  // 2. Profile-derived phrases & skills that appear in JD
  for (const pTerm of profileTerms) {
    if (pTerm.length >= 3 && containsTerm(lower, pTerm)) {
      addTerm(pTerm, 1.8);
    }
  }

  // 3. Frequent meaningful unigrams from JD (excluding stopwords and pure numbers)
  const words = lower.match(/[a-z][a-z0-9+#./-]{2,}/g) || [];
  const freq = new Map();
  for (const w of words) {
    const clean = w.replace(/^[./-]+|[./-]+$/g, "");
    if (clean.length < 3 || STOP_WORDS.has(clean) || /^\d+$/.test(clean)) continue;
    freq.set(clean, (freq.get(clean) || 0) + 1);
  }

  const topUnigrams = [...freq.entries()]
    .filter(([, count]) => count >= 2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 22);

  for (const [word, count] of topUnigrams) {
    // Avoid duplicating a word already represented inside a matched multi-word phrase
    const coveredByPhrase = [...found.keys()].some((k) => k.includes(" ") && k.includes(word));
    if (!coveredByPhrase) {
      addTerm(word, count >= 4 ? 1.5 : 1.0);
    }
  }

  return [...found.entries()]
    .map(([term, weight]) => ({ term, weight }))
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 32);
}

function buildProfileTermSet(profile) {
  const terms = new Set();
  for (const s of profile.technicalSkills) terms.add(s.toLowerCase());
  for (const vals of Object.values(profile.coreExpertise)) {
    if (Array.isArray(vals)) {
      for (const v of vals) terms.add(String(v).toLowerCase());
    }
  }
  return [...terms];
}

export function categorizeAtsScore(score, averageScore = null, savedCount = 0) {
  if (score >= 75) {
    return {
      tier: "Priority Apply",
      badge: "strong",
      reason: "Strong baseline match (>= 75 estimated ATS compatibility).",
    };
  }
  if (averageScore !== null && savedCount >= 2 && score >= 68 && score >= averageScore + 5) {
    return {
      tier: "Priority Apply",
      badge: "strong",
      reason: `Outperforms your rolling average (${averageScore}) by +${Math.round(score - averageScore)} pts.`,
    };
  }
  if (score >= 55) {
    return {
      tier: "Tailor & Apply",
      badge: "moderate",
      reason: "Solid core alignment (55-74). Emphasize matching highlights and bridge key gaps.",
    };
  }
  return {
    tier: "Stretch / Gap Review",
    badge: "low",
    reason: "Below 55 baseline match. Review honest gaps before investing tailoring time.",
  };
}

export function calculateAverageAtsScore(jobs = []) {
  if (!Array.isArray(jobs) || jobs.length === 0) {
    return {
      count: 0,
      averageScore: 0,
      byTrack: {},
      byTier: { "Priority Apply": 0, "Tailor & Apply": 0, "Stretch / Gap Review": 0 },
    };
  }

  const valid = jobs.filter((j) => typeof j.score === "number" && !Number.isNaN(j.score));
  const total = valid.reduce((acc, j) => acc + j.score, 0);
  const averageScore = valid.length ? Math.round((total / valid.length) * 10) / 10 : 0;

  const byTrack = {};
  const byTier = { "Priority Apply": 0, "Tailor & Apply": 0, "Stretch / Gap Review": 0 };

  for (const job of valid) {
    const track = job.track || "Other";
    if (!byTrack[track]) byTrack[track] = { count: 0, sum: 0, average: 0 };
    byTrack[track].count += 1;
    byTrack[track].sum += job.score;
    byTrack[track].average = Math.round((byTrack[track].sum / byTrack[track].count) * 10) / 10;

    const tier = job.category?.tier || categorizeAtsScore(job.score).tier;
    byTier[tier] = (byTier[tier] || 0) + 1;
  }

  return { count: valid.length, averageScore, byTrack, byTier };
}

export function scoreJobAgainstProfile(jobInput, rawProfile, existingJobs = []) {
  const profile = normalizeCandidateProfile(rawProfile);
  const title = (jobInput.title || "").trim();
  const company = (jobInput.company || "").trim();
  const jdText = (jobInput.description || "").trim();

  if (!jdText) {
    throw new Error("Job description text is required for ATS scoring.");
  }

  const profileText = flattenProfileText(profile);
  const profileLower = profileText.toLowerCase();
  const jdLower = jdText.toLowerCase();
  const titleLower = title.toLowerCase();

  const profileTerms = buildProfileTermSet(profile);
  const jdKeywords = extractJdKeywords(jdText, profileTerms);

  // 1. Keywords (35 pts)
  let totalKwWeight = 0;
  let matchedKwWeight = 0;
  const presentKeywords = [];
  const missingKeywords = [];

  for (const { term, weight } of jdKeywords) {
    totalKwWeight += weight;
    if (containsTerm(profileLower, term)) {
      matchedKwWeight += weight;
      presentKeywords.push(term);
    } else {
      missingKeywords.push(term);
    }
  }

  const kwRatio = totalKwWeight > 0 ? matchedKwWeight / totalKwWeight : 0.6;
  const keywordsScore = Math.round(Math.min(1, kwRatio * 1.08) * ATS_WEIGHTS.keywords * 10) / 10;

  // 2. Relevant Experience (25 pts)
  const requiredYears = extractYearsRequirement(jdLower);
  const candidateYears = profile.yearsOfExperience || 0;
  let yearsRatio = 1.0;
  if (requiredYears > 0) {
    yearsRatio = candidateYears >= requiredYears ? 1.0 : Math.max(0.25, candidateYears / requiredYears);
  }

  const headlineLower = `${profile.contact.headline} ${profile.experience.map((e) => e.title).join(" ")}`.toLowerCase();
  const titleTokens = (titleLower.match(/[a-z]{3,}/g) || []).filter((t) => !STOP_WORDS.has(t));
  const titleOverlap =
    titleTokens.length > 0
      ? titleTokens.filter((t) => containsTerm(headlineLower, t) || containsTerm(profileLower, t)).length / titleTokens.length
      : 0.7;

  const domainWords = ["aviation", "aerospace", "data", "api", "platform", "ai", "embedded", "telematics", "automotive", "safety", "regulated", "enterprise", "saas", "cloud"];
  const jdDomains = domainWords.filter((d) => containsTerm(jdLower, d));
  const domainOverlap =
    jdDomains.length > 0
      ? jdDomains.filter((d) => containsTerm(profileLower, d)).length / jdDomains.length
      : 0.65;

  const expCombined = 0.4 * yearsRatio + 0.35 * titleOverlap + 0.25 * domainOverlap;
  const relevantExperienceScore = Math.round(Math.min(1, expCombined) * ATS_WEIGHTS.relevantExperience * 10) / 10;

  // 3. Responsibility Alignment (15 pts)
  const jdResponsibilities = RESPONSIBILITY_PATTERNS.filter((r) =>
    r.patterns.some((p) => jdLower.includes(p))
  );
  const matchedResponsibilities = jdResponsibilities.filter((r) =>
    r.patterns.some((p) => profileLower.includes(p))
  );
  const missingResponsibilities = jdResponsibilities
    .filter((r) => !matchedResponsibilities.includes(r))
    .map((r) => r.label);

  const respRatio =
    jdResponsibilities.length > 0
      ? matchedResponsibilities.length / jdResponsibilities.length
      : 0.7;
  const responsibilityScore = Math.round(respRatio * ATS_WEIGHTS.responsibilityAlignment * 10) / 10;

  // 4. Tools (10 pts)
  const allKnownTools = [...new Set([...KNOWN_TOOLS, ...profile.technicalSkills.map((s) => s.toLowerCase())])];
  const jdTools = allKnownTools.filter((t) => containsTerm(jdLower, t));
  const matchedTools = jdTools.filter((t) => containsTerm(profileLower, t));
  const missingTools = jdTools.filter((t) => !matchedTools.includes(t));

  const toolsRatio = jdTools.length > 0 ? matchedTools.length / jdTools.length : 0.75;
  const toolsScore = Math.round(toolsRatio * ATS_WEIGHTS.tools * 10) / 10;

  // 5. Education & Certifications (5 pts)
  const jdEdu = EDUCATION_SIGNALS.filter((e) => e.jd.some((sig) => jdLower.includes(sig)));
  const matchedEdu = jdEdu.filter((e) => e.profile.some((sig) => profileLower.includes(sig)));
  const eduRatio = jdEdu.length > 0 ? matchedEdu.length / jdEdu.length : profile.education.length > 0 ? 0.9 : 0.4;
  const educationScore = Math.round(eduRatio * ATS_WEIGHTS.educationAndCertifications * 10) / 10;

  // 6. ATS Readability & Structural Readiness (10 pts)
  const hasCoreSections =
    Boolean(profile.summary) &&
    profile.experience.length >= 1 &&
    profile.technicalSkills.length >= 5 &&
    profile.education.length >= 1;
  const hasQuantifiedBullets = profile.experience.some((r) =>
    r.bullets.some((b) => /\d+%|\d+\+|\d+\s*(?:teams|customers|people|months|years)/i.test(b))
  );
  const readabilityRatio = (hasCoreSections ? 0.65 : 0.35) + (hasQuantifiedBullets ? 0.35 : 0.15);
  const atsReadabilityScore = Math.round(Math.min(1, readabilityRatio) * ATS_WEIGHTS.atsReadability * 10) / 10;

  const totalScore = Math.round(
    keywordsScore +
      relevantExperienceScore +
      responsibilityScore +
      toolsScore +
      educationScore +
      atsReadabilityScore
  );

  const avgStats = calculateAverageAtsScore(existingJobs);
  const category = categorizeAtsScore(totalScore, avgStats.count ? avgStats.averageScore : null, avgStats.count);
  const track = inferTrack(titleLower, jdLower);

  const honestGaps = [];
  if (missingTools.length > 0) {
    honestGaps.push(`Tools mentioned in JD not in verified profile: ${missingTools.slice(0, 8).join(", ")}.`);
  }
  if (missingResponsibilities.length > 0) {
    honestGaps.push(`Responsibility areas with weaker evidence: ${missingResponsibilities.slice(0, 4).join(", ")}.`);
  }
  if (requiredYears > candidateYears && requiredYears > 0) {
    honestGaps.push(`JD asks for ${requiredYears}+ years vs. ${candidateYears} years listed in profile.`);
  }
  if (missingKeywords.length > 0) {
    honestGaps.push(`Missing or underrepresented terms: ${missingKeywords.slice(0, 8).join(", ")}.`);
  }

  const emphasizedKeywords = presentKeywords.slice(0, 10);
  const highestImpactChanges = [];
  if (emphasizedKeywords.length > 0) {
    highestImpactChanges.push(
      `Lead the summary and top role bullets with matched evidence for: ${emphasizedKeywords.slice(0, 5).join(", ")}.`
    );
  }
  if (matchedTools.length > 0) {
    highestImpactChanges.push(
      `Highlight verified tools explicitly in Core Skills and recent roles: ${matchedTools.slice(0, 6).join(", ")}.`
    );
  }
  if (honestGaps.length > 0) {
    highestImpactChanges.push(
      "Address genuine gaps transparently without inventing tools or metrics; reframe adjacent experience where factual."
    );
  }

  return {
    mode: "local",
    scoreLabel: "Estimated ATS Compatibility (not an employer ATS result)",
    score: totalScore,
    breakdown: {
      keywords: { score: keywordsScore, max: ATS_WEIGHTS.keywords, note: `${presentKeywords.length}/${jdKeywords.length} extracted keywords matched.` },
      relevantExperience: {
        score: relevantExperienceScore,
        max: ATS_WEIGHTS.relevantExperience,
        note: `${candidateYears} yrs vs ${requiredYears || "unspecified"} yrs req; ${Math.round(titleOverlap * 100)}% title overlap.`,
      },
      responsibilityAlignment: {
        score: responsibilityScore,
        max: ATS_WEIGHTS.responsibilityAlignment,
        note: `${matchedResponsibilities.length}/${jdResponsibilities.length || 1} responsibility themes aligned.`,
      },
      tools: {
        score: toolsScore,
        max: ATS_WEIGHTS.tools,
        note: jdTools.length ? `${matchedTools.length}/${jdTools.length} JD tools matched.` : "No specific named tools detected; baseline credit given.",
      },
      educationAndCertifications: {
        score: educationScore,
        max: ATS_WEIGHTS.educationAndCertifications,
        note: jdEdu.length ? `${matchedEdu.length}/${jdEdu.length} degree/cert signals matched.` : "Verified education and certifications present.",
      },
      atsReadability: {
        score: atsReadabilityScore,
        max: ATS_WEIGHTS.atsReadability,
        note: "Single-column structured profile with quantified impact bullets.",
      },
    },
    track,
    category,
    presentKeywords,
    missingKeywords: missingKeywords.slice(0, 14),
    matchedTools,
    missingTools: missingTools.slice(0, 10),
    emphasizedKeywords,
    highestImpactChanges,
    honestGaps,
  };
}

export function sanitizeNaturalWriting(text) {
  if (!text) return "";
  // Enforce human-resume rule: do not use em dashes or en dashes.
  return String(text)
    .replace(/\s*\u2014\s*/g, ", ")
    .replace(/\s*\u2013\s*/g, " to ")
    .replace(/--+/g, ", ");
}

export function formatAtsAnalysisMarkdown(job, analysis, avgStats = null) {
  const lines = [
    `# ATS Analysis: ${job.title || "Target Role"}${job.company ? ` at ${job.company}` : ""}`,
    "",
    `- **Score Label:** ${analysis.scoreLabel || "Estimated ATS Compatibility (not an employer ATS result)"}`,
    `- **Estimated Score:** ${analysis.score} / 100 (${analysis.mode === "hybrid" ? "Hybrid AI + Local" : "Local Deterministic"})`,
    `- **Category:** ${analysis.category?.tier || "N/A"} (${analysis.track || "General"})`,
  ];

  if (avgStats && avgStats.count > 0) {
    const delta = Math.round((analysis.score - avgStats.averageScore) * 10) / 10;
    const sign = delta >= 0 ? "+" : "";
    lines.push(`- **Search Average:** ${avgStats.averageScore} / 100 across ${avgStats.count} saved jobs (${sign}${delta} vs average)`);
  }

  lines.push("", "## Weighted Category Breakdown");
  for (const [key, item] of Object.entries(analysis.breakdown || {})) {
    lines.push(`- **${key}** (${item.score}/${item.max}): ${item.note}`);
  }

  lines.push(
    "",
    "## Keywords",
    `- **Present:** ${(analysis.presentKeywords || []).join(", ") || "None detected"}`,
    `- **Missing / Underrepresented:** ${(analysis.missingKeywords || []).join(", ") || "None detected"}`,
    `- **Emphasized:** ${(analysis.emphasizedKeywords || []).join(", ") || "None"}`,
    "",
    "## Highest-Impact Changes",
    ...(analysis.highestImpactChanges || []).map((c) => `- ${c}`),
    "",
    "## Honest Gaps",
    ...(analysis.honestGaps?.length ? analysis.honestGaps : ["No major baseline gaps detected."]).map((g) => `- ${g}`)
  );

  return sanitizeNaturalWriting(lines.join("\n"));
}
