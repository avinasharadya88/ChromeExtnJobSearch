import { extractJobFromPage } from "./content/extractor.js";
import {
  calculateAverageAtsScore,
  categorizeAtsScore,
  formatAtsAnalysisMarkdown,
  scoreJobAgainstProfile,
} from "./lib/ats-engine.js";
import {
  FALLBACK_GEMINI_MODELS,
  fetchAvailableGeminiModels,
  generateTailoredResumeDraft,
  runHybridAtsAnalysis,
} from "./lib/gemini-client.js";
import { normalizeCandidateProfile, parseProfileInput } from "./lib/profile-parser.js";

const STORAGE_KEYS = {
  PROFILE: "humanResumeProfile",
  JOBS: "savedJobs",
  GEMINI_KEY: "geminiApiKey",
  GEMINI_MODEL: "geminiModel",
  GEMINI_MODELS_CACHE: "geminiModelsCache",
};

const state = {
  profile: null,
  jobs: [],
  geminiApiKey: "",
  geminiModel: "gemini-2.5-flash",
  geminiModels: [...FALLBACK_GEMINI_MODELS],
  lastModelsFetchAt: 0,
  lastModelsFetchKey: "",
  modelsLoadingPromise: null,
  currentJob: null,
  currentAnalysis: null,
  currentDraft: "",
};

const $ = (id) => document.getElementById(id);

const BREAKDOWN_LABELS = {
  keywords: "Keywords",
  relevantExperience: "Relevant Experience",
  responsibilityAlignment: "Responsibility Alignment",
  tools: "Tools",
  educationAndCertifications: "Education & Certifications",
  atsReadability: "ATS Readability",
};

async function loadBundledProfile() {
  for (const path of [
    "profile/candidate-profile.local.json",
    "profile/candidate-profile.template.json",
  ]) {
    try {
      const res = await fetch(chrome.runtime.getURL(path));
      if (res.ok) {
        const json = await res.json();
        const isTemplate = path.includes("template");
        return normalizeCandidateProfile({ ...json, isTemplate });
      }
    } catch {
      // Try next fallback
    }
  }
  return normalizeCandidateProfile({ isTemplate: true });
}

async function init() {
  setupTabs();
  wireEvents();

  const stored = await chrome.storage.local.get(Object.values(STORAGE_KEYS));
  state.jobs = Array.isArray(stored[STORAGE_KEYS.JOBS]) ? stored[STORAGE_KEYS.JOBS] : [];
  state.geminiApiKey = stored[STORAGE_KEYS.GEMINI_KEY] || "";
  state.geminiModel = stored[STORAGE_KEYS.GEMINI_MODEL] || "gemini-2.5-flash";

  const cachedModels = stored[STORAGE_KEYS.GEMINI_MODELS_CACHE];
  if (Array.isArray(cachedModels?.models) && cachedModels.models.length > 0) {
    state.geminiModels = cachedModels.models;
    state.lastModelsFetchAt = cachedModels.fetchedAt || 0;
  }

  if (stored[STORAGE_KEYS.PROFILE]) {
    state.profile = normalizeCandidateProfile(stored[STORAGE_KEYS.PROFILE]);
  } else {
    state.profile = await loadBundledProfile();
    await chrome.storage.local.set({ [STORAGE_KEYS.PROFILE]: state.profile });
  }

  $("geminiApiKey").value = state.geminiApiKey;
  renderGeminiModelOptions(state.geminiModels);

  renderHeaderBadges();
  renderProfileSummary();
  renderPipeline();

  if (state.geminiApiKey) {
    refreshGeminiModels({ maxStaleMs: 60_000 }).catch(() => {});
  }
}

