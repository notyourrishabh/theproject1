"use strict";

const MAX_READ_BYTES = 1024 * 1024;
const TIER_ORDER = ["high", "medium", "low", "unclassified"];
const TIER_LABELS = {
  high: "High Importance",
  medium: "Medium Importance",
  low: "Low Importance",
  unclassified: "Unclassified",
};

const state = {
  role: "auto",
  detectedRole: null,
  tiers: [],
  useCustomTiers: false,
  mode: "folder", // "folder" | "files"
  addedFiles: [],
  targetDir: "",
  recursive: false,
  filterTier: "all",
  searchQuery: "",
  overrides: {},
  excludedPaths: [],
  indexData: null,
  sketchesOpen: true,
  openGroups: {
    high: true,
    medium: true,
    low: true,
    unclassified: false,
  },
};

const els = {
  loadingPill: document.getElementById("loadingPill"),
  statusBar: document.getElementById("statusBar"),
  dropZone: document.getElementById("dropZone"),
  filePickerInput: document.getElementById("filePickerInput"),
  chooseFilesBtn: document.getElementById("chooseFilesBtn"),
  clearAddedBtn: document.getElementById("clearAddedBtn"),
  quickLocations: document.getElementById("quickLocations"),
  folderInput: document.getElementById("folderInput"),
  recursiveToggle: document.getElementById("recursiveToggle"),
  browseBtn: document.getElementById("browseBtn"),
  scanBtn: document.getElementById("scanBtn"),
  advancedSettingsBtn: document.getElementById("advancedSettingsBtn"),
  advancedSection: document.getElementById("advancedSection"),
  browserBox: document.getElementById("browserBox"),
  browserCurrentPath: document.getElementById("browserCurrentPath"),
  browserUpBtn: document.getElementById("browserUpBtn"),
  folderList: document.getElementById("folderList"),
  learnedRoleBanner: document.getElementById("learnedRoleBanner"),
  learnedRoleTitle: document.getElementById("learnedRoleTitle"),
  learnedRoleDesc: document.getElementById("learnedRoleDesc"),
  learnedKeywordsBox: document.getElementById("learnedKeywordsBox"),
  characterSketchesSection: document.getElementById("characterSketchesSection"),
  characterSketchesGrid: document.getElementById("characterSketchesGrid"),
  toggleSketchesBtn: document.getElementById("toggleSketchesBtn"),
  tiersGrid: document.getElementById("tiersGrid"),
  relearnBtn: document.getElementById("relearnBtn"),
  saveSettingsBtn: document.getElementById("saveSettingsBtn"),
  toggleAllGroupsBtn: document.getElementById("toggleAllGroupsBtn"),
  summaryGrid: document.getElementById("summaryGrid"),
  filterTabs: document.getElementById("filterTabs"),
  searchInput: document.getElementById("searchInput"),
  groupedResults: document.getElementById("groupedResults"),
  downloadJsonBtn: document.getElementById("downloadJsonBtn"),
  saveIndexBtn: document.getElementById("saveIndexBtn"),
};

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function setLoading(isLoading) {
  els.loadingPill.style.display = isLoading ? "inline-block" : "none";
}

function showStatus(message, isError = false) {
  els.statusBar.textContent = message;
  els.statusBar.className = `status-bar show ${isError ? "err" : "ok"}`;
}

async function api(url, options) {
  const response = await fetch(url, options);
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || "Request failed");
  }
  return data;
}

function cloneTiers(tiers) {
  return (tiers || []).map((tier) => ({
    name: tier.name,
    rank: tier.rank,
    weight: tier.weight,
    keywords: [...tier.keywords],
  }));
}

