"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");

const SETTINGS_FILE_NAME = "organizer-settings.json";
const DEFAULT_OUTPUT_FILE_NAME = "organized-index.json";
const MAX_FILE_SIZE_BYTES = 1024 * 1024; // 1 MB read limit per text file
const NAME_MATCH_MULTIPLIER = 2;
const CONTENT_MATCH_MULTIPLIER = 1;

const APP_DIR = __dirname;
const APP_OWN_FILES = new Set([
  SETTINGS_FILE_NAME,
  "index.js",
  "organizer.js",
  "frontend",
]);
const SYSTEM_IGNORE_NAMES = new Set([DEFAULT_OUTPUT_FILE_NAME, ".DS_Store"]);

const STOP_WORDS = new Set([
  "about", "above", "after", "again", "against", "all", "also", "and", "any", "are",
  "because", "been", "before", "being", "below", "between", "both", "but", "can",
  "could", "did", "does", "doing", "done", "down", "during", "each", "few", "for",
  "from", "further", "had", "has", "have", "having", "here", "hers", "herself",
  "him", "himself", "his", "how", "into", "its", "itself", "just", "more", "most",
  "myself", "not", "now", "off", "once", "only", "other", "our", "ours", "ourselves",
  "out", "over", "own", "same", "she", "should", "some", "such", "than", "that",
  "the", "their", "theirs", "them", "themselves", "then", "there", "these", "they",
  "this", "those", "through", "too", "under", "until", "very", "was", "were",
  "what", "when", "where", "which", "while", "who", "whom", "why", "will", "with",
  "you", "your", "yours", "yourself", "yourselves",
  "txt", "pdf", "doc", "docx", "xls", "xlsx", "csv", "json", "html", "htm", "md",
  "png", "jpg", "jpeg", "gif", "svg", "zip", "file", "files", "document", "documents",
  "folder", "folders", "page", "pages", "new", "use", "using", "used", "date", "name",
  "concept", "topic", "chapter", "complete", "regarding",
]);

/**
 * Built-in role profiles used for automatic detection and importance scoring.
 */