function setupTabs() {
  const tabs = document.querySelectorAll(".tab");
  tabs.forEach((btn) => {
    btn.addEventListener("click", () => {
      tabs.forEach((t) => {
        t.classList.remove("active");
        t.setAttribute("aria-selected", "false");
      });
      document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));

      btn.classList.add("active");
      btn.setAttribute("aria-selected", "true");
      const panel = $(`tab-${btn.dataset.tab}`);
      if (panel) panel.classList.add("active");

      if (btn.dataset.tab === "settings" && ($("geminiApiKey").value.trim() || state.geminiApiKey)) {
        refreshGeminiModels({ maxStaleMs: 30_000 }).catch(() => {});
      }
    });
  });
}

function wireEvents() {
  $("captureBtn").addEventListener("click", handleCaptureActiveTab);
  $("analyzeLocalBtn").addEventListener("click", () => handleAnalyze(false));
  $("analyzeHybridBtn").addEventListener("click", () => handleAnalyze(true));
  $("saveJobBtn").addEventListener("click", handleSaveJob);
  $("copyAnalysisBtn").addEventListener("click", handleCopyAnalysis);
  $("draftResumeBtn").addEventListener("click", handleDraftResume);
  $("copyDraftBtn").addEventListener("click", handleCopyDraft);
  $("downloadDraftBtn").addEventListener("click", handleDownloadDraft);
  $("tierFilter").addEventListener("change", renderPipeline);
  $("exportCsvBtn").addEventListener("click", handleExportCsv);
  $("clearJobsBtn").addEventListener("click", handleClearJobs);
  $("profileFileInput").addEventListener("change", handleImportProfileFile);
  $("reloadLocalProfileBtn").addEventListener("click", handleReloadBundledProfile);
  $("saveSettingsBtn").addEventListener("click", handleSaveSettings);
  $("clearApiKeyBtn").addEventListener("click", handleClearApiKey);
  $("refreshModelsBtn").addEventListener("click", () => refreshGeminiModels({ force: true }));

  const modelSelect = $("geminiModel");
  const triggerRealtimeFetch = () => {
    refreshGeminiModels({ maxStaleMs: 3_000 }).catch(() => {});
  };
  modelSelect.addEventListener("pointerdown", triggerRealtimeFetch);
  modelSelect.addEventListener("focus", triggerRealtimeFetch);
  modelSelect.addEventListener("change", async () => {
    state.geminiModel = modelSelect.value;
    await chrome.storage.local.set({ [STORAGE_KEYS.GEMINI_MODEL]: state.geminiModel });
  });

  let keyDebounceTimer = null;
  $("geminiApiKey").addEventListener("input", () => {
    clearTimeout(keyDebounceTimer);
    const key = $("geminiApiKey").value.trim();
    if (key.length >= 25) {
      keyDebounceTimer = setTimeout(() => {
        refreshGeminiModels({ force: true }).catch(() => {});
      }, 450);
    }
  });
  $("geminiApiKey").addEventListener("change", () => {
    refreshGeminiModels({ force: true }).catch(() => {});
  });
}

function setStatus(msg, isError = false) {
  const el = $("statusLine");
  el.textContent = msg;
  el.style.color = isError ? "#b91c1c" : "";
}

async function handleCaptureActiveTab() {
  setStatus("Reading active Chrome tab...");
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) throw new Error("No active tab found.");
    if (/^(chrome|edge|about|chrome-extension):/i.test(tab.url || "")) {
      throw new Error("Cannot read internal browser pages. Navigate to a job posting or paste the JD manually.");
    }

    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: extractJobFromPage,
    });
    const extracted = results?.[0]?.result;
    if (!extracted || !extracted.description) {
      throw new Error("Could not detect job description on this page. You can paste it manually below.");
    }

    $("jobTitle").value = extracted.title || "";
    $("jobCompany").value = extracted.company || "";
    $("jobDescription").value = extracted.description || "";
    state.currentJob = extracted;
    setStatus(`Captured from ${extracted.sourceBoard || "tab"} (${extracted.description.length} chars).`);
  } catch (err) {
    setStatus(err.message || "Tab capture failed.", true);
  }
}