function formatBytes(bytes) {
  if (bytes === null || bytes === undefined) return "Folder";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

async function readBrowserFileSafely(file) {
  if (file.size > MAX_READ_BYTES) {
    return null;
  }

  try {
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    if (bytes.includes(0)) {
      return null;
    }
    return new TextDecoder("utf-8").decode(bytes);
  } catch {
    return null;
  }
}

function renderLearnedRoleBanner() {
  if (!state.detectedRole) {
    els.learnedRoleBanner.style.display = "none";
    return;
  }

  const info = state.detectedRole;
  els.learnedRoleBanner.style.display = "block";
  els.learnedRoleTitle.textContent = `Auto-Learned Role: ${info.label}`;
  els.learnedRoleDesc.textContent = info.description || "Role learned automatically from your documents.";

  const learned = Array.isArray(info.learnedKeywords) ? info.learnedKeywords : [];
  els.learnedKeywordsBox.innerHTML = learned.length
    ? learned.map((kw) => `<span class="chip">Learned: ${escapeHtml(kw)}</span>`).join("")
    : '<span class="muted">Matched existing role profile</span>';
}

function renderCharacterSketches() {
  const sketches = state.indexData && Array.isArray(state.indexData.characterSketches)
    ? state.indexData.characterSketches
    : [];

  if (sketches.length === 0) {
    els.characterSketchesSection.style.display = "none";
    return;
  }

  els.characterSketchesSection.style.display = "block";
  els.characterSketchesGrid.style.display = state.sketchesOpen ? "grid" : "none";
  els.toggleSketchesBtn.textContent = state.sketchesOpen ? "Collapse" : "Expand";

  els.characterSketchesGrid.innerHTML = sketches
    .map((person) => {
      const factsHtml = person.facts && person.facts.length
        ? `<ul class="sketch-facts">${person.facts.map((fact) => `<li>${escapeHtml(fact)}</li>`).join("")}</ul>`
        : '<div class="muted" style="margin-top:6px;">Mentioned in case files.</div>';

      const sourcesHtml = (person.sources || [])
        .map((src) => `<span class="kw-tag">${escapeHtml(src)}</span>`)
        .join("");

      return `
        <div class="sketch-card">
          <div class="sketch-header">
            <div>
              <div class="sketch-name">👤 ${escapeHtml(person.name)}</div>
              <div class="muted">${person.mentions} mention(s)</div>
            </div>
            <span class="sketch-role">${escapeHtml(person.role)}</span>
          </div>
          ${factsHtml}
          <div>${sourcesHtml}</div>
        </div>
      `;
    })
    .join("");
}

function renderTiers() {
  const labels = {
    high: "High Importance",
    medium: "Medium Importance",
    low: "Low Importance",
  };

  els.tiersGrid.innerHTML = state.tiers
    .map((tier) => {
      const chips = tier.keywords
        .map(
          (kw, idx) => `
          <span class="chip">
            ${escapeHtml(kw)}
            <button type="button" title="Remove keyword" data-remove-tier="${escapeHtml(tier.name)}" data-idx="${idx}">×</button>
          </span>
        `
        )
        .join("");

      return `
        <div class="tier-box ${escapeHtml(tier.name)}">
          <div class="tier-title">
            <span>${escapeHtml(labels[tier.name] || tier.name)}</span>
            <span class="muted">${tier.keywords.length} keywords</span>
          </div>
          <div class="chips">${chips || '<span class="muted">No keywords yet</span>'}</div>
          <form class="row" data-add-form="${escapeHtml(tier.name)}">
            <input type="text" class="grow" placeholder="Add keyword..." style="padding:6px 10px; min-width:120px;" />
            <button type="submit" class="small">Add</button>
          </form>
        </div>
      `;
    })
    .join("");

  els.tiersGrid.querySelectorAll("[data-remove-tier]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const tier = state.tiers.find((t) => t.name === btn.dataset.removeTier);
      if (!tier) return;
      tier.keywords.splice(Number(btn.dataset.idx), 1);
      state.useCustomTiers = true;
      renderTiers();
      refreshActiveSource();
    });
  });

  els.tiersGrid.querySelectorAll("[data-add-form]").forEach((form) => {
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const input = form.querySelector("input");
      const keyword = input.value.trim();
      if (!keyword) return;
      const tier = state.tiers.find((t) => t.name === form.dataset.addForm);
      if (tier && !tier.keywords.some((k) => k.toLowerCase() === keyword.toLowerCase())) {
        tier.keywords.push(keyword);
      }
      input.value = "";
      state.useCustomTiers = true;
      renderTiers();
      refreshActiveSource();
    });
  });
}

