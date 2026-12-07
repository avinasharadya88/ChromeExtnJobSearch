// Parses both `human-resume` candidate-profile.md Markdown and structured JSON
// into a normalized candidate profile object. Zero external dependencies.

export function normalizeCandidateProfile(raw = {}) {
  const safeArray = (val) => (Array.isArray(val) ? val.filter(Boolean) : []);
  const contact = raw.contact && typeof raw.contact === "object" ? raw.contact : {};
  const coreExpertise =
    raw.coreExpertise && typeof raw.coreExpertise === "object" && !Array.isArray(raw.coreExpertise)
      ? raw.coreExpertise
      : {};

  return {
    schemaVersion: 1,
    source: typeof raw.source === "string" ? raw.source : "Imported Profile",
    isTemplate: Boolean(raw.isTemplate),
    contact: {
      name: contact.name || "",
      headline: contact.headline || "",
      domainFocus: contact.domainFocus || "",
      location: contact.location || "",
      phone: contact.phone || "",
      email: contact.email || "",
      linkedin: contact.linkedin || "",
      github: contact.github || "",
    },
    summary: typeof raw.summary === "string" ? raw.summary : "",
    careerHighlights: safeArray(raw.careerHighlights),
    coreExpertise,
    experience: safeArray(raw.experience).map((role) => ({
      title: role.title || "",
      company: role.company || "",
      location: role.location || "",
      dates: role.dates || "",
      bullets: safeArray(role.bullets),
    })),
    selectedWork: safeArray(raw.selectedWork),
    projects: safeArray(raw.projects).map((proj) => ({
      name: proj.name || "",
      url: proj.url || "",
      bullets: safeArray(proj.bullets),
    })),
    aiCapabilities: safeArray(raw.aiCapabilities),
    technicalSkills: safeArray(raw.technicalSkills),
    leadership: safeArray(raw.leadership),
    education: safeArray(raw.education).map((edu) =>
      typeof edu === "string"
        ? { degree: edu, institution: "", location: "", dates: "" }
        : {
            degree: edu.degree || "",
            institution: edu.institution || "",
            location: edu.location || "",
            dates: edu.dates || "",
          }
    ),
    certifications: safeArray(raw.certifications),
    internationalExperience: safeArray(raw.internationalExperience),
    yearsOfExperience:
      typeof raw.yearsOfExperience === "number" && raw.yearsOfExperience > 0
        ? raw.yearsOfExperience
        : inferYearsOfExperience(raw),
  };
}

function inferYearsOfExperience(raw) {
  const summary = String(raw.summary || "");
  const match = summary.match(/(\d{1,2})\s*\+?\s*years?\s+of\s+experience/i);
  if (match) return Number(match[1]);

  const highlights = Array.isArray(raw.careerHighlights) ? raw.careerHighlights.join(" ") : "";
  const hlMatch = highlights.match(/(\d{1,2})\s*\+?\s*years/i);
  if (hlMatch) return Number(hlMatch[1]);

  return 0;
}

function stripBoldMarkdown(text) {
  return text.replace(/\*\*/g, "").trim();
}