async function handleAnalyze(useHybrid) {
  const job = {
    title: $("jobTitle").value.trim(),
    company: $("jobCompany").value.trim(),
    description: $("jobDescription").value.trim(),
    url: state.currentJob?.url || "",
    sourceBoard: state.currentJob?.sourceBoard || "Manual",
  };

  if (!job.description) {
    setStatus("Please capture a tab or paste a job description first.", true);
    return;
  }

  try {
    setStatus("Running local ATS scoring...");
    const localResult = scoreJobAgainstProfile(job, state.profile, state.jobs);
    let finalResult = localResult;

    if (useHybrid) {
      if (!state.geminiApiKey) {
        setStatus("Add a Gemini API key in 'Profile & AI' to run Hybrid AI mode. Showing local estimate.", true);
      } else {
        setStatus(`Running Hybrid AI evaluation (${state.geminiModel})...`);
        $("analyzeHybridBtn").disabled = true;
        const avgStats = calculateAverageAtsScore(state.jobs);
        finalResult = await runHybridAtsAnalysis({
          apiKey: state.geminiApiKey,
          model: state.geminiModel,
          job,
          profile: state.profile,
          localBaseline: localResult,
          avgStats,
        });
        setStatus(`Hybrid AI analysis complete (Local ${localResult.score} -> Hybrid ${finalResult.score}).`);
      }
    } else {
      setStatus("Local ATS estimate complete.");
    }

    state.currentJob = job;
    state.currentAnalysis = finalResult;
    renderResult(finalResult);
  } catch (err) {
    setStatus(err.message || "Analysis failed.", true);
  } finally {
    $("analyzeHybridBtn").disabled = false;
  }
}

function renderResult(result) {
  $("resultCard").classList.remove("hidden");
  $("resumeDraftCard").classList.add("hidden");

  const badgeType = result.category?.badge || "moderate";
  const circle = $("scoreCircle");
  circle.className = `score-circle ${badgeType}`;
  $("scoreValue").textContent = String(result.score);

  const tierBadge = $("categoryBadge");
  tierBadge.className = `tier-badge ${badgeType}`;
  tierBadge.textContent = result.category?.tier || "--";
  $("trackBadge").textContent = result.track || "General";

  const avgStats = calculateAverageAtsScore(state.jobs);
  if (avgStats.count > 0) {
    const delta = Math.round((result.score - avgStats.averageScore) * 10) / 10;
    const sign = delta >= 0 ? "+" : "";
    $("avgDeltaText").textContent = `${sign}${delta} vs your ${avgStats.averageScore} rolling average (${avgStats.count} jobs)`;
  } else {
    $("avgDeltaText").textContent = result.category?.reason || "";
  }

  const breakdownEl = $("breakdownList");
  breakdownEl.innerHTML = "";
  for (const [key, item] of Object.entries(result.breakdown || {})) {
    const pct = item.max > 0 ? Math.min(100, Math.round((item.score / item.max) * 100)) : 0;
    const row = document.createElement("div");
    row.className = "bar-row";
    row.innerHTML = `
      <div class="bar-label">
        <span>${BREAKDOWN_LABELS[key] || key}</span>
        <span>${item.score} / ${item.max}</span>
      </div>
      <div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div>
      <div class="bar-note"></div>
    `;
    row.querySelector(".bar-note").textContent = item.note || "";
    breakdownEl.appendChild(row);
  }

  renderChips($("presentKeywords"), result.presentKeywords, "chip-ok", "None matched");
  renderChips($("missingKeywords"), result.missingKeywords, "chip-miss", "No major keyword gaps");
  renderBullets($("impactList"), result.highestImpactChanges);
  renderBullets($("gapsList"), result.honestGaps?.length ? result.honestGaps : ["No major gaps detected."]);

  if (result.tailoredSummary) {
    $("tailoredSummaryBlock").classList.remove("hidden");
    $("tailoredSummaryText").textContent = result.tailoredSummary;
  } else {
    $("tailoredSummaryBlock").classList.add("hidden");
  }
}