async function openBrowser(dirPath) {
  try {
    const data = await api(`/api/browse?dir=${encodeURIComponent(dirPath || state.targetDir)}`);
    els.browserBox.style.display = "block";
    els.browserCurrentPath.textContent = data.currentPath;
    els.browserUpBtn.disabled = !data.parentPath;
    els.browserUpBtn.onclick = () => data.parentPath && openBrowser(data.parentPath);

    if (data.folders.length === 0) {
      els.folderList.innerHTML = '<span class="muted">No subfolders here.</span>';
      return;
    }

    els.folderList.innerHTML = data.folders
      .map(
        (folder) => `
        <button type="button" class="folder-btn" data-folder="${escapeHtml(folder.path)}">
          📁 ${escapeHtml(folder.name)}
        </button>
      `
      )
      .join("");

    els.folderList.querySelectorAll("[data-folder]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.mode = "folder";
        state.useCustomTiers = false;
        state.targetDir = btn.dataset.folder;
        els.folderInput.value = state.targetDir;
        els.clearAddedBtn.style.display = "none";
        openBrowser(state.targetDir);
        runScan();
      });
    });
  } catch (err) {
    showStatus(err.message, true);
  }
}

function renderSummaryAndFilters() {
  const summary = state.indexData ? state.indexData.summary : { high: 0, medium: 0, low: 0, unclassified: 0 };
  const total = state.indexData ? state.indexData.totalItems : 0;

  els.summaryGrid.innerHTML = `
    <div class="stat-card"><div class="stat-label">Total Items</div><div class="stat-value">${total}</div></div>
    <div class="stat-card"><div class="stat-label">High</div><div class="stat-value" style="color:var(--high);">${summary.high}</div></div>
    <div class="stat-card"><div class="stat-label">Medium</div><div class="stat-value" style="color:var(--medium);">${summary.medium}</div></div>
    <div class="stat-card"><div class="stat-label">Low</div><div class="stat-value" style="color:var(--low);">${summary.low}</div></div>
    <div class="stat-card"><div class="stat-label">Unclassified</div><div class="stat-value" style="color:var(--unclassified);">${summary.unclassified}</div></div>
  `;

  const tabs = [
    { id: "all", label: `All (${total})` },
    { id: "high", label: `High (${summary.high})` },
    { id: "medium", label: `Medium (${summary.medium})` },
    { id: "low", label: `Low (${summary.low})` },
    { id: "unclassified", label: `Unclassified (${summary.unclassified})` },
  ];

  els.filterTabs.innerHTML = tabs
    .map(
      (tab) => `
      <button type="button" class="small ${state.filterTier === tab.id ? "active" : ""}" data-filter="${tab.id}">
        ${escapeHtml(tab.label)}
      </button>
    `
    )
    .join("");

  els.filterTabs.querySelectorAll("[data-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.filterTier = btn.dataset.filter;
      if (state.filterTier !== "all") {
        state.openGroups[state.filterTier] = true;
      }
      renderSummaryAndFilters();
      renderGroupedResults();
    });
  });
}

function itemMatchesQuery(item, query) {
  if (!query) return true;
  const kwText = item.matchedKeywords.map((m) => m.keyword).join(" ").toLowerCase();
  const headingText = (item.generatedHeading || "").toLowerCase();
  const conceptText = (item.conceptSubheading || "").toLowerCase();
  const charText = (item.mentionedCharacters || []).join(" ").toLowerCase();
  return (
    headingText.includes(query) ||
    conceptText.includes(query) ||
    charText.includes(query) ||
    item.relativePath.toLowerCase().includes(query) ||
    kwText.includes(query)
  );
}