export function parseCandidateProfileMarkdown(markdownText) {
  if (typeof markdownText !== "string" || !markdownText.trim()) {
    throw new Error("Profile markdown is empty.");
  }

  const lines = markdownText.split(/\r?\n/);
  const sections = {};
  let currentSection = "_preamble";
  sections[currentSection] = [];

  for (const line of lines) {
    const h2 = line.match(/^##\s+(.+?)\s*$/);
    if (h2) {
      currentSection = h2[1].trim();
      if (!sections[currentSection]) sections[currentSection] = [];
      continue;
    }
    sections[currentSection].push(line);
  }

  const getSection = (prefixes) => {
    for (const [name, content] of Object.entries(sections)) {
      const lower = name.toLowerCase();
      if (prefixes.some((p) => lower.includes(p))) {
        return content;
      }
    }
    return [];
  };

  // Contact Information
  const contact = {};
  for (const line of getSection(["contact"])) {
    const m = line.match(/^\s*-\s+\*\*(.+?):\*\*\s*(.+?)\s*$/);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const val = m[2].trim();
    if (key.includes("name")) contact.name = val;
    else if (key.includes("target") || key.includes("headline")) contact.headline = val;
    else if (key.includes("domain")) contact.domainFocus = val;
    else if (key.includes("location")) contact.location = val;
    else if (key.includes("phone")) contact.phone = val;
    else if (key.includes("email")) contact.email = val;
    else if (key.includes("linkedin")) contact.linkedin = val;
    else if (key.includes("github")) contact.github = val;
  }

  // Professional Summary
  const summaryLines = getSection(["professional summary", "summary"]).filter(
    (l) => l.trim() && l.trim() !== "---"
  );
  const summary = summaryLines.join(" ").trim();

  // Simple bullet list extractor
  const parseBullets = (sectionLines) =>
    sectionLines
      .map((l) => l.match(/^\s*-\s+(.+?)\s*$/))
      .filter(Boolean)
      .map((m) => stripBoldMarkdown(m[1]));

  const careerHighlights = parseBullets(getSection(["career highlights", "highlights"]));

  // Core Expertise
  const coreExpertise = {};
  for (const line of getSection(["core expertise"])) {
    const m = line.match(/^\s*-\s+\*\*(.+?):\*\*\s*(.+?)\s*$/);
    if (m) {
      const category = m[1].trim();
      const items = m[2]
        .split(",")
        .map((s) => s.trim().replace(/\.$/, ""))
        .filter(Boolean);
      coreExpertise[category] = items;
    }
  }

  // Professional Experience
  const experience = [];
  let currentRole = null;
  for (const rawLine of getSection(["professional experience", "experience"])) {
    const line = rawLine.trim();
    if (!line || line === "---") continue;

    const h3 = line.match(/^###\s+(.+)$/);
    if (h3) {
      if (currentRole) experience.push(currentRole);
      currentRole = {
        title: stripBoldMarkdown(h3[1]),
        company: "",
        location: "",
        dates: "",
        bullets: [],
      };
      continue;
    }

    if (currentRole && !currentRole.company && !line.startsWith("-")) {
      const parts = line.split("|").map((p) => stripBoldMarkdown(p));
      currentRole.company = parts[0] || "";
      currentRole.location = parts[1] || "";
      currentRole.dates = parts[2] || "";
      continue;
    }

    const bullet = line.match(/^-\s+(.+)$/);
    if (currentRole && bullet) {
      currentRole.bullets.push(stripBoldMarkdown(bullet[1]));
    }
  }
  if (currentRole) experience.push(currentRole);

  // Selected Work
  const selectedWork = parseBullets(getSection(["selected product", "selected work"]));

  // Projects / GitHub Portfolio
  const projects = [];
  let currentProject = null;
  for (const rawLine of getSection(["github portfolio", "ai-assisted development"])) {
    const topMatch = rawLine.match(/^-\s+\*\*(.+?)\*\*\s*\((https?:\/\/[^\s)]+)\):\s*$/);
    if (topMatch) {
      if (currentProject) projects.push(currentProject);
      currentProject = { name: topMatch[1].trim(), url: topMatch[2].trim(), bullets: [] };
      continue;
    }
    const subMatch = rawLine.match(/^\s{2,}-\s+(.+)$/);
    if (currentProject && subMatch) {
      currentProject.bullets.push(stripBoldMarkdown(subMatch[1]));
    }
  }
  if (currentProject) projects.push(currentProject);

  // AI Capabilities & Technical Skills
  const aiCapabilities = parseBullets(getSection(["ai and generative ai", "ai capabilities"]));
  const technicalSkills = [];
  for (const line of getSection(["technical skills"])) {
    const m = line.match(/^\s*-\s+\*\*(.+?):\*\*\s*(.+?)\s*$/);
    const body = m ? m[2] : line.replace(/^\s*-\s+/, "");
    if (!body || body === "---") continue;
    for (const item of body.split(",")) {
      const cleaned = stripBoldMarkdown(item).replace(/\.$/, "").trim();
      if (cleaned) technicalSkills.push(cleaned);
    }
  }

  const leadership = parseBullets(getSection(["leadership"]));

  const education = [];
  for (const line of getSection(["education"])) {
    const m = line.match(/^\s*-\s+(.+)$/);
    if (!m) continue;
    const parts = m[1].split("|").map((p) => stripBoldMarkdown(p));
    education.push({
      degree: parts[0] || "",
      institution: parts[1] || "",
      location: parts[2] || "",
      dates: parts[3] || "",
    });
  }

  const certifications = parseBullets(getSection(["certifications"]));
  const internationalExperience = parseBullets(getSection(["international experience"]));

  return normalizeCandidateProfile({
    schemaVersion: 1,
    source: "human-resume candidate-profile.md",
    isTemplate: false,
    contact,
    summary,
    careerHighlights,
    coreExpertise,
    experience,
    selectedWork,
    projects,
    aiCapabilities,
    technicalSkills,
    leadership,
    education,
    certifications,
    internationalExperience,
  });
}

export function parseProfileInput(text) {
  const trimmed = String(text || "").trim();
  if (!trimmed) throw new Error("Empty profile content.");
  if (trimmed.startsWith("{")) {
    return normalizeCandidateProfile(JSON.parse(trimmed));
  }
  return parseCandidateProfileMarkdown(trimmed);
}

export function flattenProfileText(profile) {
  const p = normalizeCandidateProfile(profile);
  const chunks = [
    p.contact.headline,
    p.contact.domainFocus,
    p.summary,
    ...p.careerHighlights,
    ...Object.entries(p.coreExpertise).flatMap(([k, v]) => [k, ...(Array.isArray(v) ? v : [])]),
    ...p.experience.flatMap((r) => [r.title, r.company, ...r.bullets]),
    ...p.selectedWork,
    ...p.projects.flatMap((pr) => [pr.name, ...pr.bullets]),
    ...p.aiCapabilities,
    ...p.technicalSkills,
    ...p.leadership,
    ...p.education.map((e) => `${e.degree} ${e.institution}`),
    ...p.certifications,
    ...p.internationalExperience,
  ];
  return chunks.filter(Boolean).join("\n");
}