const ROLE_PRESETS = {
  lawyer: {
    id: "lawyer",
    label: "Lawyer / Legal",
    description: "Court deadlines, contracts, subpoenas, briefs, and client filings.",
    tiers: [
      {
        name: "high",
        rank: 3,
        weight: 3,
        keywords: [
          "urgent", "deadline", "subpoena", "court", "hearing", "motion",
          "affidavit", "settlement", "contract", "retainer", "deposition",
          "injunction", "statute", "filing",
        ],
      },
      {
        name: "medium",
        rank: 2,
        weight: 2,
        keywords: [
          "client", "discovery", "evidence", "brief", "agreement", "clause",
          "docket", "counsel", "case", "compliance", "invoice",
        ],
      },
      {
        name: "low",
        rank: 1,
        weight: 1,
        keywords: [
          "template", "draft", "notes", "research", "archive", "reference", "sample",
        ],
      },
    ],
  },
  student: {
    id: "student",
    label: "Student",
    description: "Exams, assignments, submission deadlines, theses, and syllabi.",
    tiers: [
      {
        name: "high",
        rank: 3,
        weight: 3,
        keywords: [
          "exam", "midterm", "final", "deadline", "urgent", "assignment",
          "homework", "submission", "thesis", "quiz", "due", "tuition",
        ],
      },
      {
        name: "medium",
        rank: 2,
        weight: 2,
        keywords: [
          "syllabus", "lecture", "slides", "lab", "project", "essay",
          "rubric", "study", "schedule", "reading", "grade",
        ],
      },
      {
        name: "low",
        rank: 1,
        weight: 1,
        keywords: [
          "notes", "draft", "practice", "outline", "archive", "old", "misc",
        ],
      },
    ],
  },
  staff: {
    id: "staff",
    label: "Staff (School / College)",
    description: "Circulars, grades, rosters, deadlines, schedules, and faculty memos.",
    tiers: [
      {
        name: "high",
        rank: 3,
        weight: 3,
        keywords: [
          "urgent", "deadline", "circular", "grades", "roster", "exam",
          "notice", "attendance", "evaluation", "faculty", "approval", "compliance",
        ],
      },
      {
        name: "medium",
        rank: 2,
        weight: 2,
        keywords: [
          "schedule", "timetable", "memo", "syllabus", "meeting", "minutes",
          "curriculum", "committee", "report", "leave", "budget",
        ],
      },
      {
        name: "low",
        rank: 1,
        weight: 1,
        keywords: [
          "notes", "draft", "template", "archive", "reference", "handbook", "misc",
        ],
      },
    ],
  },
  office_clerk: {
    id: "office_clerk",
    label: "Office Clerk",
    description: "Invoices, billing, mail dispatch, vouchers, registers, and schedules.",
    tiers: [
      {
        name: "high",
        rank: 3,
        weight: 3,
        keywords: [
          "urgent", "deadline", "invoice", "billing", "voucher", "dispatch",
          "receipt", "payment", "filing", "order", "approval", "form",
        ],
      },
      {
        name: "medium",
        rank: 2,
        weight: 2,
        keywords: [
          "schedule", "memo", "mail", "register", "correspondence", "appointment",
          "inventory", "ledger", "directory", "log", "report",
        ],
      },
      {
        name: "low",
        rank: 1,
        weight: 1,
        keywords: [
          "notes", "draft", "template", "archive", "copy", "misc",
        ],
      },
    ],
  },
  records_specialist: {
    id: "records_specialist",
    label: "Records & Information Specialist",
    description: "Retention schedules, compliance audits, metadata, and record disposition.",
    tiers: [
      {
        name: "high",
        rank: 3,
        weight: 3,
        keywords: [
          "retention", "compliance", "audit", "confidential", "disposition",
          "classification", "vital", "policy", "deadline", "legal", "gdpr", "hipaa",
        ],
      },
      {
        name: "medium",
        rank: 2,
        weight: 2,
        keywords: [
          "metadata", "taxonomy", "registry", "governance", "lifecycle",
          "record", "records", "index", "inventory", "catalog", "workflow",
        ],
      },
      {
        name: "low",
        rank: 1,
        weight: 1,
        keywords: [
          "notes", "draft", "archive", "legacy", "reference", "sample",
        ],
      },
    ],
  },
  digital_asset_manager: {
    id: "digital_asset_manager",
    label: "Digital Asset Manager",
    description: "Master assets, licensing, rights, campaigns, metadata, and renditions.",
    tiers: [
      {
        name: "high",
        rank: 3,
        weight: 3,
        keywords: [
          "master", "final", "license", "licensing", "copyright", "rights",
          "release", "approved", "campaign", "brand", "deadline", "urgent",
        ],
      },
      {
        name: "medium",
        rank: 2,
        weight: 2,
        keywords: [
          "asset", "assets", "metadata", "rendition", "resolution", "media",
          "catalog", "collection", "raw", "vector", "tag", "preview",
        ],
      },
      {
        name: "low",
        rank: 1,
        weight: 1,
        keywords: [
          "draft", "wip", "thumbnail", "archive", "backup", "temp",
        ],
      },
    ],
  },
  archivist: {
    id: "archivist",
    label: "Archivist",
    description: "Provenance, preservation, accession records, manuscripts, and finding aids.",
    tiers: [
      {
        name: "high",
        rank: 3,
        weight: 3,
        keywords: [
          "preservation", "provenance", "accession", "conservation", "restricted",
          "fragile", "rare", "deed", "collection", "finding", "urgent",
        ],
      },
      {
        name: "medium",
        rank: 2,
        weight: 2,
        keywords: [
          "manuscript", "catalog", "chronology", "transcript", "microfilm",
          "appraisal", "series", "box", "inventory", "archival", "curator",
        ],
      },
      {
        name: "low",
        rank: 1,
        weight: 1,
        keywords: [
          "duplicate", "ephemera", "notes", "draft", "reference", "misc",
        ],
      },
    ],
  },
  virtual_assistant: {
    id: "virtual_assistant",
    label: "Virtual Assistant",
    description: "Client follow-ups, travel itineraries, bookings, calendars, and expenses.",
    tiers: [
      {
        name: "high",
        rank: 3,
        weight: 3,
        keywords: [
          "urgent", "asap", "deadline", "flight", "itinerary", "booking",
          "calendar", "client", "invoice", "reminder", "vip", "followup",
        ],
      },
      {
        name: "medium",
        rank: 2,
        weight: 2,
        keywords: [
          "meeting", "agenda", "minutes", "travel", "schedule", "expense",
          "email", "proposal", "onboarding", "task", "coordination",
        ],
      },
      {
        name: "low",
        rank: 1,
        weight: 1,
        keywords: [
          "notes", "draft", "template", "research", "archive", "misc",
        ],
      },
    ],
  },
  database_admin: {
    id: "database_admin",
    label: "Database Administrator",
    description: "Backups, recovery, migrations, incidents, schemas, and query tuning.",
    tiers: [
      {
        name: "high",
        rank: 3,
        weight: 3,
        keywords: [
          "backup", "restore", "recovery", "outage", "incident", "failover",
          "migration", "security", "audit", "production", "prod", "corruption",
          "deadlock", "urgent",
        ],
      },
      {
        name: "medium",
        rank: 2,
        weight: 2,
        keywords: [
          "schema", "query", "index", "replication", "tuning", "partition",
          "trigger", "sql", "tablespace", "snapshot", "cluster", "database",
        ],
      },
      {
        name: "low",
        rank: 1,
        weight: 1,
        keywords: [
          "dev", "staging", "sandbox", "notes", "sample", "log", "archive",
        ],
      },
    ],
  },
  employee: {
    id: "employee",
    label: "Employee / Office",
    description: "Urgent approvals, invoices, payroll, client work, and reports.",
    tiers: [
      {
        name: "high",
        rank: 3,
        weight: 3,
        keywords: [
          "urgent", "asap", "deadline", "invoice", "payroll", "contract",
          "approval", "escalation", "payment", "tax", "critical", "client",
        ],
      },
      {
        name: "medium",
        rank: 2,
        weight: 2,
        keywords: [
          "report", "meeting", "minutes", "project", "proposal", "review",
          "budget", "roadmap", "schedule", "summary", "receipt",
        ],
      },
      {
        name: "low",
        rank: 1,
        weight: 1,
        keywords: [
          "notes", "draft", "memo", "archive", "backup", "temp", "readme",
        ],
      },
    ],
  },
  general: {
    id: "general",
    label: "General",
    description: "Balanced rules for everyday personal and business documents.",
    tiers: [
      {
        name: "high",
        rank: 3,
        weight: 3,
        keywords: [
          "urgent", "deadline", "invoice", "asap", "critical", "important",
          "contract", "legal", "tax", "payment",
        ],
      },
      {
        name: "medium",
        rank: 2,
        weight: 2,
        keywords: [
          "report", "meeting", "schedule", "project", "proposal", "review",
          "receipt", "summary", "plan",
        ],
      },
      {
        name: "low",
        rank: 1,
        weight: 1,
        keywords: [
          "notes", "draft", "archive", "temp", "backup", "readme", "misc",
        ],
      },
    ],
  },
};