function renderItemRow(item, excludedSet) {
  const isExcluded = excludedSet.has(item.relativePath);
  const reasons = item.matchedKeywords.length
    ? item.matchedKeywords
        .map((m) => `<span class="kw-tag">${escapeHtml(m.keyword)} (${escapeHtml(m.sources.join("+"))})</span>`)
        .join("")
    : "";

  const overrideVal = item.manualOverride || "auto";
  const icon = item.type === "directory" ? "📁" : "📄";
  const modified = new Date(item.modifiedAt).toLocaleDateString();
  const heading = item.generatedHeading || item.name;
  const sourceLabel = item.headingSource === "content" ? "Heading scanned from document" : "From name";

  const conceptBadge = item.conceptSubheading
    ? `<div><span class="concept-subheading">Working on: ${escapeHtml(item.conceptSubheading)}</span></div>`
    : "";

  const charBadges = item.mentionedCharacters && item.mentionedCharacters.length
    ? `<div>${item.mentionedCharacters.map((c) => `<span class="char-tag">👤 ${escapeHtml(c)}</span>`).join("")}</div>`
    : "";

  return `
    <div class="doc-row ${isExcluded ? "excluded" : ""}">
      <div class="doc-main">
        <input type="checkbox" style="margin-top:4px;" data-exclude-path="${escapeHtml(item.relativePath)}" ${isExcluded ? "" : "checked"} title="Include in organized index" />
        <div>
          <div class="doc-heading">${icon} ${escapeHtml(heading)}</div>
          ${conceptBadge}
          ${charBadges}
          <div class="muted">${escapeHtml(item.relativePath)} · ${escapeHtml(sourceLabel)} · ${formatBytes(item.sizeBytes)} · ${escapeHtml(modified)}</div>
          ${reasons ? `<div>${reasons}</div>` : ""}
        </div>
      </div>
      <div class="doc-controls">
        <span class="muted">${item.manualOverride ? "Manual" : `Score: ${item.score}`}</span>
        <select data-override-path="${escapeHtml(item.relativePath)}">
          <option value="auto" ${overrideVal === "auto" ? "selected" : ""}>Auto (${escapeHtml(item.autoImportance)})</option>
          <option value="high" ${overrideVal === "high" ? "selected" : ""}>High</option>
          <option value="medium" ${overrideVal === "medium" ? "selected" : ""}>Medium</option>
          <option value="low" ${overrideVal === "low" ? "selected" : ""}>Low</option>
          <option value="unclassified" ${overrideVal === "unclassified" ? "selected" : ""}>Unclassified</option>
        </select>
      </div>
    </div>
  `;
}

function updateToggleAllButtonLabel() {
  const anyOpen = TIER_ORDER.some((tier) => state.openGroups[tier]);
  els.toggleAllGroupsBtn.textContent = anyOpen ? "Collapse All" : "Expand All";
}

function renderGroupedResults() {
  if (!state.indexData) {
    els.groupedResults.innerHTML = '<div class="muted">Add documents or scan a folder to get started.</div>';
    return;
  }

  const excludedSet = new Set(state.excludedPaths);
  const query = state.searchQuery.trim().toLowerCase();
  const tiersToShow = state.filterTier === "all" ? TIER_ORDER : [state.filterTier];

  const sectionsHtml = tiersToShow
    .map((tier) => {
      const groupItems = (state.indexData.groupedByImportance[tier] || []).filter((item) =>
        itemMatchesQuery(item, query)
      );

      if (groupItems.length === 0 && state.filterTier === "all") {
        return "";
      }

      const isOpen = query ? true : Boolean(state.openGroups[tier]);
      const bodyHtml = groupItems.length
        ? groupItems.map((item) => renderItemRow(item, excludedSet)).join("")
        : '<div class="doc-row muted">No items in this group match your search.</div>';

      return `
        <details class="tier-group ${escapeHtml(tier)}" data-tier-group="${escapeHtml(tier)}" ${isOpen ? "open" : ""}>
          <summary class="tier-group-summary">
            <div class="row">
              <span class="tier-chevron">▶</span>
              <span class="badge ${escapeHtml(tier)}">${escapeHtml(TIER_LABELS[tier])}</span>
              <span>${groupItems.length} item(s)</span>
            </div>
            <span class="muted">${isOpen ? "Click to collapse" : "Click to expand"}</span>
          </summary>
          <div class="group-items">${bodyHtml}</div>
        </details>
      `;
    })
    .filter(Boolean)
    .join("");

  els.groupedResults.innerHTML = sectionsHtml || '<div class="muted">No items match the current filter.</div>';
  updateToggleAllButtonLabel();

  els.groupedResults.querySelectorAll("[data-tier-group]").forEach((detailsEl) => {
    detailsEl.addEventListener("toggle", () => {
      state.openGroups[detailsEl.dataset.tierGroup] = detailsEl.open;
      const hint = detailsEl.querySelector(".tier-group-summary .muted");
      if (hint) {
        hint.textContent = detailsEl.open ? "Click to collapse" : "Click to expand";
      }
      updateToggleAllButtonLabel();
    });
  });

  els.groupedResults.querySelectorAll("[data-override-path]").forEach((select) => {
    select.addEventListener("change", () => {
      const relPath = select.dataset.overridePath;
      if (select.value === "auto") {
        delete state.overrides[relPath];
      } else {
        state.overrides[relPath] = select.value;
      }
      refreshActiveSource();
    });
  });

  els.groupedResults.querySelectorAll("[data-exclude-path]").forEach((checkbox) => {
    checkbox.addEventListener("change", () => {
      const relPath = checkbox.dataset.excludePath;
      const set = new Set(state.excludedPaths);
      if (checkbox.checked) {
        set.delete(relPath);
      } else {
        set.add(relPath);
      }
      state.excludedPaths = Array.from(set);
      renderGroupedResults();
    });
  });
}