function renderChips(container, items, cls, emptyText) {
  container.innerHTML = "";
  if (!items || !items.length) {
    const span = document.createElement("span");
    span.className = "muted small";
    span.textContent = emptyText;
    container.appendChild(span);
    return;
  }
  for (const item of items.slice(0, 16)) {
    const chip = document.createElement("span");
    chip.className = `chip ${cls}`;
    chip.textContent = item;
    container.appendChild(chip);
  }
}

function renderBullets(container, items) {
  container.innerHTML = "";
  for (const text of items || []) {
    const li = document.createElement("li");
    li.textContent = text;
    container.appendChild(li);
  }
}

async function handleSaveJob() {
  if (!state.currentJob || !state.currentAnalysis) return;

  const entry = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    savedAt: new Date().toISOString(),
    title: state.currentJob.title || "Untitled Role",
    company: state.currentJob.company || "Unknown Company",
    url: state.currentJob.url || "",
    sourceBoard: state.currentJob.sourceBoard || "Manual",
    score: state.currentAnalysis.score,
    mode: state.currentAnalysis.mode,
    track: state.currentAnalysis.track,
    category: state.currentAnalysis.category,
    missingKeywords: state.currentAnalysis.missingKeywords?.slice(0, 6) || [],
  };

  // Deduplicate by URL if present, otherwise prepend
  const filtered = entry.url
    ? state.jobs.filter((j) => j.url !== entry.url)
    : state.jobs;
  state.jobs = [entry, ...filtered];

  // Re-evaluate relative categories against updated average
  const updatedAvg = calculateAverageAtsScore(state.jobs);
  state.jobs = state.jobs.map((j) => ({
    ...j,
    category: categorizeAtsScore(j.score, updatedAvg.averageScore, updatedAvg.count),
  }));

  await chrome.storage.local.set({ [STORAGE_KEYS.JOBS]: state.jobs });
  renderHeaderBadges();
  renderPipeline();
  setStatus(`Saved "${entry.title}" (${entry.score}/100) to pipeline.`);
}

async function handleCopyAnalysis() {
  if (!state.currentJob || !state.currentAnalysis) return;
  const avgStats = calculateAverageAtsScore(state.jobs);
  const md = formatAtsAnalysisMarkdown(state.currentJob, state.currentAnalysis, avgStats);
  await navigator.clipboard.writeText(md);
  setStatus("Copied ATS analysis Markdown to clipboard.");
}

async function handleDraftResume() {
  if (!state.currentJob || !state.currentAnalysis) return;
  if (!state.geminiApiKey) {
    setStatus("Add a Gemini API key in 'Profile & AI' to draft a tailored resume.", true);
    return;
  }
  try {
    $("draftResumeBtn").disabled = true;
    setStatus(`Generating natural-prose tailored resume (${state.geminiModel})...`);
    const draft = await generateTailoredResumeDraft({
      apiKey: state.geminiApiKey,
      model: state.geminiModel,
      job: state.currentJob,
      profile: state.profile,
      analysis: state.currentAnalysis,
    });
    state.currentDraft = draft;
    $("resumeDraftOutput").textContent = draft;
    $("resumeDraftCard").classList.remove("hidden");
    setStatus("Tailored resume draft generated.");
  } catch (err) {
    setStatus(err.message || "Failed to generate resume draft.", true);
  } finally {
    $("draftResumeBtn").disabled = false;
  }
}

async function handleCopyDraft() {
  if (!state.currentDraft) return;
  await navigator.clipboard.writeText(state.currentDraft);
  setStatus("Copied tailored resume draft.");
}