const TIER_RANK = new Map([
  ["high", 3],
  ["medium", 2],
  ["low", 1],
  ["unclassified", 0],
]);

/**
 * Normalizes custom tier configuration from a preset or user payload.
 * @param {Array<object>} rawTiers
 * @returns {Array<object>}
 */
function normalizeTiers(rawTiers) {
  const defaults = ROLE_PRESETS.general.tiers;
  if (!Array.isArray(rawTiers) || rawTiers.length === 0) {
    return defaults.map((tier) => ({ ...tier, keywords: [...tier.keywords] }));
  }

  return defaults.map((baseTier) => {
    const incoming = rawTiers.find((t) => t && t.name === baseTier.name);
    const keywords = Array.isArray(incoming && incoming.keywords)
      ? Array.from(
          new Set(
            incoming.keywords
              .map((kw) => String(kw).trim())
              .filter((kw) => kw.length > 0)
          )
        )
      : [...baseTier.keywords];

    return {
      name: baseTier.name,
      rank: baseTier.rank,
      weight: baseTier.weight,
      keywords,
    };
  });
}

/**
 * Escapes special regular expression characters in a keyword string.
 * @param {string} value
 * @returns {string}
 */
function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Builds a case-insensitive regex for a keyword using alphanumeric boundaries
 * so underscore-separated filenames (e.g., urgent_invoice.pdf) still match.
 * @param {string} keyword
 * @returns {RegExp}
 */
function buildKeywordRegex(keyword) {
  const escaped = escapeRegex(keyword);
  const prefix = /^[a-z0-9]/i.test(keyword) ? "(?<![a-z0-9])" : "";
  const suffix = /[a-z0-9]$/i.test(keyword) ? "(?![a-z0-9])" : "";
  return new RegExp(`${prefix}${escaped}${suffix}`, "i");
}

/**
 * Reads a file's UTF-8 text strictly read-only if it is within the size limit
 * and does not appear to be binary (contains no null bytes).
 * @param {string} filePath
 * @param {number} sizeBytes
 * @returns {{ content: string | null, checked: boolean }}
 */
function readTextContentIfSafe(filePath, sizeBytes) {
  if (sizeBytes > MAX_FILE_SIZE_BYTES) {
    return { content: null, checked: false };
  }

  try {
    const buffer = fs.readFileSync(filePath);
    if (buffer.includes(0)) {
      return { content: null, checked: false };
    }
    return { content: buffer.toString("utf8"), checked: true };
  } catch {
    return { content: null, checked: false };
  }
}

/**
 * Derives a clean heading for display/indexing by scanning the document content
 * strictly read-only, falling back to a readable version of the original name.
 * Never edits the source file or filename.
 * @param {string} name
 * @param {string | null} content
 * @param {boolean} isDirectory
 * @returns {{ heading: string, source: string }}
 */