function applyIndexResponse(data, sourceDescription) {
  state.indexData = data;
  state.role = data.role || "auto";
  state.detectedRole = data.detectedRole || null;
  if (state.detectedRole && Array.isArray(state.detectedRole.tiers)) {
    state.tiers = cloneTiers(state.detectedRole.tiers);
  }
  renderLearnedRoleBanner();
  renderCharacterSketches();
  renderTiers();
  renderSummaryAndFilters();
  renderGroupedResults();
  showStatus(`Organized ${data.totalItems} item(s) from ${sourceDescription} (read-only).`);
}

function getFilteredExportData() {
  if (!state.indexData) return null;
  const excludedSet = new Set(state.excludedPaths);
  const items = state.indexData.items.filter((item) => !excludedSet.has(item.relativePath));
  const groupedByImportance = { high: [], medium: [], low: [], unclassified: [] };
  for (const item of items) {
    groupedByImportance[item.importance].push(item);
  }

  return {
    ...state.indexData,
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

async function runScan() {
  const targetDir = els.folderInput.value.trim() || state.targetDir;
  if (!targetDir) return;
  state.mode = "folder";
  state.targetDir = targetDir;
  state.recursive = els.recursiveToggle.checked;
  els.clearAddedBtn.style.display = "none";

  setLoading(true);
  try {
    const data = await api("/api/scan", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        targetDir: state.targetDir,
        role: state.role,
        tiers: state.tiers,
        useCustomTiers: state.useCustomTiers,
        recursive: state.recursive,
        overrides: state.overrides,
      }),
    });

    state.targetDir = data.directory;
    els.folderInput.value = data.directory;
    applyIndexResponse(data, data.directory);
  } catch (err) {
    showStatus(err.message, true);
  } finally {
    setLoading(false);
  }
}

async function analyzeAddedFiles(fileList) {
  const files = Array.from(fileList || []);
  if (files.length === 0) return;

  setLoading(true);
  try {
    const prepared = await Promise.all(
      files.map(async (file) => ({
        name: file.name,
        relativePath: file.webkitRelativePath || file.name,
        sizeBytes: file.size,
        modifiedAt: new Date(file.lastModified || Date.now()).toISOString(),
        content: await readBrowserFileSafely(file),
      }))
    );

    state.mode = "files";
    state.addedFiles = prepared;
    els.clearAddedBtn.style.display = "inline-block";

    await runAddedFilesAnalysis();
  } catch (err) {
    showStatus(err.message, true);
    setLoading(false);
  }
}

async function runAddedFilesAnalysis() {
  if (state.addedFiles.length === 0) return;
  setLoading(true);
  try {
    const data = await api("/api/analyze-files", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        files: state.addedFiles,
        role: state.role,
        tiers: state.tiers,
        useCustomTiers: state.useCustomTiers,
        overrides: state.overrides,
        label: "Added Documents",
      }),
    });

    applyIndexResponse(data, "your added documents");
  } catch (err) {
    showStatus(err.message, true);
  } finally {
    setLoading(false);
  }
}

function refreshActiveSource() {
  if (state.mode === "files" && state.addedFiles.length > 0) {
    runAddedFilesAnalysis();
    return;
  }
  runScan();
}