function handleDownloadDraft() {
  if (!state.currentDraft) return;
  const slug = `${state.currentJob?.company || "role"}-${state.currentJob?.title || "resume"}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 50);
  const blob = new Blob([state.currentDraft], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${slug || "tailored-resume"}.md`;
  a.click();
  URL.revokeObjectURL(url);
}

function renderHeaderBadges() {
  const avgStats = calculateAverageAtsScore(state.jobs);
  $("avgBadge").textContent = avgStats.count ? `Avg: ${avgStats.averageScore}` : "Avg: --";

  const pBadge = $("profileBadge");
  if (state.profile && !state.profile.isTemplate && state.profile.experience.length > 0) {
    pBadge.className = "pill pill-ok";
    pBadge.textContent = "Profile: Verified";
  } else {
    pBadge.className = "pill pill-warn";
    pBadge.textContent = "Profile: Template";
  }
}

function renderPipeline() {
  const stats = calculateAverageAtsScore(state.jobs);
  $("kpiTotal").textContent = String(stats.count);
  $("kpiAvg").textContent = stats.count ? String(stats.averageScore) : "--";
  $("kpiPriority").textContent = String(stats.byTier["Priority Apply"] || 0);

  const trackEl = $("trackAverages");
  const trackEntries = Object.entries(stats.byTrack);
  if (!trackEntries.length) {
    trackEl.textContent = "No saved jobs yet.";
  } else {
    trackEl.innerHTML = "";
    for (const [track, info] of trackEntries.sort((a, b) => b[1].average - a[1].average)) {
      const row = document.createElement("div");
      row.className = "track-item";
      row.innerHTML = `<span></span><strong></strong>`;
      row.querySelector("span").textContent = `${track} (${info.count})`;
      row.querySelector("strong").textContent = `Avg ${info.average}`;
      trackEl.appendChild(row);
    }
  }

  const filter = $("tierFilter").value;
  const jobs = state.jobs.filter(
    (j) => filter === "ALL" || (j.category?.tier || "") === filter
  );
  const listEl = $("jobsList");
  listEl.innerHTML = "";

  if (!jobs.length) {
    const p = document.createElement("p");
    p.className = "muted small";
    p.textContent = state.jobs.length
      ? "No jobs match this category filter."
      : "Analyze a job posting and click 'Save to Pipeline' to track and categorize your search.";
    listEl.appendChild(p);
    return;
  }

  for (const job of jobs) {
    const delta = Math.round((job.score - stats.averageScore) * 10) / 10;
    const sign = delta >= 0 ? "+" : "";
    const badgeType = job.category?.badge || "moderate";
    const card = document.createElement("div");
    card.className = "job-card";
    card.innerHTML = `
      <div class="job-card-top">
        <div>
          <div class="job-title"></div>
          <div class="job-sub"></div>
        </div>
        <span class="tier-badge ${badgeType}"></span>
      </div>
      <div class="job-actions">
        <span class="muted"></span>
        <div class="btn-group">
          <button class="btn btn-danger-ghost btn-sm" data-delete-id="${escapeHtml(job.id)}">Remove</button>
        </div>
      </div>
    `;
    card.querySelector(".job-title").textContent = job.title;
    card.querySelector(".job-sub").textContent = `${job.company} · ${job.track} · ${job.sourceBoard}`;
    card.querySelector(".tier-badge").textContent = `${job.score} · ${job.category?.tier || ""}`;
    card.querySelector(".job-actions span").textContent = `${sign}${delta} vs avg (${job.mode})`;

    if (job.url && /^https?:\/\//i.test(job.url)) {
      const openLink = document.createElement("a");
      openLink.className = "btn btn-secondary btn-sm";
      openLink.href = job.url;
      openLink.target = "_blank";
      openLink.rel = "noreferrer";
      openLink.textContent = "Open";
      card.querySelector(".btn-group").prepend(openLink);
    }

    card.querySelector("[data-delete-id]").addEventListener("click", async () => {
      state.jobs = state.jobs.filter((x) => x.id !== job.id);
      await chrome.storage.local.set({ [STORAGE_KEYS.JOBS]: state.jobs });
      renderHeaderBadges();
      renderPipeline();
    });

    listEl.appendChild(card);
  }
}