function extractDocumentHeading(name, content, isDirectory) {
  if (!isDirectory && content) {
    const htmlTitleMatch = content.match(/<title[^>]*>([^<\r\n]+)<\/title>/i)
      || content.match(/<h1[^>]*>([^<\r\n]+)<\/h1>/i);
    if (htmlTitleMatch && htmlTitleMatch[1].trim()) {
      return {
        heading: htmlTitleMatch[1].trim().slice(0, 90),
        source: "content",
      };
    }

    const lines = content.split(/\r?\n/);
    for (const rawLine of lines.slice(0, 25)) {
      const line = rawLine.trim();
      if (!line || line === "---" || line === "```") {
        continue;
      }

      const mdHeading = line.match(/^#{1,3}\s+(.+)$/);
      if (mdHeading && mdHeading[1].trim()) {
        return {
          heading: mdHeading[1].trim().slice(0, 90),
          source: "content",
        };
      }

      const labeledHeader = line.match(/^(?:subject|title|topic|re|heading)\s*:\s*(.+)$/i);
      if (labeledHeader && labeledHeader[1].trim()) {
        return {
          heading: labeledHeader[1].trim().slice(0, 90),
          source: "content",
        };
      }
    }

    for (const rawLine of lines.slice(0, 15)) {
      const cleaned = rawLine.replace(/^[#>*\-\s]+/, "").trim();
      if (cleaned.length >= 3 && !cleaned.startsWith("{") && !cleaned.startsWith("<")) {
        return {
          heading: cleaned.slice(0, 90),
          source: "content",
        };
      }
    }
  }

  const baseName = isDirectory ? name : name.replace(/\.[^.]+$/, "");
  const readable = baseName.replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
  return {
    heading: readable || name,
    source: "name",
  };
}

/**
 * Extracts the study concept/topic a student document focuses on, strictly read-only.
 * @param {string} name
 * @param {string | null} content
 * @param {string} generatedHeading
 * @param {boolean} isDirectory
 * @returns {string | null}
 */
function extractConceptSubheading(name, content, generatedHeading, isDirectory) {
  const normalizedMain = (generatedHeading || "").trim().toLowerCase();

  if (!isDirectory && content) {
    const htmlSubMatch = content.match(/<h[23][^>]*>([^<\r\n]+)<\/h[23]>/i);
    if (htmlSubMatch && htmlSubMatch[1].trim()) {
      const candidate = htmlSubMatch[1].trim().slice(0, 80);
      if (candidate.toLowerCase() !== normalizedMain) {
        return candidate;
      }
    }

    const lines = content.split(/\r?\n/);
    for (const rawLine of lines.slice(0, 40)) {
      const line = rawLine.trim();
      if (!line) {
        continue;
      }

      const labeledConcept = line.match(
        /^(?:concept|topic|chapter|unit|subject|module|lesson|course|focus)\s*:\s*(.+)$/i
      );
      if (labeledConcept && labeledConcept[1].trim()) {
        const candidate = labeledConcept[1].trim().slice(0, 80);
        if (candidate.toLowerCase() !== normalizedMain) {
          return candidate;
        }
      }

      const subHeading = line.match(/^#{2,3}\s+(.+)$/);
      if (subHeading && subHeading[1].trim()) {
        const candidate = subHeading[1].trim().slice(0, 80);
        if (candidate.toLowerCase() !== normalizedMain) {
          return candidate;
        }
      }
    }
  }

  const terms = extractDomainTerms([{ name, content }], 4).filter(
    (term) => !normalizedMain.includes(term.toLowerCase())
  );
  if (terms.length > 0) {
    return terms.slice(0, 3).map(formatTopicLabel).join(" · ");
  }

  return isDirectory ? null : generatedHeading;
}

const NON_PERSON_PHRASES = new Set([
  "supreme court", "high court", "district court", "trial court", "appeals court",
  "united states", "new york", "los angeles", "san francisco", "case no",
  "exhibit a", "exhibit b", "exhibit c", "section one", "article one",
  "dear sir", "dear madam", "best regards", "sincerely yours", "all rights",
  "last updated", "read only", "table of contents",
]);

const ROLE_PATTERNS = [
  { regex: /^(?:plaintiff|claimant|complainant|petitioner|appellant)\s*:\s*([A-Z][A-Za-z.'-]+(?:\s+[A-Z][A-Za-z.'-]+){0,3})/i, role: "Plaintiff / Petitioner" },
  { regex: /^(?:defendant|respondent|accused|appellee)\s*:\s*([A-Z][A-Za-z.'-]+(?:\s+[A-Z][A-Za-z.'-]+){0,3})/i, role: "Defendant / Respondent" },
  { regex: /^(?:witness|deponent|affiant)\s*:\s*([A-Z][A-Za-z.'-]+(?:\s+[A-Z][A-Za-z.'-]+){0,3})/i, role: "Witness" },
  { regex: /^(?:client)\s*:\s*([A-Z][A-Za-z.'-]+(?:\s+[A-Z][A-Za-z.'-]+){0,3})/i, role: "Client" },
  { regex: /^(?:counsel|attorney|lawyer|advocate)\s*:\s*([A-Z][A-Za-z.'-]+(?:\s+[A-Z][A-Za-z.'-]+){0,3})/i, role: "Counsel" },
  { regex: /^(?:judge|justice|magistrate)\s*:\s*([A-Z][A-Za-z.'-]+(?:\s+[A-Z][A-Za-z.'-]+){0,3})/i, role: "Judge" },
  { regex: /^(?:expert)\s*:\s*([A-Z][A-Za-z.'-]+(?:\s+[A-Z][A-Za-z.'-]+){0,3})/i, role: "Expert" },
];

const LEGAL_ACTION_VERBS = /\b(?:testified|stated|alleged|claimed|signed|filed|submitted|witnessed|represented|executed|breached|agreed|confirmed|denied|reported|owed|paid|served)\b/i;

/**
 * Cleans and validates a candidate person/party name for case character sketches.
 * @param {string} rawName
 * @returns {string | null}
 */
