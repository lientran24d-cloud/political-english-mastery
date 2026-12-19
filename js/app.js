/**
 * Political English Mastery – B2 to C1
 * Application Foundation (Vanilla JS + LocalStorage + Supabase-ready Adapter)
 * Phase 2 Integration: Unit 01, Section A (Vocabulary) via VocabularyEngine
 * Step 3 Integration: Unit 01, Section B (Word Families) via WordFamilyEngine
 * Step 4.5 Integration: Unit 01–15, Section C (Collocations) via CollocationEngine
 */

(function () {
  'use strict';

  const STORAGE_KEYS = {
    THEME: 'pem_theme_v1',
    PROGRESS: 'pem_unit_progress_v1', // { [unitId]: ['vocabulary', ...] }
    SAVED_VOCAB: 'pem_saved_vocab_v1', // Array of term objects
    LAST_UNIT: 'pem_last_unit_v1',
    VOCAB_PROGRESS: 'pem_vocab_progress_v1',
    WF_PROGRESS: 'pem_wf_progress_v1',
    WF_QUIZ: 'pem_wf_quiz_v1',
    COLLOC_PROGRESS: 'pem_colloc_progress_v1',
    COLLOC_QUIZ: 'pem_colloc_quiz_v1'
  };

  /**
   * Storage Abstraction Layer
   * Currently backed by LocalStorage; structured for seamless Supabase migration.
   */
  const StorageAdapter = {
    getTheme() {
      return localStorage.getItem(STORAGE_KEYS.THEME) || 'light';
    },
    setTheme(theme) {
      localStorage.setItem(STORAGE_KEYS.THEME, theme);
    },
    getProgress() {
      try {
        return JSON.parse(localStorage.getItem(STORAGE_KEYS.PROGRESS)) || {};
      } catch {
        return {};
      }
    },
    saveProgress(progressMap) {
      localStorage.setItem(STORAGE_KEYS.PROGRESS, JSON.stringify(progressMap));
    },
    getSavedVocab() {
      try {
        return JSON.parse(localStorage.getItem(STORAGE_KEYS.SAVED_VOCAB)) || [];
      } catch {
        return [];
      }
    },
    saveSavedVocab(list) {
      localStorage.setItem(STORAGE_KEYS.SAVED_VOCAB, JSON.stringify(list));
    },
    getLastUnit() {
      const val = Number(localStorage.getItem(STORAGE_KEYS.LAST_UNIT));
      return Number.isInteger(val) && val >= 1 && val <= 15 ? val : null;
    },
    setLastUnit(unitId) {
      localStorage.setItem(STORAGE_KEYS.LAST_UNIT, String(unitId));
    },
    getSharedVocabMap() {
      try {
        return JSON.parse(localStorage.getItem(STORAGE_KEYS.VOCAB_PROGRESS)) || {};
      } catch {
        return {};
      }
    },
    getCollocProgressMap() {
      try {
        return JSON.parse(localStorage.getItem(STORAGE_KEYS.COLLOC_PROGRESS)) || {};
      } catch {
        return {};
      }
    },
    resetAll() {
      localStorage.removeItem(STORAGE_KEYS.PROGRESS);
      localStorage.removeItem(STORAGE_KEYS.SAVED_VOCAB);
      localStorage.removeItem(STORAGE_KEYS.LAST_UNIT);
      localStorage.removeItem(STORAGE_KEYS.VOCAB_PROGRESS);
      localStorage.removeItem(STORAGE_KEYS.WF_PROGRESS);
      localStorage.removeItem(STORAGE_KEYS.WF_QUIZ);
      localStorage.removeItem(STORAGE_KEYS.COLLOC_PROGRESS);
      localStorage.removeItem(STORAGE_KEYS.COLLOC_QUIZ);
    }
  };

  const AppState = {
    data: null,
    route: 'dashboard',
    activeUnitId: 1,
    activeSectionId: 'vocabulary',
    unitSearchQuery: '',
    progress: StorageAdapter.getProgress(),
    savedVocab: StorageAdapter.getSavedVocab(),
    unit01VocabSummary: null,
    unit01WfSummary: null,
    collocAvailability: {} // { [unitId]: boolean }
  };

  const ROUTE_TITLES = {
    'dashboard': 'Dashboard',
    'units': 'Learning Units (15 Modules)',
    'unit-detail': 'Unit Workspace',
    'vocabulary': 'Vocabulary Library',
    'word-families': 'Word Families',
    'collocations': 'Collocations',
    'structures': 'Academic Structures',
    'practice': 'Practice Center',
    'smart-review': 'Smart Review',
    'saved-vocab': 'Saved Vocabulary',
    'progress': 'My Progress',
    'settings': 'Settings'
  };

  /* -------------------- Collocation Path & Availability Helpers -------------------- */

  function getCollocationsDataUrl(unitId) {
    const padded = String(Number(unitId) || 1).padStart(2, '0');
    return `data/unit${padded}-collocations.json`;
  }

  function isCollocationsAvailable(unitId) {
    const id = Number(unitId);
    if (Object.prototype.hasOwnProperty.call(AppState.collocAvailability, id)) {
      return AppState.collocAvailability[id];
    }
    // Unit 01 is confirmed available; other units are verified dynamically via HEAD/probe
    return id === 1;
  }

  async function probeCollocationsAvailability(unitId) {
    const id = Number(unitId);
    if (Object.prototype.hasOwnProperty.call(AppState.collocAvailability, id)) {
      return AppState.collocAvailability[id];
    }
    const url = getCollocationsDataUrl(id);
    try {
      const res = await fetch(url, { method: 'HEAD', cache: 'no-store' });
      const ok = res.ok;
      AppState.collocAvailability[id] = ok;
      return ok;
    } catch {
      AppState.collocAvailability[id] = id === 1;
      return AppState.collocAvailability[id];
    }
  }

  /* -------------------- Initialization -------------------- */

  async function init() {
    applyTheme(StorageAdapter.getTheme());
    bindGlobalEvents();
    updateSavedBadge();

    try {
      const response = await fetch('data/units.json');
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      AppState.data = await response.json();
      AppState.collocAvailability[1] = true;
      handleHashChange();
    } catch (error) {
      renderLoadError(error);
    }
  }

  function renderLoadError(error) {
    const view = document.getElementById('app-view');
    view.innerHTML = `
      <div class="panel-box">
        <span class="badge badge-soon">Data Load Notice</span>
        <h2 style="margin: 0.65rem 0 0.4rem; font-family: var(--font-serif);">Unable to load <code>data/units.json</code></h2>
        <p style="color: var(--text-secondary); margin-bottom: 0.75rem;">
          If you opened <code>index.html</code> directly via <code>file://</code>, browser CORS security blocks <code>fetch()</code> requests.
          Please run the project using a local web server (e.g., VS Code Live Server or <code>python -m http.server</code>).
        </p>
        <p style="font-size: 0.82rem; color: var(--text-muted);">Technical detail: ${escapeHtml(error.message)}</p>
      </div>
    `;
  }

  /* -------------------- Theme & Mobile Navigation -------------------- */

  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    StorageAdapter.setTheme(theme);

    const icon = document.getElementById('theme-icon');
    const label = document.getElementById('theme-label');
    if (icon && label) {
      icon.textContent = theme === 'dark' ? '☀️' : '🌙';
      label.textContent = theme === 'dark' ? 'Light Mode' : 'Dark Mode';
    }
  }

  function toggleTheme() {
    const current = document.documentElement.getAttribute('data-theme');
    applyTheme(current === 'dark' ? 'light' : 'dark');
  }

  function openMobileSidebar() {
    document.getElementById('sidebar')?.classList.add('open');
    document.getElementById('sidebar-overlay')?.classList.add('active');
  }

  function closeMobileSidebar() {
    document.getElementById('sidebar')?.classList.remove('open');
    document.getElementById('sidebar-overlay')?.classList.remove('active');
  }

  function bindGlobalEvents() {
    document.getElementById('theme-toggle')?.addEventListener('click', toggleTheme);
    document.getElementById('sidebar-toggle')?.addEventListener('click', openMobileSidebar);
    document.getElementById('sidebar-close')?.addEventListener('click', closeMobileSidebar);
    document.getElementById('sidebar-overlay')?.addEventListener('click', closeMobileSidebar);

    document.querySelectorAll('[data-route]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const targetRoute = btn.getAttribute('data-route');
        navigateTo(targetRoute);
        closeMobileSidebar();
      });
    });

    window.addEventListener('hashchange', handleHashChange);
  }

  /* -------------------- Routing -------------------- */

  function navigateTo(route, params = {}) {
    if (route === 'unit-detail' && params.unitId) {
      const section = params.section || 'vocabulary';
      window.location.hash = `#/unit/${params.unitId}/${section}`;
    } else {
      window.location.hash = `#/${route}`;
    }
  }

  function handleHashChange() {
    if (!AppState.data) return;

    const rawHash = window.location.hash.replace(/^#\/?/, '');
    const parts = rawHash.split('/').filter(Boolean);

    // The main Collocations shortcut opens the first published unit.
    if (parts[0] === 'collocations') {
      parts.splice(0, parts.length, 'unit', '1', 'collocations');
    }
    if (parts[0] === 'unit' && parts[1]) {
      const unitId = Number(parts[1]);
      const validUnit = AppState.data.units.find((u) => u.id === unitId);
      if (validUnit) {
        AppState.route = 'unit-detail';
        AppState.activeUnitId = validUnit.id;
        AppState.activeSectionId = parts[2] || 'vocabulary';
        StorageAdapter.setLastUnit(validUnit.id);
      } else {
        AppState.route = 'units';
      }
    } else if (parts[0] && ROUTE_TITLES[parts[0]]) {
      AppState.route = parts[0];
    } else {
      AppState.route = 'dashboard';
    }

    updateActiveNav();
    renderCurrentView();
  }

  function updateActiveNav() {
    const highlightRoute = AppState.route === 'unit-detail' ? 'units' : AppState.route;

    document.querySelectorAll('.nav-item, .mobile-nav-btn').forEach((el) => {
      const isMatch = el.getAttribute('data-route') === highlightRoute;
      el.classList.toggle('active', isMatch);
    });

    const pageTitleEl = document.getElementById('page-title');
    if (pageTitleEl) {
      if (AppState.route === 'unit-detail') {
        const unit = AppState.data.units.find((u) => u.id === AppState.activeUnitId);
        pageTitleEl.textContent = unit ? `Unit ${unit.id}: ${unit.title}` : 'Unit Workspace';
      } else {
        pageTitleEl.textContent = ROUTE_TITLES[AppState.route] || 'Dashboard';
      }
    }
  }

  /* -------------------- Progress & Vocabulary Helpers -------------------- */

  function getUnitCompletedSections(unitId) {
    return Array.isArray(AppState.progress[unitId]) ? AppState.progress[unitId] : [];
  }

  function getUnitCompletionPercent(unitId) {
    const totalSections = AppState.data.sectionSchema.length; // 9
    const completed = getUnitCompletedSections(unitId).length;
    return Math.round((completed / totalSections) * 100);
  }

  function getSharedSavedIdsCount() {
    const sharedMap = StorageAdapter.getSharedVocabMap();
    const sharedIds = new Set(
      Object.entries(sharedMap)
        .filter(([, st]) => st && st.saved)
        .map(([id]) => id)
    );
    (AppState.savedVocab || []).forEach((item) => {
      if (item && item.id) sharedIds.add(item.id);
    });
    return sharedIds.size;
  }

  function getSavedCount() {
    // Saved collocations already have entries in the shared vocabulary list.
    // Count unique records once, even when a term also occurs in Section A or B.
    return Math.max(getSharedSavedIdsCount(),
      AppState.unit01VocabSummary?.saved || 0,
      AppState.unit01WfSummary?.savedForms || 0);
  }

  function getOverallMetrics() {
    const units = AppState.data.units;
    const totalUnits = units.length;
    const totalSections = totalUnits * AppState.data.sectionSchema.length; // 135

    let completedSectionsCount = 0;
    let completedUnitsCount = 0;

    units.forEach((u) => {
      const done = getUnitCompletedSections(u.id).length;
      completedSectionsCount += done;
      if (done === AppState.data.sectionSchema.length) {
        completedUnitsCount += 1;
      }
    });

    const overallPercent = totalSections > 0
      ? Math.round((completedSectionsCount / totalSections) * 100)
      : 0;

    const savedTermsCount = getSavedCount();

    return {
      totalUnits,
      totalSections,
      completedSectionsCount,
      completedUnitsCount,
      overallPercent,
      savedTermsCount
    };
  }

  function toggleSectionCompletion(unitId, sectionId) {
    const current = new Set(getUnitCompletedSections(unitId));
    if (current.has(sectionId)) {
      current.delete(sectionId);
    } else {
      current.add(sectionId);
    }
    AppState.progress[unitId] = Array.from(current);
    StorageAdapter.saveProgress(AppState.progress);
    renderCurrentView();
  }

  function isTermSaved(termId) {
    return AppState.savedVocab.some((item) => item.id === termId);
  }

  function toggleSaveTerm(unit) {
    const termObj = unit.sampleTerm;
    if (!termObj) return;

    if (isTermSaved(termObj.id)) {
      AppState.savedVocab = AppState.savedVocab.filter((item) => item.id !== termObj.id);
    } else {
      AppState.savedVocab.push({
        ...termObj,
        unitId: unit.id,
        unitTitle: unit.title,
        savedAt: new Date().toISOString()
      });
    }

    StorageAdapter.saveSavedVocab(AppState.savedVocab);
    updateSavedBadge();
    renderCurrentView();
  }

  function updateSavedBadge() {
    const badge = document.getElementById('saved-count-badge');
    if (badge) {
      const count = getSavedCount();
      badge.textContent = String(count);
    }
  }

  /* -------------------- View Renderers -------------------- */

  function renderCurrentView() {
    const view = document.getElementById('app-view');
    if (!view) return;

    switch (AppState.route) {
      case 'dashboard':
        view.innerHTML = renderDashboard();
        bindDashboardEvents();
        break;
      case 'units':
        view.innerHTML = renderUnitsDirectory();
        bindUnitsEvents();
        break;
      case 'unit-detail':
        view.innerHTML = renderUnitDetail();
        bindUnitDetailEvents();
        break;
      case 'saved-vocab':
        view.innerHTML = renderSavedVocab();
        bindSavedVocabEvents();
        break;
      case 'progress':
        view.innerHTML = renderProgressView();
        bindProgressEvents();
        break;
      case 'settings':
        view.innerHTML = renderSettingsView();
        bindSettingsEvents();
        break;
      case 'vocabulary':
        view.innerHTML = renderComingSoonModule(
          'Vocabulary Library',
          'Cross-unit searchable lexicon of B2–C1 political science, public administration, and international relations terminology with IPA transcription, Vietnamese academic equivalents, and domain tags.'
        );
        break;
      case 'word-families':
        view.innerHTML = renderComingSoonModule(
          'Word Families',
          'Morphological derivations (noun, verb, adjective, adverb) for high-frequency political roots such as legislate, sovereign, ratify, hegemon, and bureaucratize.'
        );
        break;
      case 'structures':
        view.innerHTML = renderComingSoonModule(
          'Academic Structures',
          'C1 syntactic frames for hedging claims, contrasting theoretical frameworks, expressing causal mechanisms, and structuring policy arguments.'
        );
        break;
      case 'practice':
        view.innerHTML = renderComingSoonModule(
          'Practice Center',
          'Targeted drills across lexical precision, contextual gap-filling, academic paraphrasing, and register transformation.'
        );
        break;
      case 'smart-review':
        view.innerHTML = renderComingSoonModule(
          'Smart Review',
          'Spaced-repetition review queue synchronized with your Saved Vocabulary and missed unit assessment items.'
        );
        break;
      default:
        view.innerHTML = renderDashboard();
    }
  }

  /* 1. Dashboard */
  function renderDashboard() {
    const metrics = getOverallMetrics();
    const lastUnitId = StorageAdapter.getLastUnit();
    const resumeUnit = lastUnitId
      ? AppState.data.units.find((u) => u.id === lastUnitId)
      : AppState.data.units[0];

    const previewUnits = AppState.data.units.slice(0, 6);

    return `
      <div class="page-header">
        <div>
          <p class="page-eyebrow">Academic English Platform • CEFR B2 → C1</p>
          <h1 class="page-heading">Political English Mastery</h1>
          <p class="page-description">
            Structured curriculum in Political Science, Public Policy, Law, and International Relations designed for Vietnamese adult learners, lecturers, and researchers.
          </p>
        </div>
        <div style="display: flex; gap: 0.65rem; flex-wrap: wrap;">
          <button class="btn btn-primary" data-open-unit="${resumeUnit.id}">
            ${lastUnitId ? `Resume Unit ${resumeUnit.id}` : 'Start Unit 1'} →
          </button>
          <button class="btn btn-outline" id="dash-all-units">Browse All 15 Units</button>
        </div>
      </div>

      <!-- Real LocalStorage-backed Metrics (0 by default, no fabricated statistics) -->
      <div class="stats-grid">
        <div class="stat-card">
          <p class="stat-label">Curriculum Scope</p>
          <p class="stat-value">${metrics.totalUnits} Units</p>
          <p class="stat-sub">${metrics.totalSections} structured sections (A–I)</p>
        </div>

        <div class="stat-card gold-accent">
          <p class="stat-label">Sections Completed</p>
          <p class="stat-value">${metrics.completedSectionsCount} / ${metrics.totalSections}</p>
          <p class="stat-sub">${metrics.overallPercent}% overall curriculum completion</p>
        </div>

        <div class="stat-card">
          <p class="stat-label">Units Completed</p>
          <p class="stat-value">${metrics.completedUnitsCount} / ${metrics.totalUnits}</p>
          <p class="stat-sub">9/9 sections required per unit</p>
        </div>

        <div class="stat-card gold-accent">
          <p class="stat-label">Saved Vocabulary</p>
          <p class="stat-value">${metrics.savedTermsCount}</p>
          <p class="stat-sub">Stored locally in this browser</p>
        </div>
      </div>

      <div class="panel-box">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.6rem;">
          <strong style="font-size: 0.92rem;">Overall Curriculum Progress</strong>
          <span style="font-size: 0.85rem; font-weight: 700; color: var(--gold-600);">${metrics.overallPercent}%</span>
        </div>
        <div class="progress-bar-wrap">
          <div class="progress-bar-fill" style="width: ${metrics.overallPercent}%;"></div>
        </div>
        <p style="font-size: 0.8rem; color: var(--text-muted); margin-top: 0.55rem;">
          ${metrics.completedSectionsCount === 0
            ? 'No sections completed yet. Open any unit and mark sections complete as you study.'
            : `You have completed ${metrics.completedSectionsCount} of ${metrics.totalSections} total curriculum sections.`}
        </p>
      </div>

      <div style="display: flex; justify-content: space-between; align-items: center; margin: 1.5rem 0 1rem;">
        <h2 style="font-family: var(--font-serif); font-size: 1.2rem;">Core Curriculum Preview (Units 1–6)</h2>
        <button class="btn btn-outline btn-sm" id="dash-view-all-link">View all 15 units →</button>
      </div>

      <div class="units-grid">
        ${previewUnits.map((unit) => renderUnitCard(unit)).join('')}
      </div>
    `;
  }

  function bindDashboardEvents() {
    document.getElementById('dash-all-units')?.addEventListener('click', () => navigateTo('units'));
    document.getElementById('dash-view-all-link')?.addEventListener('click', () => navigateTo('units'));
    bindUnitCardClicks();
  }

  /* 2. Learning Units Directory */
  function renderUnitsDirectory() {
    const query = AppState.unitSearchQuery.trim().toLowerCase();
    const filtered = AppState.data.units.filter((u) =>
      u.title.toLowerCase().includes(query) ||
      u.titleVi.toLowerCase().includes(query) ||
      u.summary.toLowerCase().includes(query) ||
      `unit ${u.id}`.includes(query)
    );

    return `
      <div class="page-header">
        <div>
          <p class="page-eyebrow">Structured Syllabus</p>
          <h1 class="page-heading">Learning Units (1–15)</h1>
          <p class="page-description">
            Each unit comprises nine standardized academic sections (A. Vocabulary through I. Unit Assessment).
          </p>
        </div>
      </div>

      <div class="units-toolbar">
        <input
          type="search"
          id="unit-search-input"
          class="search-input"
          placeholder="Filter by English title, Vietnamese topic, or unit number..."
          value="${escapeHtml(AppState.unitSearchQuery)}"
        />
        <span style="font-size: 0.84rem; color: var(--text-muted);">
          Showing <strong>${filtered.length}</strong> of 15 units
        </span>
      </div>

      ${filtered.length === 0
        ? `<div class="panel-box"><p>No learning units match "<strong>${escapeHtml(AppState.unitSearchQuery)}</strong>".</p></div>`
        : `<div class="units-grid">${filtered.map((unit) => renderUnitCard(unit)).join('')}</div>`
      }
    `;
  }

  function renderUnitCard(unit) {
    const pct = getUnitCompletionPercent(unit.id);
    const doneCount = getUnitCompletedSections(unit.id).length;

    return `
      <article class="unit-card">
        <div>
          <div class="unit-card-top">
            <span class="unit-number">Unit ${String(unit.id).padStart(2, '0')}</span>
            <span class="badge badge-navy">${escapeHtml(unit.cefr)}</span>
          </div>
          <h3 class="unit-title">${escapeHtml(unit.title)}</h3>
          <p class="unit-vi">${escapeHtml(unit.titleVi)}</p>
          <p class="unit-desc">${escapeHtml(unit.summary)}</p>
        </div>

        <div class="unit-card-footer">
          <div class="unit-progress-row">
            <span>Progress: ${doneCount}/9 sections</span>
            <span>${pct}%</span>
          </div>
          <div class="progress-bar-wrap">
            <div class="progress-bar-fill" style="width: ${pct}%;"></div>
          </div>
          <button class="btn btn-primary btn-sm" style="width: 100%; margin-top: 0.25rem;" data-open-unit="${unit.id}">
            Open Unit Workspace
          </button>
        </div>
      </article>
    `;
  }

  function bindUnitsEvents() {
    const searchInput = document.getElementById('unit-search-input');
    searchInput?.addEventListener('input', (e) => {
      AppState.unitSearchQuery = e.target.value;
      renderCurrentView();
      const refreshed = document.getElementById('unit-search-input');
      if (refreshed) {
        refreshed.focus();
        refreshed.setSelectionRange(refreshed.value.length, refreshed.value.length);
      }
    });
    bindUnitCardClicks();
  }

  function bindUnitCardClicks() {
    document.querySelectorAll('[data-open-unit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const unitId = Number(btn.getAttribute('data-open-unit'));
        navigateTo('unit-detail', { unitId, section: 'vocabulary' });
      });
    });
  }

  /* 3. Unit Workspace with 9 Sections (A–I) */
  function renderUnitDetail() {
    const unit = AppState.data.units.find((u) => u.id === AppState.activeUnitId);
    if (!unit) return renderUnitsDirectory();

    const sections = AppState.data.sectionSchema;
    const activeSection = sections.find((s) => s.id === AppState.activeSectionId) || sections[0];
    const completedList = getUnitCompletedSections(unit.id);
    const isSectionDone = completedList.includes(activeSection.id);
    const unitPct = getUnitCompletionPercent(unit.id);

    const isUnit01Vocab = unit.id === 1 && activeSection.id === 'vocabulary';
    const isUnit01Wf = unit.id === 1 && activeSection.id === 'word-families';
    const isCollocActive = activeSection.id === 'collocations' && isCollocationsAvailable(unit.id);

    let badgeClass = 'badge-soon';
    let badgeText = 'Coming Soon';
    if (isUnit01Vocab) {
      badgeClass = 'badge-gold';
      badgeText = 'Phase 2 Active • 40 Entries';
    } else if (isUnit01Wf) {
      badgeClass = 'badge-gold';
      badgeText = 'Step 3 Active • Word Families';
    } else if (isCollocActive) {
      badgeClass = 'badge-gold';
      badgeText = `Step 4 Active • Unit ${String(unit.id).padStart(2, '0')} Collocations`;
    } else if (activeSection.status === 'foundation') {
      badgeClass = 'badge-gold';
      badgeText = 'Foundation Active';
    }

    return `
      <div class="page-header">
        <div>
          <div style="display: flex; align-items: center; gap: 0.6rem; margin-bottom: 0.35rem;">
            <button class="btn btn-outline btn-sm" id="back-to-units">← All Units</button>
            <span class="badge badge-gold">Unit ${String(unit.id).padStart(2, '0')} • ${escapeHtml(unit.cefr)}</span>
          </div>
          <h1 class="page-heading">${escapeHtml(unit.title)}</h1>
          <p class="page-description">${escapeHtml(unit.titleVi)} — ${escapeHtml(unit.summary)}</p>
        </div>

        <div style="min-width: 210px;">
          <div class="unit-progress-row" style="margin-bottom: 0.35rem;">
            <span>Unit Completion</span>
            <strong>${completedList.length}/9 (${unitPct}%)</strong>
          </div>
          <div class="progress-bar-wrap">
            <div class="progress-bar-fill" style="width: ${unitPct}%;"></div>
          </div>
        </div>
      </div>

      <div class="unit-workspace">
        <!-- 9 Sections Navigation -->
        <aside class="section-nav-panel" aria-label="Unit Sections">
          <p class="section-nav-title">Unit Sections (A–I)</p>
          ${sections.map((sec) => {
            const done = completedList.includes(sec.id);
            const active = sec.id === activeSection.id;
            return `
              <button class="section-tab ${active ? 'active' : ''}" data-section-id="${sec.id}">
                <span><span class="section-code">${sec.code}.</span>${escapeHtml(sec.title)}</span>
                <span>${done ? '✓' : ''}</span>
              </button>
            `;
          }).join('')}
        </aside>

        <!-- Active Section Content -->
        <section class="section-content-panel">
          <div class="section-header-bar">
            <div>
              <span class="badge ${badgeClass}">${badgeText}</span>
              <h2 class="section-heading" style="margin-top: 0.4rem;">
                ${activeSection.code}. ${escapeHtml(activeSection.title)}
              </h2>
            </div>

            <button
              id="toggle-section-complete"
              class="btn ${isSectionDone ? 'btn-gold' : 'btn-outline'} btn-sm"
            >
              ${isSectionDone ? '✓ Completed' : 'Mark Section Complete'}
            </button>
          </div>

          ${renderSectionBody(unit, activeSection)}
        </section>
      </div>
    `;
  }

  function renderSectionBody(unit, section) {
    if (section.id === 'vocabulary' && unit.id === 1) {
      return `<div id="unit-vocab-engine-mount"></div>`;
    }

    if (section.id === 'word-families' && unit.id === 1) {
      return `<div id="unit-wf-engine-mount"></div>`;
    }

    if (section.id === 'collocations' && isCollocationsAvailable(unit.id)) {
      return `<div id="unit-colloc-engine-mount" data-unit-id="${unit.id}"></div>`;
    }

    if (section.id === 'vocabulary' && unit.sampleTerm) {
      const term = unit.sampleTerm;
      const saved = isTermSaved(term.id);

      return `
        <p style="color: var(--text-secondary); font-size: 0.9rem; margin-bottom: 1rem;">
          <strong>Architecture Preview:</strong> Full unit lexicon will be populated in the curriculum content phase. Below is a representative academic term verifying local storage and bookmarking functionality.
        </p>

        <div class="term-preview-card">
          <div>
            <div>
              <span class="term-word">${escapeHtml(term.term)}</span>
              <span class="term-pos">(${escapeHtml(term.pos)})</span>
              <span style="font-size: 0.8rem; color: var(--text-muted); margin-left: 0.5rem;">${escapeHtml(term.ipa)}</span>
            </div>
            <p class="term-def">${escapeHtml(term.definition)}</p>
            <p class="term-vi"><strong>Thuật ngữ tiếng Việt:</strong> ${escapeHtml(term.meaningVi)}</p>
          </div>

          <button id="save-sample-term" class="btn ${saved ? 'btn-gold' : 'btn-primary'} btn-sm">
            ${saved ? '★ Saved in Library' : '☆ Save Term'}
          </button>
        </div>

        <div class="coming-soon-box">
          <span class="badge badge-soon">Curriculum Expansion – Coming Soon</span>
          <h3>Full ${escapeHtml(unit.title)} Lexicon</h3>
          <p>
            Complete B2–C1 academic word lists, contextual academic citations, Vietnamese scholarly glosses, and audio pronunciation will be added in the next phase.
          </p>
        </div>
      `;
    }

    return `
      <div class="coming-soon-box">
        <span class="badge badge-soon">Coming Soon</span>
        <h3>Section ${section.code}: ${escapeHtml(section.title)}</h3>
        <p>
          This section scaffold is ready for <strong>Unit ${unit.id}: ${escapeHtml(unit.title)}</strong>.
          Instructional content, interactive exercises, and Supabase persistence hooks will be integrated once curriculum authoring begins.
        </p>
        <p style="font-size: 0.8rem; color: var(--text-muted); margin-bottom: 0;">
          You can still test progress tracking by clicking <strong>"Mark Section Complete"</strong> above.
        </p>
      </div>
    `;
  }

  function mountCollocationEngineIfReady(unitId) {
    const mount = document.getElementById('unit-colloc-engine-mount');
    if (!mount) return;
    if (mount.dataset.engineMounted === 'true') return;
    if (typeof window.CollocationEngine !== 'function') {
      mount.innerHTML = '<p role="alert">Could not start Collocations. Check that js/collocation-engine.js is loaded before js/app.js, then reload the page.</p>';
      return;
    }

    mount.dataset.engineMounted = 'true';
    const showError = (error) => {
      mount.innerHTML = '<p role="alert">Could not start Collocations. ' +
        escapeHtml(error?.message || 'Please reload this page.') + '</p>';
      delete mount.dataset.engineMounted;
    };
    try {
      const collocEngine = new window.CollocationEngine({
        container: mount,
        unitId,
        dataUrl: getCollocationsDataUrl(unitId),
        onStateChange: () => {
          AppState.savedVocab = StorageAdapter.getSavedVocab();
          updateSavedBadge();
        }
      });
      Promise.resolve(collocEngine.init()).catch(showError);
    } catch (error) {
      showError(error);
    }
  }

  function bindUnitDetailEvents() {
    document.getElementById('back-to-units')?.addEventListener('click', () => navigateTo('units'));

    document.querySelectorAll('[data-section-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sectionId = btn.getAttribute('data-section-id');
        navigateTo('unit-detail', { unitId: AppState.activeUnitId, section: sectionId });
      });
    });

    document.getElementById('toggle-section-complete')?.addEventListener('click', () => {
      toggleSectionCompletion(AppState.activeUnitId, AppState.activeSectionId);
    });

    document.getElementById('save-sample-term')?.addEventListener('click', () => {
      const unit = AppState.data.units.find((u) => u.id === AppState.activeUnitId);
      if (unit) toggleSaveTerm(unit);
    });

    const vocabMount = document.getElementById('unit-vocab-engine-mount');
    if (
      vocabMount &&
      AppState.activeUnitId === 1 &&
      AppState.activeSectionId === 'vocabulary' &&
      typeof window.VocabularyEngine === 'function'
    ) {
      const engine = new window.VocabularyEngine({
        container: vocabMount,
        unitId: 1,
        dataUrl: 'data/unit01-vocabulary.json',
        onStateChange: (summary) => {
          AppState.unit01VocabSummary = summary;
          updateSavedBadge();
        }
      });
      engine.init();
    }

    const wfMount = document.getElementById('unit-wf-engine-mount');
    if (
      wfMount &&
      AppState.activeUnitId === 1 &&
      AppState.activeSectionId === 'word-families' &&
      typeof window.WordFamilyEngine === 'function'
    ) {
      const wfEngine = new window.WordFamilyEngine({
        container: wfMount,
        unitId: 1,
        dataUrl: 'data/unit01-word-families.json',
        onStateChange: (metrics) => {
          AppState.unit01WfSummary = metrics;
          updateSavedBadge();
        }
      });
      wfEngine.init();
    }

    if (AppState.activeSectionId === 'collocations') {
      const unitId = AppState.activeUnitId;
      if (isCollocationsAvailable(unitId)) {
        mountCollocationEngineIfReady(unitId);
      } else {
        probeCollocationsAvailability(unitId).then((available) => {
          if (
            available &&
            AppState.route === 'unit-detail' &&
            AppState.activeUnitId === unitId &&
            AppState.activeSectionId === 'collocations'
          ) {
            renderCurrentView();
          }
        });
      }
    }
  }

  /* 4. Saved Vocabulary */
  function renderSavedVocab() {
    const list = AppState.savedVocab;

    return `
      <div class="page-header">
        <div>
          <p class="page-eyebrow">Personal Lexicon</p>
          <h1 class="page-heading">Saved Vocabulary</h1>
          <p class="page-description">
            Terms bookmarked during your study sessions are stored locally in your browser via LocalStorage.
          </p>
        </div>
        <span class="badge badge-gold">${list.length} Saved Term(s)</span>
      </div>

      ${list.length === 0
        ? `
          <div class="panel-box" style="text-align: center; padding: 2.5rem 1.5rem;">
            <h3 style="font-family: var(--font-serif); margin-bottom: 0.4rem;">No Saved Terms Yet</h3>
            <p style="color: var(--text-secondary); max-width: 500px; margin: 0 auto 1.1rem;">
              Open any Learning Unit and click <strong>"Save Term"</strong> in Section A (Vocabulary) to bookmark terms here.
            </p>
            <button class="btn btn-primary" id="saved-go-units">Explore Learning Units</button>
          </div>
        `
        : `
          <div class="panel-box" style="overflow-x: auto;">
            <table class="academic-table">
              <thead>
                <tr>
                  <th>Term</th>
                  <th>Unit</th>
                  <th>Academic Definition</th>
                  <th>Vietnamese</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                ${list.map((item) => `
                  <tr>
                    <td>
                      <strong>${escapeHtml(item.term)}</strong><br/>
                      <span style="font-size: 0.78rem; color: var(--text-muted);">${escapeHtml(item.ipa || '')}</span>
                    </td>
                    <td>Unit ${item.unitId}: ${escapeHtml(item.unitTitle)}</td>
                    <td>${escapeHtml(item.definition)}</td>
                    <td>${escapeHtml(item.meaningVi)}</td>
                    <td>
                      <button class="btn btn-outline btn-sm" data-remove-term="${escapeHtml(item.id)}">Remove</button>
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        `
      }
    `;
  }

  function bindSavedVocabEvents() {
    document.getElementById('saved-go-units')?.addEventListener('click', () => navigateTo('units'));
    document.querySelectorAll('[data-remove-term]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-remove-term');
        const removed = AppState.savedVocab.find((item) => item.id === id);
        if (removed?.source === 'collocations') {
          const progress = StorageAdapter.getCollocProgressMap();
          if (progress[id]) {
            progress[id].saved = false;
            progress[id].updatedAt = new Date().toISOString();
            localStorage.setItem(STORAGE_KEYS.COLLOC_PROGRESS, JSON.stringify(progress));
          }
        }
        AppState.savedVocab = AppState.savedVocab.filter((item) => item.id !== id);
        StorageAdapter.saveSavedVocab(AppState.savedVocab);
        updateSavedBadge();
        renderCurrentView();
      });
    });
  }

  /* 5. My Progress */
  function renderProgressView() {
    const metrics = getOverallMetrics();

    return `
      <div class="page-header">
        <div>
          <p class="page-eyebrow">Real-Time Local Analytics</p>
          <h1 class="page-heading">My Progress</h1>
          <p class="page-description">
            Transparent tracking of your actual completed sections across all 15 Political English units.
          </p>
        </div>
      </div>

      <div class="stats-grid">
        <div class="stat-card gold-accent">
          <p class="stat-label">Overall Completion</p>
          <p class="stat-value">${metrics.overallPercent}%</p>
          <p class="stat-sub">${metrics.completedSectionsCount} of ${metrics.totalSections} sections</p>
        </div>
        <div class="stat-card">
          <p class="stat-label">Completed Units</p>
          <p class="stat-value">${metrics.completedUnitsCount}</p>
          <p class="stat-sub">Out of ${metrics.totalUnits} total units</p>
        </div>
        <div class="stat-card">
          <p class="stat-label">Bookmarked Terms</p>
          <p class="stat-value">${metrics.savedTermsCount}</p>
          <p class="stat-sub">Saved in LocalStorage</p>
        </div>
      </div>

      <div class="panel-box" style="overflow-x: auto;">
        <h3 style="font-family: var(--font-serif); margin-bottom: 1rem;">Unit-by-Unit Breakdown</h3>
        <table class="academic-table">
          <thead>
            <tr>
              <th>Unit</th>
              <th>Topic</th>
              <th>Level</th>
              <th>Sections Done</th>
              <th>Progress</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            ${AppState.data.units.map((u) => {
              const done = getUnitCompletedSections(u.id).length;
              const pct = getUnitCompletionPercent(u.id);
              return `
                <tr>
                  <td><strong>Unit ${String(u.id).padStart(2, '0')}</strong></td>
                  <td>${escapeHtml(u.title)}</td>
                  <td><span class="badge badge-navy">${escapeHtml(u.cefr)}</span></td>
                  <td>${done} / 9</td>
                  <td style="min-width: 140px;">
                    <div style="display: flex; align-items: center; gap: 0.5rem;">
                      <div class="progress-bar-wrap">
                        <div class="progress-bar-fill" style="width: ${pct}%;"></div>
                      </div>
                      <span style="font-size: 0.78rem; font-weight: 600;">${pct}%</span>
                    </div>
                  </td>
                  <td>
                    <button class="btn btn-outline btn-sm" data-open-unit="${u.id}">Open</button>
                  </td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  function bindProgressEvents() {
    bindUnitCardClicks();
  }

  /* 6. Settings */
  function renderSettingsView() {
    const currentTheme = document.documentElement.getAttribute('data-theme') || 'light';

    return `
      <div class="page-header">
        <div>
          <p class="page-eyebrow">System &amp; Storage Configuration</p>
          <h1 class="page-heading">Settings</h1>
          <p class="page-description">
            Manage interface appearance, inspect local browser storage, and prepare for future cloud synchronization.
          </p>
        </div>
      </div>

      <div class="panel-box">
        <h3 style="font-family: var(--font-serif); margin-bottom: 0.4rem;">Appearance Theme</h3>
        <p style="color: var(--text-secondary); font-size: 0.9rem; margin-bottom: 1rem;">
          Switch between Light Mode (high-contrast academic paper) and Dark Mode (low-glare evening study).
        </p>
        <div style="display: flex; gap: 0.75rem;">
          <button id="set-light-theme" class="btn ${currentTheme === 'light' ? 'btn-primary' : 'btn-outline'}">
            ☀️ Light Mode
          </button>
          <button id="set-dark-theme" class="btn ${currentTheme === 'dark' ? 'btn-primary' : 'btn-outline'}">
            🌙 Dark Mode
          </button>
        </div>
      </div>

      <div class="panel-box">
        <h3 style="font-family: var(--font-serif); margin-bottom: 0.4rem;">Backend &amp; Cloud Sync (Supabase)</h3>
        <p style="color: var(--text-secondary); font-size: 0.9rem; margin-bottom: 0.75rem;">
          Authentication and cloud database synchronization are disabled in this foundation phase. All progress is safely persisted in <code>localStorage</code>.
        </p>
        <span class="badge badge-soon">Supabase Integration • Coming Soon</span>
      </div>

      <div class="panel-box" style="border-color: rgba(185, 28, 28, 0.35);">
        <h3 style="font-family: var(--font-serif); margin-bottom: 0.4rem;">Reset Local Study Data</h3>
        <p style="color: var(--text-secondary); font-size: 0.9rem; margin-bottom: 1rem;">
          Clear all completed section checkmarks and saved vocabulary terms stored in this browser.
        </p>
        <button id="reset-local-data" class="btn btn-outline" style="color: #dc2626; border-color: #dc2626;">
          Clear LocalStorage Progress
        </button>
      </div>
    `;
  }

  function bindSettingsEvents() {
    document.getElementById('set-light-theme')?.addEventListener('click', () => {
      applyTheme('light');
      renderCurrentView();
    });
    document.getElementById('set-dark-theme')?.addEventListener('click', () => {
      applyTheme('dark');
      renderCurrentView();
    });
    document.getElementById('reset-local-data')?.addEventListener('click', () => {
      if (window.confirm('Reset all local progress and saved vocabulary? This action cannot be undone.')) {
        StorageAdapter.resetAll();
        AppState.progress = {};
        AppState.savedVocab = [];
        AppState.unit01VocabSummary = null;
        AppState.unit01WfSummary = null;
        updateSavedBadge();
        renderCurrentView();
      }
    });
  }

  /* 7. Reusable Coming Soon View for Unfinished Sidebar Modules */
  function renderComingSoonModule(moduleName, description) {
    return `
      <div class="page-header">
        <div>
          <p class="page-eyebrow">Curriculum Module</p>
          <h1 class="page-heading">${escapeHtml(moduleName)}</h1>
        </div>
        <span class="badge badge-soon">Coming Soon</span>
      </div>

      <div class="coming-soon-box" style="padding: 3rem 1.75rem;">
        <span class="badge badge-gold">Module Scaffold Ready</span>
        <h3>${escapeHtml(moduleName)} is under development</h3>
        <p>${escapeHtml(description)}</p>
        <button class="btn btn-primary" id="cs-return-units">Return to 15 Learning Units</button>
      </div>
    `;
  }

  // Delegate return button for Coming Soon modules
  document.addEventListener('click', (e) => {
    if (e.target && e.target.id === 'cs-return-units') {
      navigateTo('units');
    }
  });

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  document.addEventListener('DOMContentLoaded', init);
})();
