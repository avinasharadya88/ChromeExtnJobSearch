// Standalone function injected into the active Chrome tab via chrome.scripting.executeScript
// to extract job posting metadata and description text across major job boards and generic pages.

export function extractJobFromPage() {
  const clean = (str) => String(str || "").replace(/\s+/g, " ").trim();
  const cleanMultiline = (str) =>
    String(str || "")
      .replace(/\r/g, "")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();

  const firstText = (selectors) => {
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el && clean(el.innerText || el.textContent)) {
        return clean(el.innerText || el.textContent);
      }
    }
    return "";
  };

  const firstBody = (selectors) => {
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      const text = cleanMultiline(el?.innerText || el?.textContent || "");
      if (text.length >= 120) return text;
    }
    return "";
  };

  // 1. Check JSON-LD JobPosting schema first (very reliable on Greenhouse, Lever, company career sites)
  let ldTitle = "";
  let ldCompany = "";
  let ldDescription = "";
  try {
    const scripts = document.querySelectorAll('script[type="application/ld+json"]');
    for (const s of scripts) {
      const parsed = JSON.parse(s.textContent || "{}");
      const items = Array.isArray(parsed) ? parsed : [parsed];
      for (const item of items) {
        const type = item?.["@type"];
        if (type === "JobPosting" || (Array.isArray(type) && type.includes("JobPosting"))) {
          ldTitle = clean(item.title || "");
          ldCompany = clean(item.hiringOrganization?.name || "");
          if (item.description) {
            const tmp = document.createElement("div");
            tmp.innerHTML = item.description;
            ldDescription = cleanMultiline(tmp.innerText || tmp.textContent || "");
          }
          break;
        }
      }
      if (ldTitle || ldDescription) break;
    }
  } catch {
    // Ignore malformed JSON-LD blocks
  }

  const host = window.location.hostname.toLowerCase();
  let sourceBoard = host.replace(/^www\./, "");

  let title = ldTitle;
  let company = ldCompany;
  let description = ldDescription;

  if (host.includes("linkedin.com")) {
    sourceBoard = "LinkedIn";
    title =
      firstText([
        ".job-details-jobs-unified-top-card__job-title h1",
        ".jobs-unified-top-card__job-title",
        "h1.t-24",
        "h1",
      ]) || title;
    company =
      firstText([
        ".job-details-jobs-unified-top-card__company-name a",
        ".job-details-jobs-unified-top-card__company-name",
        ".jobs-unified-top-card__company-name a",
        ".jobs-unified-top-card__company-name",
      ]) || company;
    description =
      firstBody([
        "#job-details",
        ".jobs-description__content",
        ".jobs-box__html-content",
      ]) || description;
  } else if (host.includes("indeed.com")) {
    sourceBoard = "Indeed";
    title = firstText(["h1.jobsearch-JobInfoHeader-title", "h2.jobTitle", "h1"]) || title;
    company = firstText(["[data-company-name='true']", ".jobsearch-InlineCompanyRating div", ".companyName"]) || company;
    description = firstBody(["#jobDescriptionText", ".jobsearch-JobComponent-description"]) || description;
  } else if (host.includes("greenhouse.io")) {
    sourceBoard = "Greenhouse";
    title = firstText(["h1.app-title", ".job__title h1", "h1"]) || title;
    company = firstText([".company-name", ".job__company"]) || company;
    description = firstBody(["#content", ".job__description", "main"]) || description;
  } else if (host.includes("lever.co")) {
    sourceBoard = "Lever";
    title = firstText([".posting-headline h2", "h1"]) || title;
    company = firstText([".main-header-logo img[alt]", ".posting-categories"]) || company;
    description = firstBody([".section-wrapper.page-full-width", "[data-qa='job-description']", "main"]) || description;
  } else if (host.includes("myworkdayjobs.com")) {
    sourceBoard = "Workday";
    title = firstText(["[data-automation-id='jobPostingHeader']", "h2", "h1"]) || title;
    description = firstBody(["[data-automation-id='jobPostingDescription']", "main"]) || description;
  } else if (host.includes("ashbyhq.com")) {
    sourceBoard = "Ashby";
    title = firstText(["h1"]) || title;
    description = firstBody(["[role='tabpanel']", "main"]) || description;
  }

  // Generic fallbacks
  if (!title) {
    title = firstText(["h1"]) || clean(document.title.split("|")[0].split("-")[0]);
  }
  if (!company) {
    const ogSite = document.querySelector('meta[property="og:site_name"]')?.getAttribute("content");
    company = clean(ogSite || "");
  }
  if (!description) {
    description = firstBody(["main", "article", "[role='main']", "body"]);
  }

  return {
    title,
    company,
    url: window.location.href,
    sourceBoard,
    description: description.slice(0, 18000),
  };
}