function handleExportCsv() {
  if (!state.jobs.length) return;
  const stats = calculateAverageAtsScore(state.jobs);
  const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const rows = [
    ["Title", "Company", "Score", "DeltaVsAvg", "Category", "Track", "Mode", "Board", "URL", "SavedAt"].join(","),
    ...state.jobs.map((j) =>
      [
        esc(j.title),
        esc(j.company),
        j.score,
        Math.round((j.score - stats.averageScore) * 10) / 10,
        esc(j.category?.tier || ""),
        esc(j.track || ""),
        esc(j.mode || "local"),
        esc(j.sourceBoard || ""),
        esc(j.url || ""),
        esc(j.savedAt || ""),
      ].join(",")
    ),
  ];
  const blob = new Blob([rows.join("\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "human-resume-ats-pipeline.csv";
  a.click();
  URL.revokeObjectURL(url);
}

async function handleClearJobs() {
  state.jobs = [];
  await chrome.storage.local.set({ [STORAGE_KEYS.JOBS]: [] });
  renderHeaderBadges();
  renderPipeline();
}

function renderProfileSummary() {
  const p = state.profile;
  const box = $("profileSummaryBox");
  if (!p) {
    box.textContent = "No profile loaded.";
    return;
  }
  box.innerHTML = `
    <div><strong>${escapeHtml(p.contact.name || "Unnamed Candidate")}</strong></div>
    <div class="muted small">${escapeHtml(p.contact.headline || "No headline")}</div>
    <div class="small" style="margin-top:6px;">
      <strong>Experience:</strong> ${p.experience.length} roles (${p.yearsOfExperience || "?"}+ yrs) ·
      <strong>Skills:</strong> ${p.technicalSkills.length} ·
      <strong>Certs:</strong> ${p.certifications.length}
    </div>
    <div class="muted small" style="margin-top:3px;">Source: ${escapeHtml(p.source || "Unknown")}${p.isTemplate ? " (Sample Template)" : ""}</div>
  `;
}

function escapeHtml(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function handleImportProfileFile(event) {
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    const text = await file.text();
    const parsed = parseProfileInput(text);
    state.profile = { ...parsed, isTemplate: false, source: `Imported (${file.name})` };
    await chrome.storage.local.set({ [STORAGE_KEYS.PROFILE]: state.profile });
    renderHeaderBadges();
    renderProfileSummary();
    $("settingsStatus").textContent = `Imported ${file.name} (${state.profile.experience.length} roles).`;
  } catch (err) {
    $("settingsStatus").textContent = `Import failed: ${err.message}`;
  } finally {
    event.target.value = "";
  }
}

async function handleReloadBundledProfile() {
  state.profile = await loadBundledProfile();
  await chrome.storage.local.set({ [STORAGE_KEYS.PROFILE]: state.profile });
  renderHeaderBadges();
  renderProfileSummary();
  $("settingsStatus").textContent = state.profile.isTemplate
    ? "Loaded sample template (no local .local.json found in extension folder)."
    : "Reloaded bundled local candidate profile.";
}

function renderGeminiModelOptions(models) {
  const select = $("geminiModel");
  const list = Array.isArray(models) && models.length > 0 ? models : FALLBACK_GEMINI_MODELS;
  const previous = select.value || state.geminiModel;

  select.innerHTML = "";
  for (const m of list) {
    const opt = document.createElement("option");
    opt.value = m.id;
    const label = m.displayName && m.displayName.toLowerCase() !== m.id.toLowerCase()
      ? `${m.displayName} (${m.id})`
      : m.id;
    opt.textContent = label;
    select.appendChild(opt);
  }

  if (list.some((m) => m.id === previous)) {
    select.value = previous;
  } else if (list.some((m) => m.id === state.geminiModel)) {
    select.value = state.geminiModel;
  } else {
    select.value = list[0].id;
    state.geminiModel = list[0].id;
  }
}

async function refreshGeminiModels({ force = false, maxStaleMs = 5_000 } = {}) {
  const apiKey = $("geminiApiKey").value.trim() || state.geminiApiKey;
  const hint = $("modelsStatus");
  const refreshBtn = $("refreshModelsBtn");

  if (!apiKey) {
    hint.textContent = "Enter API key to load live Gemini models.";
    renderGeminiModelOptions(FALLBACK_GEMINI_MODELS);
    return;
  }

  const keyChanged = apiKey !== state.lastModelsFetchKey;
  const isFresh = !keyChanged && Date.now() - state.lastModelsFetchAt < maxStaleMs;
  if (!force && isFresh && state.geminiModels.length > 0) {
    return;
  }

  if (state.modelsLoadingPromise) {
    return state.modelsLoadingPromise;
  }

  refreshBtn.disabled = true;
  hint.textContent = "Fetching live models from Gemini...";
  hint.style.color = "";

  state.modelsLoadingPromise = (async () => {
    try {
      const liveModels = await fetchAvailableGeminiModels(apiKey);
      state.geminiModels = liveModels;
      state.lastModelsFetchAt = Date.now();
      state.lastModelsFetchKey = apiKey;

      renderGeminiModelOptions(liveModels);
      await chrome.storage.local.set({
        [STORAGE_KEYS.GEMINI_MODELS_CACHE]: {
          models: liveModels,
          fetchedAt: state.lastModelsFetchAt,
        },
        [STORAGE_KEYS.GEMINI_MODEL]: $("geminiModel").value,
      });
      state.geminiModel = $("geminiModel").value;
      hint.textContent = `Loaded ${liveModels.length} live Gemini models (${new Date().toLocaleTimeString()}).`;
      hint.style.color = "";
    } catch (err) {
      hint.textContent = err.message || "Could not fetch live models; showing cached/fallback list.";
      hint.style.color = "#b91c1c";
    } finally {
      refreshBtn.disabled = false;
      state.modelsLoadingPromise = null;
    }
  })();

  return state.modelsLoadingPromise;
}

async function handleSaveSettings() {
  state.geminiApiKey = $("geminiApiKey").value.trim();
  state.geminiModel = $("geminiModel").value;
  await chrome.storage.local.set({
    [STORAGE_KEYS.GEMINI_KEY]: state.geminiApiKey,
    [STORAGE_KEYS.GEMINI_MODEL]: state.geminiModel,
  });
  if (state.geminiApiKey) {
    await refreshGeminiModels({ force: true });
    state.geminiModel = $("geminiModel").value;
    await chrome.storage.local.set({ [STORAGE_KEYS.GEMINI_MODEL]: state.geminiModel });
  }
  $("settingsStatus").textContent = state.geminiApiKey
    ? `Saved Gemini settings (${state.geminiModel}).`
    : "Saved settings (local-only mode).";
}

async function handleClearApiKey() {
  state.geminiApiKey = "";
  state.lastModelsFetchAt = 0;
  state.lastModelsFetchKey = "";
  state.geminiModels = [...FALLBACK_GEMINI_MODELS];
  $("geminiApiKey").value = "";
  await chrome.storage.local.remove([STORAGE_KEYS.GEMINI_KEY, STORAGE_KEYS.GEMINI_MODELS_CACHE]);
  renderGeminiModelOptions(FALLBACK_GEMINI_MODELS);
  $("modelsStatus").textContent = "Enter API key to load live Gemini models.";
  $("modelsStatus").style.color = "";
  $("settingsStatus").textContent = "Cleared Gemini API key.";
}

init();