function normalizeCharacterName(rawName) {
  const cleaned = String(rawName || "")
    .replace(/^(?:Mr\.|Ms\.|Mrs\.|Dr\.|Hon\.|Adv\.|Atty\.)\s+/i, "")
    .replace(/[.,;:!?()[\]"]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();

  if (cleaned.length < 3 || cleaned.length > 48) {
    return null;
  }
  if (NON_PERSON_PHRASES.has(cleaned.toLowerCase())) {
    return null;
  }
  if (/\d/.test(cleaned)) {
    return null;
  }
  return cleaned;
}

/**
 * Builds read-only case character sketches across legal documents, summarizing
 * detected roles and key facts/mentions per character.
 * @param {Array<object>} rawItems
 * @returns {{ sketches: Array<object>, charactersByPath: Map<string, Array<string>> }}
 */
function buildCaseCharacterSketches(rawItems) {
  const characterMap = new Map();
  const charactersByPath = new Map();

  function registerCharacter(rawName, role, sourcePath, factLine) {
    const name = normalizeCharacterName(rawName);
    if (!name) {
      return;
    }

    const key = name.toLowerCase();
    const existing = characterMap.get(key) || {
      name,
      role: role || "Party / Mentioned",
      mentions: 0,
      sources: [],
      facts: [],
    };

    if (role && existing.role === "Party / Mentioned") {
      existing.role = role;
    }
    existing.mentions += 1;

    if (sourcePath && !existing.sources.includes(sourcePath)) {
      existing.sources.push(sourcePath);
    }

    if (factLine) {
      const compactFact = factLine.replace(/\s+/g, " ").trim().slice(0, 180);
      if (compactFact.length >= 12 && !existing.facts.includes(compactFact) && existing.facts.length < 3) {
        existing.facts.push(compactFact);
      }
    }

    characterMap.set(key, existing);

    if (sourcePath) {
      const list = charactersByPath.get(sourcePath) || [];
      if (!list.includes(existing.name)) {
        list.push(existing.name);
      }
      charactersByPath.set(sourcePath, list);
    }
  }

  for (const item of rawItems) {
    if (!item.content) {
      continue;
    }

    const lines = item.content.split(/\r?\n/);
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) {
        continue;
      }

      for (const { regex, role } of ROLE_PATTERNS) {
        const match = line.match(regex);
        if (match && match[1]) {
          registerCharacter(match[1], role, item.relativePath, line);
        }
      }

      const captionMatch = line.match(
        /\b([A-Z][A-Za-z.'-]+(?:\s+[A-Z][A-Za-z.'-]+){0,2})\s+(?:v\.|vs\.)\s+([A-Z][A-Za-z.'-]+(?:\s+[A-Z][A-Za-z.'-]+){0,2})\b/
      );
      if (captionMatch) {
        registerCharacter(captionMatch[1], "Plaintiff / Petitioner", item.relativePath, line);
        registerCharacter(captionMatch[2], "Defendant / Respondent", item.relativePath, line);
      }

      const titledRegex = /\b(?:Mr\.|Ms\.|Mrs\.|Dr\.|Hon\.|Judge|Justice|Adv\.|Atty\.)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2})/g;
      let titledMatch;
      while ((titledMatch = titledRegex.exec(line)) !== null) {
        const prefix = titledMatch[0].toLowerCase();
        const role = prefix.startsWith("judge") || prefix.startsWith("justice") || prefix.startsWith("hon.")
          ? "Judge"
          : (prefix.startsWith("adv.") || prefix.startsWith("atty.") ? "Counsel" : "Party / Mentioned");
        registerCharacter(titledMatch[1], role, item.relativePath, line);
      }
    }

    const sentences = item.content.split(/(?<=[.!?])\s+|\r?\n/);
    for (const sentence of sentences) {
      const cleanSentence = sentence.trim();
      if (cleanSentence.length < 15) {
        continue;
      }

      for (const entry of characterMap.values()) {
        if (entry.facts.length >= 3) {
          continue;
        }
        const namePattern = buildKeywordRegex(entry.name);
        if (namePattern.test(cleanSentence)) {
          registerCharacter(entry.name, null, item.relativePath, cleanSentence);
        }
      }

      if (LEGAL_ACTION_VERBS.test(cleanSentence)) {
        const namedMatches = cleanSentence.match(/\b[A-Z][a-z]{1,18}\s+[A-Z][a-z]{1,18}\b/g) || [];
        for (const candidate of namedMatches) {
          registerCharacter(candidate, "Party / Mentioned", item.relativePath, cleanSentence);
        }
      }
    }
  }

  const sketches = Array.from(characterMap.values()).sort(
    (a, b) => (b.mentions - a.mentions) || a.name.localeCompare(b.name)
  );

  return { sketches, charactersByPath };
}

/**
 * Evaluates an item's name and optional text content against configured tiers
 * without modifying any source data.
 * @param {string} name
 * @param {string | null} content
 * @param {Array<object>} tiers
 * @returns {{ importance: string, score: number, matchedKeywords: Array<object> }}
 */
function evaluateImportance(name, content, tiers) {
  let score = 0;
  let highestTier = "unclassified";
  let highestRank = 0;
  const matchedKeywords = [];

  for (const tier of tiers) {
    for (const keyword of tier.keywords) {
      const pattern = buildKeywordRegex(keyword);
      const sources = [];

      if (pattern.test(name)) {
        sources.push("name");
        score += tier.weight * NAME_MATCH_MULTIPLIER;
      }

      if (content !== null && pattern.test(content)) {
        sources.push("content");
        score += tier.weight * CONTENT_MATCH_MULTIPLIER;
      }

      if (sources.length === 0) {
        continue;
      }

      matchedKeywords.push({ keyword, tier: tier.name, sources });
      if (tier.rank > highestRank) {
        highestRank = tier.rank;
        highestTier = tier.name;
      }
    }
  }

  return { importance: highestTier, score, matchedKeywords };
}

/**
 * Extracts meaningful domain terms from documents to learn a role profile.
 * @param {Array<object>} rawItems
 * @param {number} [limit]
 * @returns {Array<string>}
 */
function extractDomainTerms(rawItems, limit = 10) {
  const termStats = new Map();

  for (const item of rawItems) {
    const sampleText = `${item.name} ${item.content ? item.content.slice(0, 6000) : ""}`;
    const tokens = sampleText.toLowerCase().match(/[a-z][a-z0-9_-]{2,}/g) || [];
    const seenInDoc = new Set();

    for (const rawToken of tokens) {
      const token = rawToken.replace(/^[_-]+|[_-]+$/g, "");
      if (token.length < 3 || token.length > 28 || STOP_WORDS.has(token) || /^\d+$/.test(token)) {
        continue;
      }

      const entry = termStats.get(token) || { term: token, total: 0, docs: 0 };
      entry.total += 1;
      if (!seenInDoc.has(token)) {
        entry.docs += 1;
        seenInDoc.add(token);
      }
      termStats.set(token, entry);
    }
  }

  return Array.from(termStats.values())
    .sort((a, b) => (b.docs - a.docs) || (b.total - a.total) || a.term.localeCompare(b.term))
    .slice(0, limit)
    .map((entry) => entry.term);
}