async function init() {
  setLoading(true);
  try {
    const initData = await api("/api/init");
    state.overrides = initData.savedSettings.overrides || {};
    state.excludedPaths = initData.savedSettings.excludedPaths || [];
    state.targetDir = initData.defaultDir;
    els.folderInput.value = state.targetDir;

    els.quickLocations.innerHTML = initData.quickLocations
      .map(
        (loc) => `<button type="button" class="small" data-quick="${escapeHtml(loc.path)}">${escapeHtml(loc.label)}</button>`
      )
      .join("");

    els.quickLocations.querySelectorAll("[data-quick]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.useCustomTiers = false;
        state.targetDir = btn.dataset.quick;
        els.folderInput.value = state.targetDir;
        runScan();
      });
    });

    await runScan();
  } catch (err) {
    showStatus(`Initialization error: ${err.message}`, true);
  } finally {
    setLoading(false);
  }
}

els.chooseFilesBtn.addEventListener("click", () => els.filePickerInput.click());
els.filePickerInput.addEventListener("change", (event) => {
  state.useCustomTiers = false;
  analyzeAddedFiles(event.target.files);
  event.target.value = "";
});

els.clearAddedBtn.addEventListener("click", () => {
  state.addedFiles = [];
  state.useCustomTiers = false;
  runScan();
});

els.dropZone.addEventListener("dragover", (event) => {
  event.preventDefault();
  els.dropZone.classList.add("dragover");
});

els.dropZone.addEventListener("dragleave", () => {
  els.dropZone.classList.remove("dragover");
});

els.dropZone.addEventListener("drop", (event) => {
  event.preventDefault();
  els.dropZone.classList.remove("dragover");
  state.useCustomTiers = false;
  analyzeAddedFiles(event.dataTransfer.files);
});

els.folderInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    state.useCustomTiers = false;
    runScan();
  }
});

els.scanBtn.addEventListener("click", () => {
  state.useCustomTiers = false;
  runScan();
});
els.recursiveToggle.addEventListener("change", refreshActiveSource);
els.browseBtn.addEventListener("click", () => openBrowser(els.folderInput.value.trim() || state.targetDir));
els.advancedSettingsBtn.addEventListener("click", () => {
  const isHidden = els.advancedSection.style.display === "none";
  els.advancedSection.style.display = isHidden ? "block" : "none";
  els.advancedSettingsBtn.textContent = isHidden ? "Hide Advanced Settings" : "Advanced Settings";
});

els.toggleSketchesBtn.addEventListener("click", () => {
  state.sketchesOpen = !state.sketchesOpen;
  renderCharacterSketches();
});

els.toggleAllGroupsBtn.addEventListener("click", () => {
  const anyOpen = TIER_ORDER.some((tier) => state.openGroups[tier]);
  const nextState = !anyOpen;
  for (const tier of TIER_ORDER) {
    state.openGroups[tier] = nextState;
  }
  renderGroupedResults();
});

let searchTimer = null;
els.searchInput.addEventListener("input", () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    state.searchQuery = els.searchInput.value;
    renderGroupedResults();
  }, 120);
});

els.relearnBtn.addEventListener("click", () => {
  state.useCustomTiers = false;
  refreshActiveSource();
});

els.saveSettingsBtn.addEventListener("click", async () => {
  try {
    const res = await api("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        role: state.role,
        tiers: state.tiers,
        overrides: state.overrides,
        excludedPaths: state.excludedPaths,
      }),
    });
    showStatus(`Saved custom rules to ${res.settingsPath}.`);
  } catch (err) {
    showStatus(err.message, true);
  }
});

els.downloadJsonBtn.addEventListener("click", () => {
  const exportData = getFilteredExportData();
  if (!exportData) return;
  const blob = new Blob([`${JSON.stringify(exportData, null, 2)}\n`], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "organized-index.json";
  a.click();
  URL.revokeObjectURL(url);
});

els.saveIndexBtn.addEventListener("click", async () => {
  const exportData = getFilteredExportData();
  if (!exportData) return;
  try {
    const res = await api("/api/save-index", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        targetDir: state.mode === "files" ? "" : state.targetDir,
        indexData: exportData,
      }),
    });
    showStatus(`Saved ${res.outputPath} without modifying any original files.`);
  } catch (err) {
    showStatus(err.message, true);
  }
});

init();