/**
 * Formats a clean title-case label from a topic term.
 * @param {string} term
 * @returns {string}
 */
function formatTopicLabel(term) {
  return term
    .split(/[_-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

/**
 * Inspects documents, infers the best matching role (built-in or previously learned),
 * learns new domain terms from the documents, and returns a role profile.
 * @param {Array<object>} rawItems
 * @param {object} [savedLearnedRoles]
 * @returns {object}
 */
function detectAndLearnRole(rawItems, savedLearnedRoles = {}) {
  const candidates = [];

  for (const preset of Object.values(ROLE_PRESETS)) {
    if (preset.id !== "general") {
      candidates.push({ ...preset, isLearned: false });
    }
  }

  if (savedLearnedRoles && typeof savedLearnedRoles === "object") {
    for (const learned of Object.values(savedLearnedRoles)) {
      if (learned && learned.id && Array.isArray(learned.tiers)) {
        candidates.push({
          ...learned,
          tiers: normalizeTiers(learned.tiers),
          isLearned: true,
        });
      }
    }
  }

  let bestCandidate = null;
  let bestScore = 0;

  for (const candidate of candidates) {
    let totalScore = 0;
    for (const item of rawItems) {
      const evaluation = evaluateImportance(item.name, item.content, candidate.tiers);
      totalScore += evaluation.score;
    }

    if (totalScore > bestScore) {
      bestScore = totalScore;
      bestCandidate = candidate;
    }
  }

  const domainTerms = extractDomainTerms(rawItems, 12);

  if (bestCandidate && bestScore > 0) {
    const existingKeywords = new Set(
      bestCandidate.tiers.flatMap((tier) => tier.keywords.map((kw) => kw.toLowerCase()))
    );
    const newlyLearned = domainTerms.filter((term) => !existingKeywords.has(term)).slice(0, 6);
    const mergedTiers = normalizeTiers(bestCandidate.tiers);

    if (newlyLearned.length > 0) {
      const mediumTier = mergedTiers.find((t) => t.name === "medium");
      if (mediumTier) {
        mediumTier.keywords = Array.from(new Set([...mediumTier.keywords, ...newlyLearned]));
      }
    }

    return {
      id: bestCandidate.id,
      label: bestCandidate.label,
      description: bestCandidate.description || "Detected automatically from your documents.",
      isLearned: Boolean(bestCandidate.isLearned || newlyLearned.length > 0),
      matchedScore: bestScore,
      learnedKeywords: newlyLearned,
      tiers: mergedTiers,
    };
  }

  const topTopic = domainTerms[0] ? formatTopicLabel(domainTerms[0]) : "Custom Documents";
  const learnedId = `learned_${(domainTerms[0] || "custom").replace(/[^a-z0-9]+/g, "_")}`;
  const highLearned = domainTerms.slice(0, 4);
  const mediumLearned = domainTerms.slice(4, 10);

  const customTiers = normalizeTiers([
    {
      name: "high",
      keywords: Array.from(new Set([...ROLE_PRESETS.general.tiers[0].keywords, ...highLearned])),
    },
    {
      name: "medium",
      keywords: Array.from(new Set([...ROLE_PRESETS.general.tiers[1].keywords, ...mediumLearned])),
    },
    {
      name: "low",
      keywords: ROLE_PRESETS.general.tiers[2].keywords,
    },
  ]);

  return {
    id: learnedId,
    label: `Learned Role: ${topTopic}`,
    description: "Automatically created from the recurring topics in your documents.",
    isLearned: true,
    matchedScore: 0,
    learnedKeywords: domainTerms.slice(0, 10),
    tiers: customTiers,
  };
}

/**
 * Persists a learned role into organizer-settings.json (never touching user documents).
 * @param {string} appDir
 * @param {object} roleProfile
 */
function persistLearnedRole(appDir, roleProfile) {
  if (!roleProfile || !roleProfile.id || !roleProfile.isLearned) {
    return;
  }

  const current = loadSettings(appDir);
  const learnedRoles = current.learnedRoles && typeof current.learnedRoles === "object"
    ? { ...current.learnedRoles }
    : {};

  learnedRoles[roleProfile.id] = {
    id: roleProfile.id,
    label: roleProfile.label,
    description: roleProfile.description,
    tiers: normalizeTiers(roleProfile.tiers),
    updatedAt: new Date().toISOString(),
  };

  saveSettings(appDir, { ...current, learnedRoles });
}

/**
 * Inspects a single directory entry strictly read-only.
 * @param {string} rootDir
 * @param {string} currentDir
 * @param {fs.Dirent} dirent
 * @param {object} config
 * @returns {object | null}
 */
function readRawEntry(rootDir, currentDir, dirent, config) {
  const isAppDir = path.resolve(currentDir) === APP_DIR;
  if (
    SYSTEM_IGNORE_NAMES.has(dirent.name) ||
    (isAppDir && APP_OWN_FILES.has(dirent.name)) ||
    config.ignoreNames.has(dirent.name)
  ) {
    return null;
  }

  const fullPath = path.join(currentDir, dirent.name);
  const relativePath = path.relative(rootDir, fullPath) || dirent.name;
  if (config.excludedPaths.has(relativePath)) {
    return null;
  }

  let stats;
  try {
    stats = fs.statSync(fullPath);
  } catch {
    return null;
  }

  const isDirectory = stats.isDirectory();
  const isFile = stats.isFile();
  if (!isDirectory && !isFile) {
    return null;
  }

  const textResult = isFile
    ? readTextContentIfSafe(fullPath, stats.size)
    : { content: null, checked: false };

  return {
    name: dirent.name,
    relativePath,
    type: isDirectory ? "directory" : "file",
    path: fullPath,
    sizeBytes: isFile ? stats.size : null,
    modifiedAt: stats.mtime.toISOString(),
    content: textResult.content,
    contentChecked: textResult.checked,
  };
}

/**
 * Recursively or top-level collects raw entries strictly read-only.
 * @param {string} rootDir
 * @param {string} currentDir
 * @param {object} config
 * @param {Array<object>} collected
 */
function collectRawEntries(rootDir, currentDir, config, collected) {
  const dirents = fs.readdirSync(currentDir, { withFileTypes: true });
  for (const dirent of dirents) {
    if (dirent.name === "node_modules" || dirent.name === ".git") {
      continue;
    }

    const entry = readRawEntry(rootDir, currentDir, dirent, config);
    if (!entry) {
      continue;
    }

    collected.push(entry);

    if (config.recursive && entry.type === "directory") {
      try {
        collectRawEntries(rootDir, entry.path, config, collected);
      } catch {
        // Skip unreadable subdirectories without failing the whole scan.
      }
    }
  }
}

/**
 * Compares two evaluated items from highest importance to lowest.
 * @param {object} a
 * @param {object} b
 * @returns {number}
 */
function compareByImportance(a, b) {
  const rankDiff = (TIER_RANK.get(b.importance) || 0) - (TIER_RANK.get(a.importance) || 0);
  if (rankDiff !== 0) {
    return rankDiff;
  }

  if (b.score !== a.score) {
    return b.score - a.score;
  }

  return a.relativePath.localeCompare(b.relativePath, undefined, { sensitivity: "base" });
}

/**
 * Scores raw document entries, derives headings, learns/detects role when auto,
 * and builds the sorted organized index output.
 * @param {Array<object>} rawItems
 * @param {string} locationLabel
 * @param {object} [options]
 * @returns {object}
 */
function finalizeOrganizedIndex(rawItems, locationLabel, options = {}) {
  const savedSettings = loadSettings(APP_DIR);
  const hasExplicitTiers = Array.isArray(options.tiers) && options.tiers.length > 0;
  const overrides = options.overrides && typeof options.overrides === "object" ? options.overrides : {};

  let activeRoleProfile;
  if (hasExplicitTiers) {
    const preset = ROLE_PRESETS[options.role]
      || (savedSettings.learnedRoles && savedSettings.learnedRoles[options.role])
      || ROLE_PRESETS.general;
    activeRoleProfile = {
      id: preset.id,
      label: preset.label,
      description: preset.description || "",
      isLearned: Boolean(savedSettings.learnedRoles && savedSettings.learnedRoles[preset.id]),
      matchedScore: 0,
      learnedKeywords: [],
      tiers: normalizeTiers(options.tiers),
    };
  } else {
    activeRoleProfile = detectAndLearnRole(rawItems, savedSettings.learnedRoles);
    const isAppRootOnly = path.resolve(locationLabel) === APP_DIR;
    if (options.persistLearned !== false && rawItems.length > 0 && !isAppRootOnly) {
      persistLearnedRole(APP_DIR, activeRoleProfile);
    }
  }

  const isLawyerRole = activeRoleProfile.id === "lawyer";
  const isStudentRole = activeRoleProfile.id === "student";
  const caseSketchResult = isLawyerRole
    ? buildCaseCharacterSketches(rawItems)
    : { sketches: [], charactersByPath: new Map() };

  const items = rawItems.map((entry) => {
    const isDirectory = entry.type === "directory";
    const evaluation = evaluateImportance(entry.name, entry.content, activeRoleProfile.tiers);
    const headingInfo = extractDocumentHeading(entry.name, entry.content, isDirectory);
    const conceptSubheading = isStudentRole
      ? extractConceptSubheading(entry.name, entry.content, headingInfo.heading, isDirectory)
      : null;
    const mentionedCharacters = isLawyerRole
      ? (caseSketchResult.charactersByPath.get(entry.relativePath) || [])
      : [];
    const manualTier = overrides[entry.relativePath];
    const hasValidOverride = TIER_RANK.has(manualTier);
    const finalImportance = hasValidOverride ? manualTier : evaluation.importance;

    return {
      name: entry.name,
      generatedHeading: headingInfo.heading,
      headingSource: headingInfo.source,
      conceptSubheading,
      mentionedCharacters,
      relativePath: entry.relativePath,
      type: entry.type,
      path: entry.path,
      sizeBytes: entry.sizeBytes,
      modifiedAt: entry.modifiedAt,
      importance: finalImportance,
      autoImportance: evaluation.importance,
      manualOverride: hasValidOverride ? manualTier : null,
      score: evaluation.score,
      matchedKeywords: evaluation.matchedKeywords,
      contentChecked: Boolean(entry.contentChecked),
    };
  });

  items.sort(compareByImportance);

  const groupedByImportance = {
    high: [],
    medium: [],
    low: [],
    unclassified: [],
  };

  for (const item of items) {
    groupedByImportance[item.importance].push(item);
  }

  return {
    generatedAt: new Date().toISOString(),
    directory: locationLabel,
    role: activeRoleProfile.id,
    detectedRole: activeRoleProfile,
    characterSketches: caseSketchResult.sketches,
    recursive: Boolean(options.recursive),
    totalItems: items.length,
    summary: {
      high: groupedByImportance.high.length,
      medium: groupedByImportance.medium.length,
      low: groupedByImportance.low.length,
      unclassified: groupedByImportance.unclassified.length,
    },
    groupedByImportance,
    items,
  };
}

/**
 * Scans the target directory strictly read-only and returns an organized index.
 * @param {string} targetDir
 * @param {object} [options]
 * @returns {object}
 */
function buildOrganizedIndex(targetDir, options = {}) {
  const resolvedDir = path.resolve(targetDir || process.cwd());
  const stats = fs.statSync(resolvedDir);
  if (!stats.isDirectory()) {
    throw new Error(`Not a directory: ${resolvedDir}`);
  }

  const config = {
    recursive: Boolean(options.recursive),
    excludedPaths: new Set(Array.isArray(options.excludedPaths) ? options.excludedPaths : []),
    ignoreNames: new Set(Array.isArray(options.ignoreNames) ? options.ignoreNames : []),
  };

  const rawItems = [];
  collectRawEntries(resolvedDir, resolvedDir, config, rawItems);
  return finalizeOrganizedIndex(rawItems, resolvedDir, options);
}

/**
 * Organizes documents added directly in the UI without writing or editing source files.
 * @param {Array<object>} documents
 * @param {object} [options]
 * @returns {object}
 */
function organizeAddedDocuments(documents, options = {}) {
  if (!Array.isArray(documents)) {
    throw new Error("Expected an array of documents.");
  }

  const excludedPaths = new Set(Array.isArray(options.excludedPaths) ? options.excludedPaths : []);
  const rawItems = documents
    .filter((doc) => doc && typeof doc.name === "string" && doc.name.trim().length > 0)
    .map((doc) => {
      const name = doc.name.trim();
      const relativePath = typeof doc.relativePath === "string" && doc.relativePath.trim()
        ? doc.relativePath.trim()
        : name;
      const content = typeof doc.content === "string" ? doc.content : null;

      return {
        name,
        relativePath,
        type: "file",
        path: relativePath,
        sizeBytes: typeof doc.sizeBytes === "number" ? doc.sizeBytes : (content ? Buffer.byteLength(content, "utf8") : 0),
        modifiedAt: doc.modifiedAt || new Date().toISOString(),
        content,
        contentChecked: content !== null,
      };
    })
    .filter((item) => !excludedPaths.has(item.relativePath));

  return finalizeOrganizedIndex(rawItems, options.label || "Added Documents", options);
}

/**
 * Lists readable subdirectories inside a path for visual folder picking.
 * @param {string} dirPath
 * @returns {object}
 */
function browseDirectory(dirPath) {
  const resolvedDir = path.resolve(dirPath || process.cwd());
  const stats = fs.statSync(resolvedDir);
  if (!stats.isDirectory()) {
    throw new Error(`Not a directory: ${resolvedDir}`);
  }

  const parentDir = path.dirname(resolvedDir);
  const dirents = fs.readdirSync(resolvedDir, { withFileTypes: true });
  const folders = [];

  for (const dirent of dirents) {
    if (dirent.name.startsWith(".")) {
      continue;
    }

    const fullPath = path.join(resolvedDir, dirent.name);
    try {
      if (fs.statSync(fullPath).isDirectory()) {
        folders.push({ name: dirent.name, path: fullPath });
      }
    } catch {
      // Ignore inaccessible entries.
    }
  }

  folders.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));

  return {
    currentPath: resolvedDir,
    parentPath: parentDir !== resolvedDir ? parentDir : null,
    folders,
  };
}

/**
 * Returns common starting folders on the user's machine that actually exist.
 * @param {string} defaultDir
 * @returns {Array<{ label: string, path: string }>}
 */
function getQuickLocations(defaultDir) {
  const home = os.homedir();
  const candidates = [
    { label: "Current Folder", path: path.resolve(defaultDir) },
    { label: "Desktop", path: path.join(home, "Desktop") },
    { label: "Documents", path: path.join(home, "Documents") },
    { label: "Downloads", path: path.join(home, "Downloads") },
    { label: "Home", path: home },
  ];

  const seen = new Set();
  return candidates.filter((entry) => {
    if (seen.has(entry.path)) {
      return false;
    }
    seen.add(entry.path);
    try {
      return fs.statSync(entry.path).isDirectory();
    } catch {
      return false;
    }
  });
}

/**
 * Loads saved user settings (custom role keywords, learned roles, overrides) if present.
 * @param {string} appDir
 * @returns {object}
 */
function loadSettings(appDir) {
  const settingsPath = path.join(appDir, SETTINGS_FILE_NAME);
  try {
    const raw = fs.readFileSync(settingsPath, "utf8");
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * Saves user settings without touching source files.
 * @param {string} appDir
 * @param {object} settings
 * @returns {string}
 */
function saveSettings(appDir, settings) {
  const settingsPath = path.join(appDir, SETTINGS_FILE_NAME);
  fs.writeFileSync(settingsPath, `${JSON.stringify(settings, null, 2)}\n`, "utf8");
  return settingsPath;
}

module.exports = {
  DEFAULT_OUTPUT_FILE_NAME,
  ROLE_PRESETS,
  browseDirectory,
  buildOrganizedIndex,
  getQuickLocations,
  loadSettings,
  normalizeTiers,
  organizeAddedDocuments,
  saveSettings,
};
