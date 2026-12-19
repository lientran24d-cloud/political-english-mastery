/**
 * Political English Mastery – B2 to C1
 * Reusable Collocation Learning Engine (Step 4 – Unit-agnostic for Units 01–15)
 *
 * Modes:
 *  1. Collocation List Mode (detailed cards, UK/US & example speech, filters, links)
 *  2. Interactive Flashcard Mode (EN->VI / VI->EN, flip, shuffle, prev/next, actions)
 *  3. Practice Center (Multiple Choice, Fill in the Blanks, Matching,
 *     Error Correction, Sentence Completion + instant grading & VN explanations)
 */
(function (global) {
  'use strict';

  const PROGRESS_STORAGE_KEY = 'pem_colloc_progress_v1';
  const QUIZ_STORAGE_KEY = 'pem_colloc_quiz_v1';
  const SHARED_SAVED_KEY = 'pem_saved_vocab_v1';

  function readJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function writeJson(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Ignore storage quota errors in restricted browsing modes
    }
  }

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function normalizeAnswer(str) {
    return String(str ?? '')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, ' ');
  }

  function highlightCollocation(sentence, phrase) {
    const safeSentence = escapeHtml(sentence);
    // The data can mark an inflected phrase, e.g. **erodes public trust**.
    if (/\*\*[^*]+\*\*/.test(safeSentence)) {
      return safeSentence.replace(/\*\*([^*]+)\*\*/g, '<mark class="wf-mark">$1</mark>');
    }
    if (!phrase) return safeSentence;
    const escapedPhrase = String(phrase)
      .trim()
      .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      .replace(/\s+/g, '\\s+');
    try {
      const re = new RegExp(`(${escapedPhrase})`, 'gi');
      return safeSentence.replace(re, '<mark class="wf-mark">$1</mark>');
    } catch {
      return safeSentence;
    }
  }

  class CollocationEngine {
    constructor(options = {}) {
      this.container = options.container;
      this.unitId = Number(options.unitId) || 1;
      this.dataUrl = options.dataUrl || `data/unit${String(this.unitId).padStart(2, '0')}-collocations.json`;
      this.onStateChange = typeof options.onStateChange === 'function' ? options.onStateChange : null;

      this.meta = null;
      this.collocations = [];
      this.exercises = {
        multipleChoice: [],
        fillInTheBlanks: [],
        matching: [],
        errorCorrection: [],
        sentenceCompletion: []
      };

      this.mode = 'list'; // 'list' | 'flashcard' | 'practice'
      this.showVietnamese = true;

      this.filters = {
        query: '',
        pattern: 'all',
        cefr: 'all',
        topic: 'all',
        status: 'all' // 'all' | 'new' | 'learned' | 'saved' | 'review'
      };

      // Flashcard state
      this.flashcardDirection = 'en-vi'; // 'en-vi' | 'vi-en'
      this.flashcardIndex = 0;
      this.flashcardFlipped = false;
      this.flashcardOrder = [];

      // Practice Center state
      this.activeExerciseTab = 'multipleChoice'; // 'multipleChoice' | 'fillInTheBlanks' | 'matching' | 'errorCorrection' | 'sentenceCompletion'
      this.matchingGroupIndex = 0;
      this.matchingSelections = {}; // { [mtId]: rightText }
      this.questionInputs = {}; // { [qId]: string }
      this.questionFeedback = {}; // { [qId]: { checked: boolean, correct: boolean } }

      // Speech feedback
      this.speechStatus = '';
      this.voices = [];

      // Persisted LocalStorage state
      this.progressMap = readJson(PROGRESS_STORAGE_KEY, {});
      this.quizMap = readJson(QUIZ_STORAGE_KEY, {});
    }

    async init() {
      if (!this.container) return;
      this._initVoices();

      this.container.innerHTML = `
        <div class="loading-state">
          <div class="spinner"></div>
          <p>Loading Unit ${String(this.unitId).padStart(2, '0')} collocations &amp; practice center...</p>
        </div>
      `;

      try {
        const response = await fetch(this.dataUrl, { cache: 'no-store' });
        if (!response.ok) {
          throw new Error(`HTTP ${response.status} while loading ${this.dataUrl}`);
        }
        const payload = await response.json();
        this._hydrateData(payload);
        this._syncFlashcardOrder(true);
        this.render();
        if (this.onStateChange) {
          this.onStateChange(this.getMetrics());
        }
      } catch (err) {
        this.container.innerHTML = `
          <div class="coming-soon-box">
            <span class="badge badge-soon">Collocations Data Unavailable</span>
            <h3>Could not load <code>${escapeHtml(this.dataUrl)}</code></h3>
            <p>${escapeHtml(err.message)}</p>
          </div>
        `;
      }
    }

    _hydrateData(payload) {
      this.meta = {
        unitId: payload.unitId ?? this.unitId,
        unitTitle: payload.unitTitle || `Unit ${this.unitId}`,
        cefrRange: payload.cefrRange || 'B2-C1'
      };
      this.collocations = Array.isArray(payload.collocations) ? payload.collocations : [];

      const ex = payload.exercises || {};
      this.exercises = {
        multipleChoice: Array.isArray(ex.multipleChoice) ? ex.multipleChoice : [],
        fillInTheBlanks: Array.isArray(ex.fillInTheBlanks) ? ex.fillInTheBlanks : [],
        matching: Array.isArray(ex.matching) ? ex.matching : [],
        errorCorrection: Array.isArray(ex.errorCorrection) ? ex.errorCorrection : [],
        sentenceCompletion: Array.isArray(ex.sentenceCompletion) ? ex.sentenceCompletion : []
      };

      // Restore previously saved quiz answers if present
      Object.entries(this.quizMap).forEach(([qId, record]) => {
        if (record && record.unitId === this.unitId) {
          if (typeof record.answer === 'string') {
            this.questionInputs[qId] = record.answer;
          }
          if (typeof record.correct === 'boolean') {
            this.questionFeedback[qId] = { checked: true, correct: record.correct };
          }
        }
      });
    }

    _initVoices() {
      if (!('speechSynthesis' in global)) return;
      // Refresh at playback, so visits to other sections leave no voice listeners.
      this.voices = global.speechSynthesis.getVoices() || [];
    }

    _pickVoice(langCode) {
      if (!this.voices.length) return null;
      const exact = this.voices.find((v) => v.lang && v.lang.toLowerCase() === langCode.toLowerCase());
      if (exact) return exact;
      const prefix = langCode.slice(0, 2).toLowerCase();
      return this.voices.find((v) => v.lang && v.lang.toLowerCase().startsWith(prefix)) || null;
    }

    speak(text, accent = 'en-GB') {
      if (!text) return;
      if (!('speechSynthesis' in global)) {
        this.speechStatus = 'Web Speech API is not supported in this browser.';
        this._updateSpeechBanner();
        return;
      }
      global.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = accent;
      utterance.rate = 0.94;
      this._initVoices();
      const voice = this._pickVoice(accent);
      if (voice) utterance.voice = voice;

      this.speechStatus = `Pronouncing (${accent}): "${text}"`;
      this._updateSpeechBanner();

      utterance.onend = () => {
        this.speechStatus = '';
        this._updateSpeechBanner();
      };
      utterance.onerror = () => {
        this.speechStatus = 'Audio playback unavailable for this voice.';
        this._updateSpeechBanner();
      };
      global.speechSynthesis.speak(utterance);
    }

    _updateSpeechBanner() {
      const el = this.container?.querySelector('#colloc-speech-status');
      if (el) el.textContent = this.speechStatus;
    }

    /* -------------------- Status & Shared Storage Sync -------------------- */

    getEntryState(id) {
      const rec = this.progressMap[id] || {};
      return {
        learned: Boolean(rec.learned),
        saved: Boolean(rec.saved),
        review: Boolean(rec.review),
        unitId: rec.unitId ?? this.unitId,
        updatedAt: rec.updatedAt || null
      };
    }

    toggleEntryStatus(entry, field) {
      if (!entry || !entry.id) return;
      const current = this.getEntryState(entry.id);
      const nextValue = !current[field];

      this.progressMap[entry.id] = {
        ...current,
        [field]: nextValue,
        unitId: this.unitId,
        section: 'collocations',
        updatedAt: new Date().toISOString()
      };
      writeJson(PROGRESS_STORAGE_KEY, this.progressMap);

      if (field === 'saved') {
        this._syncSharedSavedList(entry, nextValue);
      }

      if (this.onStateChange) {
        this.onStateChange(this.getMetrics());
      }
      this.render();
    }

    _syncSharedSavedList(entry, isSaved) {
      const savedList = readJson(SHARED_SAVED_KEY, []);
      const filtered = savedList.filter((item) => item && item.id !== entry.id);
      if (isSaved) {
        filtered.push({
          id: entry.id,
          term: entry.collocation,
          pos: entry.pattern || 'Collocation',
          ipa: entry.ipaUk || '',
          definition: entry.definitionEn || '',
          meaningVi: entry.meaningVi || '',
          unitId: this.unitId,
          unitTitle: this.meta?.unitTitle || `Unit ${this.unitId}`,
          source: 'collocations',
          savedAt: new Date().toISOString()
        });
      }
      writeJson(SHARED_SAVED_KEY, filtered);
    }

    /* -------------------- Filtering & Flashcard Order -------------------- */

    getDistinctPatterns() {
      const set = new Set(this.collocations.map((c) => c.pattern).filter(Boolean));
      return Array.from(set);
    }

    getDistinctTopics() {
      const set = new Set(this.collocations.map((c) => c.topic).filter(Boolean));
      return Array.from(set);
    }

    getFilteredCollocations() {
      const q = normalizeAnswer(this.filters.query);
      return this.collocations.filter((item) => {
        if (this.filters.pattern !== 'all' && item.pattern !== this.filters.pattern) return false;
        if (this.filters.cefr !== 'all' && String(item.cefr) !== this.filters.cefr) return false;
        if (this.filters.topic !== 'all' && item.topic !== this.filters.topic) return false;

        const st = this.getEntryState(item.id);
        if (this.filters.status === 'learned' && !st.learned) return false;
        if (this.filters.status === 'saved' && !st.saved) return false;
        if (this.filters.status === 'review' && !st.review) return false;
        if (this.filters.status === 'new' && (st.learned || st.saved || st.review)) return false;

        if (q) {
          const haystack = [
            item.collocation,
            item.meaningVi,
            item.definitionEn,
            item.topic,
            item.pattern,
            ...(item.relatedCollocations || [])
          ].join(' ').toLowerCase();
          if (!haystack.includes(q)) return false;
        }
        return true;
      });
    }

    _syncFlashcardOrder(resetIndex = false) {
      const filtered = this.getFilteredCollocations();
      this.flashcardOrder = filtered.map((c) => c.id);
      if (resetIndex || this.flashcardIndex >= this.flashcardOrder.length) {
        this.flashcardIndex = 0;
        this.flashcardFlipped = false;
      }
    }

    shuffleFlashcards() {
      const ids = [...this.flashcardOrder];
      for (let i = ids.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [ids[i], ids[j]] = [ids[j], ids[i]];
      }
      this.flashcardOrder = ids;
      this.flashcardIndex = 0;
      this.flashcardFlipped = false;
      this.render();
    }

    /* -------------------- Metrics & Practice Grading -------------------- */

    getAllQuestions() {
      return [
        ...this.exercises.multipleChoice,
        ...this.exercises.fillInTheBlanks,
        ...this.exercises.matching,
        ...this.exercises.errorCorrection,
        ...this.exercises.sentenceCompletion
      ];
    }

    getMetrics() {
      const totalCollocations = this.collocations.length;
      let learned = 0;
      let saved = 0;
      let review = 0;

      this.collocations.forEach((c) => {
        const st = this.getEntryState(c.id);
        if (st.learned) learned += 1;
        if (st.saved) saved += 1;
        if (st.review) review += 1;
      });

      const allQuestions = this.getAllQuestions();
      const totalQuestions = allQuestions.length;

      let completedExercises = 0;
      let correctAnswers = 0;

      allQuestions.forEach((q) => {
        const rec = this.quizMap[q.id];
        if (rec && typeof rec.correct === 'boolean') {
          completedExercises += 1;
          if (rec.correct) correctAnswers += 1;
        }
      });

      const accuracyRate = completedExercises > 0
        ? Math.round((correctAnswers / completedExercises) * 100)
        : 0;

      const masteryPct = totalCollocations > 0
        ? Math.round((learned / totalCollocations) * 100)
        : 0;

      return {
        unitId: this.unitId,
        totalCollocations,
        learned,
        saved,
        review,
        totalQuestions,
        completedExercises,
        correctAnswers,
        accuracyRate,
        masteryPct
      };
    }

    _recordQuestionResult(questionId, correct, rawAnswer) {
      this.questionFeedback[questionId] = { checked: true, correct: Boolean(correct) };
      this.quizMap[questionId] = {
        unitId: this.unitId,
        answer: rawAnswer ?? '',
        correct: Boolean(correct),
        updatedAt: new Date().toISOString()
      };
      writeJson(QUIZ_STORAGE_KEY, this.quizMap);
      if (this.onStateChange) {
        this.onStateChange(this.getMetrics());
      }
    }

    /* -------------------- Main Render -------------------- */

    render() {
      const metrics = this.getMetrics();
      const filtered = this.getFilteredCollocations();

      this.container.innerHTML = `
        <div class="colloc-engine">
          <div class="wf-metrics-strip" aria-label="Collocations learning statistics">
            <span><strong>Collocations:</strong> ${metrics.totalCollocations}</span>
            <span><strong>Learned:</strong> ${metrics.learned}</span>
            <span><strong>Saved:</strong> ${metrics.saved}</span>
            <span><strong>Review:</strong> ${metrics.review}</span>
            <span><strong>Exercises Done:</strong> ${metrics.completedExercises}/${metrics.totalQuestions}</span>
            <span><strong>Accuracy:</strong> ${metrics.accuracyRate}%</span>
            <span><strong>Mastery:</strong> ${metrics.masteryPct}%</span>
          </div>

          <div class="progress-bar-wrap" style="margin-bottom: 1rem;">
            <div class="progress-bar-fill" style="width: ${metrics.masteryPct}%;"></div>
          </div>

          <div class="vocab-progress-banner">
            <div class="vocab-mode-switch" role="tablist" aria-label="Collocation learning modes">
              <button class="btn btn-sm ${this.mode === 'list' ? 'btn-primary' : 'btn-outline'}" data-colloc-mode="list">
                1. Collocation List
              </button>
              <button class="btn btn-sm ${this.mode === 'flashcard' ? 'btn-primary' : 'btn-outline'}" data-colloc-mode="flashcard">
                2. Interactive Flashcards
              </button>
              <button class="btn btn-sm ${this.mode === 'practice' ? 'btn-primary' : 'btn-outline'}" data-colloc-mode="practice">
                3. Practice Center (${metrics.totalQuestions})
              </button>
            </div>

            <div style="display:flex;gap:0.45rem;flex-wrap:wrap;">
              <button class="btn btn-outline btn-sm" id="colloc-toggle-vi">
                ${this.showVietnamese ? 'Hide Vietnamese' : 'Show Vietnamese'}
              </button>
              <button class="btn btn-outline btn-sm" id="colloc-reset-filters">Reset Filters</button>
            </div>
          </div>

          ${this.mode !== 'practice' ? this._renderFilterBar(filtered.length) : ''}

          <div id="colloc-speech-status" class="vocab-speech-status" aria-live="polite">
            ${escapeHtml(this.speechStatus)}
          </div>

          ${this.mode === 'list' ? this._renderListMode(filtered) : ''}
          ${this.mode === 'flashcard' ? this._renderFlashcardMode(filtered) : ''}
          ${this.mode === 'practice' ? this._renderPracticeCenter() : ''}
        </div>
      `;

      this._bindEvents(filtered);
    }

    _renderFilterBar(matchCount) {
      const patterns = this.getDistinctPatterns();
      const topics = this.getDistinctTopics();

      return `
        <div class="vocab-controls">
          <input
            type="search"
            id="colloc-search"
            class="search-input"
            placeholder="Search English collocation or Vietnamese meaning..."
            value="${escapeHtml(this.filters.query)}"
          />

          <select id="colloc-pattern" class="vocab-select" aria-label="Filter by grammatical pattern">
            <option value="all">All Patterns</option>
            ${patterns.map((p) => `<option value="${escapeHtml(p)}" ${this.filters.pattern === p ? 'selected' : ''}>${escapeHtml(p)}</option>`).join('')}
          </select>

          <select id="colloc-cefr" class="vocab-select" aria-label="Filter by CEFR level">
            <option value="all" ${this.filters.cefr === 'all' ? 'selected' : ''}>All Levels (B2–C1)</option>
            <option value="B2" ${this.filters.cefr === 'B2' ? 'selected' : ''}>B2</option>
            <option value="C1" ${this.filters.cefr === 'C1' ? 'selected' : ''}>C1</option>
          </select>

          <select id="colloc-topic" class="vocab-select" aria-label="Filter by topic">
            <option value="all">All Topics (${topics.length})</option>
            ${topics.map((t) => `<option value="${escapeHtml(t)}" ${this.filters.topic === t ? 'selected' : ''}>${escapeHtml(t)}</option>`).join('')}
          </select>

          <select id="colloc-status" class="vocab-select" aria-label="Filter by learning status">
            <option value="all" ${this.filters.status === 'all' ? 'selected' : ''}>All Statuses</option>
            <option value="new" ${this.filters.status === 'new' ? 'selected' : ''}>New</option>
            <option value="learned" ${this.filters.status === 'learned' ? 'selected' : ''}>Learned</option>
            <option value="saved" ${this.filters.status === 'saved' ? 'selected' : ''}>Saved</option>
            <option value="review" ${this.filters.status === 'review' ? 'selected' : ''}>Needs Review</option>
          </select>
        </div>

        <p class="vocab-result-count">
          Showing <strong>${matchCount}</strong> of <strong>${this.collocations.length}</strong> collocations
        </p>
      `;
    }

    _renderActionButtons(item) {
      const st = this.getEntryState(item.id);
      return `
        <div class="vocab-actions">
          <button class="btn btn-outline btn-sm" data-colloc-speak="${escapeHtml(item.collocation)}" data-accent="en-GB">🔊 UK</button>
          <button class="btn btn-outline btn-sm" data-colloc-speak="${escapeHtml(item.collocation)}" data-accent="en-US">🔊 US</button>
          <button class="btn btn-sm ${st.saved ? 'btn-gold' : 'btn-outline'}" data-colloc-id="${escapeHtml(item.id)}" data-field="saved">
            ${st.saved ? '★ Saved' : '☆ Save'}
          </button>
          <button class="btn btn-sm ${st.review ? 'btn-gold' : 'btn-outline'}" data-colloc-id="${escapeHtml(item.id)}" data-field="review">
            ${st.review ? '↻ Review' : '+ Review'}
          </button>
          <button class="btn btn-sm ${st.learned ? 'btn-primary' : 'btn-outline'}" data-colloc-id="${escapeHtml(item.id)}" data-field="learned">
            ${st.learned ? '✓ Learned' : 'Mark Learned'}
          </button>
        </div>
      `;
    }

    /* -------------------- Mode 1: Collocation List -------------------- */

    _renderListMode(filtered) {
      if (!filtered.length) {
        return `
          <div class="coming-soon-box">
            <h3>No matching collocations</h3>
            <p>Try clearing your keyword or resetting the pattern, CEFR, topic, and status filters.</p>
          </div>
        `;
      }

      return `
        <div class="vocab-list">
          ${filtered.map((item) => {
            const st = this.getEntryState(item.id);
            const examples = Array.isArray(item.examples) ? item.examples : [];
            const related = Array.isArray(item.relatedCollocations) ? item.relatedCollocations : [];
            const vocabRefs = Array.isArray(item.linkedVocabIds) ? item.linkedVocabIds : [];
            const wfRefs = Array.isArray(item.linkedWordFamilyIds) ? item.linkedWordFamilyIds : [];

            return `
              <article class="vocab-card ${st.learned ? 'is-learned' : ''}">
                <div class="vocab-card-head">
                  <div>
                    <span class="unit-number">${escapeHtml(item.id.toUpperCase())}</span>
                    <h3 class="vocab-word">${escapeHtml(item.collocation)}</h3>
                    <div class="vocab-ipa">
                      <span>UK ${escapeHtml(item.ipaUk || '')}</span>
                      <span>•</span>
                      <span>US ${escapeHtml(item.ipaUs || '')}</span>
                    </div>
                  </div>
                  <div class="vocab-badges">
                    <span class="badge badge-navy">${escapeHtml(item.pattern || '')}</span>
                    <span class="badge badge-gold">${escapeHtml(item.cefr || '')}</span>
                    ${item.topic ? `<span class="badge badge-navy">${escapeHtml(item.topic)}</span>` : ''}
                    ${st.learned ? '<span class="badge badge-success">Learned</span>' : ''}
                    ${st.review ? '<span class="badge badge-soon">Review</span>' : ''}
                  </div>
                </div>

                ${this.showVietnamese ? `<p class="vocab-vi"><strong>Nghĩa tiếng Việt:</strong> ${escapeHtml(item.meaningVi)}</p>` : ''}
                <p class="vocab-def">${escapeHtml(item.definitionEn)}</p>

                ${this._renderActionButtons(item)}

                <div class="vocab-details-body">
                  ${this.showVietnamese && item.grammarExplanationVi
                    ? `<p><strong>Ngữ pháp:</strong> ${escapeHtml(item.grammarExplanationVi)}</p>`
                    : ''}
                  ${this.showVietnamese && item.usageNotes
                    ? `<p><strong>Lưu ý sử dụng:</strong> ${escapeHtml(item.usageNotes)}</p>`
                    : ''}
                  ${item.academicRegister
                    ? `<p><strong>Văn phong học thuật:</strong> ${escapeHtml(item.academicRegister)}</p>`
                    : ''}

                  ${examples.length ? `
                    <div class="vocab-examples">
                      ${examples.map((ex, idx) => `
                        <div class="vocab-example-item">
                          <div>
                            <p class="ex-en">${idx + 1}. ${highlightCollocation(ex.en, item.collocation)}</p>
                            ${this.showVietnamese && ex.vi ? `<p class="ex-vi">${escapeHtml(ex.vi)}</p>` : ''}
                          </div>
                          <button class="btn btn-outline btn-sm" data-colloc-speak="${escapeHtml(String(ex.en ?? '').replace(/\*\*/g, ''))}" data-accent="en-GB">▶ Listen</button>
                        </div>
                      `).join('')}
                    </div>
                  ` : ''}

                  ${this.showVietnamese && item.commonMistakes
                    ? `<p><strong>Lỗi thường gặp:</strong> ${escapeHtml(item.commonMistakes)}</p>`
                    : ''}
                  ${related.length
                    ? `<p><strong>Related Collocations:</strong> ${related.map(escapeHtml).join(', ')}</p>`
                    : ''}
                  ${(vocabRefs.length || wfRefs.length)
                    ? `<p class="colloc-links"><strong>Cross-Section Links:</strong> ${[...vocabRefs, ...wfRefs].map((id) => `<span class="badge badge-navy">${escapeHtml(id)}</span>`).join(' ')}</p>`
                    : ''}
                </div>
              </article>
            `;
          }).join('')}
        </div>
      `;
    }

    /* -------------------- Mode 2: Interactive Flashcards -------------------- */

    _renderFlashcardMode(filtered) {
      if (!filtered.length) {
        return `
          <div class="coming-soon-box">
            <h3>No flashcards match the current filters</h3>
            <p>Reset filters to study all ${this.collocations.length} flashcards.</p>
          </div>
        `;
      }

      const byId = new Map(filtered.map((item) => [item.id, item]));
      const ordered = this.flashcardOrder.map((id) => byId.get(id)).filter(Boolean);
      const deck = ordered.length ? ordered : filtered;
      const safeIndex = Math.min(this.flashcardIndex, deck.length - 1);
      const item = deck[safeIndex];
      const isEnToVi = this.flashcardDirection === 'en-vi';

      const frontMain = isEnToVi ? item.collocation : (item.meaningVi || item.collocation);
      const frontSub = isEnToVi
        ? `UK ${item.ipaUk || ''} • US ${item.ipaUs || ''}`
        : `${item.pattern || ''} • ${item.cefr || ''}`;

      return `
        <div class="flashcard-wrap">
          <div class="colloc-fc-toolbar">
            <div style="display:flex;gap:0.45rem;flex-wrap:wrap;">
              <button class="btn btn-sm ${isEnToVi ? 'btn-primary' : 'btn-outline'}" data-fc-dir="en-vi">EN → VI</button>
              <button class="btn btn-sm ${!isEnToVi ? 'btn-primary' : 'btn-outline'}" data-fc-dir="vi-en">VI → EN</button>
            </div>
            <button class="btn btn-outline btn-sm" id="colloc-fc-shuffle">🔀 Shuffle</button>
          </div>

          <div class="flashcard ${this.flashcardFlipped ? 'is-flipped' : ''}">
            <div class="flashcard-top">
              <span class="badge badge-navy">${escapeHtml(item.pattern || '')}</span>
              <span class="badge badge-gold">${escapeHtml(item.cefr || '')}</span>
              <span class="flashcard-counter">Card ${safeIndex + 1} / ${deck.length}</span>
            </div>

            ${!this.flashcardFlipped ? `
              <div class="flashcard-front">
                <h3 class="flashcard-word">${escapeHtml(frontMain)}</h3>
                <p class="vocab-ipa" style="justify-content:center;">${escapeHtml(frontSub)}</p>
              </div>
            ` : `
              <div class="flashcard-back">
                <p><strong>Collocation:</strong> ${escapeHtml(item.collocation)}</p>
                <p class="vocab-vi"><strong>Vietnamese:</strong> ${escapeHtml(item.meaningVi)}</p>
                <p class="vocab-def"><strong>Definition:</strong> ${escapeHtml(item.definitionEn)}</p>
                ${item.examples?.[0] ? `
                  <p class="ex-en"><strong>Example:</strong> ${highlightCollocation(item.examples[0].en, item.collocation)}</p>
                  ${this.showVietnamese ? `<p class="ex-vi">${escapeHtml(item.examples[0].vi)}</p>` : ''}
                ` : ''}
                ${this.showVietnamese && item.commonMistakes
                  ? `<p><strong>Common Mistake:</strong> ${escapeHtml(item.commonMistakes)}</p>`
                  : ''}
              </div>
            `}

            ${this._renderActionButtons(item)}

            <div class="flashcard-nav">
              <button id="colloc-fc-prev" class="btn btn-outline btn-sm" ${safeIndex === 0 ? 'disabled' : ''}>← Previous</button>
              <button id="colloc-fc-flip" class="btn btn-primary btn-sm">${this.flashcardFlipped ? 'Show Front' : 'Flip Card'}</button>
              <button id="colloc-fc-next" class="btn btn-outline btn-sm" ${safeIndex >= deck.length - 1 ? 'disabled' : ''}>Next →</button>
            </div>
          </div>
        </div>
      `;
    }

    /* -------------------- Mode 3: Practice Center (100 Questions) -------------------- */

    _renderPracticeCenter() {
      const tabs = [
        { key: 'multipleChoice', label: 'Multiple Choice', count: this.exercises.multipleChoice.length },
        { key: 'fillInTheBlanks', label: 'Fill in the Blanks', count: this.exercises.fillInTheBlanks.length },
        { key: 'matching', label: 'Matching', count: this.exercises.matching.length },
        { key: 'errorCorrection', label: 'Error Correction', count: this.exercises.errorCorrection.length },
        { key: 'sentenceCompletion', label: 'Sentence Completion', count: this.exercises.sentenceCompletion.length }
      ];

      const metrics = this.getMetrics();

      return `
        <div class="panel-box colloc-practice-head">
          <div>
            <h3 style="font-family:var(--font-serif);">Practice Center – ${metrics.totalQuestions} Questions</h3>
            <p style="font-size:0.86rem;color:var(--text-secondary);">
              Completed: <strong>${metrics.completedExercises}/${metrics.totalQuestions}</strong> •
              Correct: <strong>${metrics.correctAnswers}</strong> •
              Accuracy: <strong>${metrics.accuracyRate}%</strong>
            </p>
          </div>
          <button class="btn btn-outline btn-sm" id="colloc-retry-tab">Retry Current Section</button>
        </div>

        <div class="vocab-mode-switch" role="tablist" style="margin-bottom:1.1rem;">
          ${tabs.map((t) => `
            <button class="btn btn-sm ${this.activeExerciseTab === t.key ? 'btn-primary' : 'btn-outline'}" data-ex-tab="${t.key}">
              ${t.label} (${t.count})
            </button>
          `).join('')}
        </div>

        ${this._renderExerciseTabContent(this.activeExerciseTab)}
      `;
    }

    _renderExerciseTabContent(tabKey) {
      if (tabKey === 'multipleChoice') {
        return this.exercises.multipleChoice.map((q, idx) => {
          const selected = this.questionInputs[q.id] || '';
          const fb = this.questionFeedback[q.id];
          return `
            <div class="panel-box wf-quiz-item">
              <p><strong>MC ${idx + 1}.</strong> ${escapeHtml(q.question)}</p>
              <div class="colloc-options">
                ${(q.options || []).map((opt) => `
                  <label class="colloc-option ${selected === opt ? 'selected' : ''}">
                    <input type="radio" name="${escapeHtml(q.id)}" value="${escapeHtml(opt)}" ${selected === opt ? 'checked' : ''} />
                    <span>${escapeHtml(opt)}</span>
                  </label>
                `).join('')}
              </div>
              <button class="btn btn-primary btn-sm" data-grade-mc="${escapeHtml(q.id)}">Check Answer</button>
              ${this._renderFeedback(fb, q.answer, q.explanationVi, q.translationVi)}
            </div>
          `;
        }).join('');
      }

      if (tabKey === 'fillInTheBlanks' || tabKey === 'sentenceCompletion') {
        const list = this.exercises[tabKey] || [];
        const prefix = tabKey === 'fillInTheBlanks' ? 'FB' : 'SC';
        return list.map((q, idx) => {
          const val = this.questionInputs[q.id] || '';
          const fb = this.questionFeedback[q.id];
          return `
            <div class="panel-box wf-quiz-item">
              <p><strong>${prefix} ${idx + 1}.</strong> ${escapeHtml(q.prompt)}</p>
              ${q.hint ? `<p class="ex-vi">Hint: ${escapeHtml(q.hint)}</p>` : ''}
              <div style="display:flex;gap:0.5rem;flex-wrap:wrap;margin:0.5rem 0;">
                <input
                  type="text"
                  class="search-input"
                  data-text-qid="${escapeHtml(q.id)}"
                  value="${escapeHtml(val)}"
                  placeholder="Enter your answer..."
                />
                <button class="btn btn-primary btn-sm" data-grade-text="${escapeHtml(q.id)}" data-ex-key="${tabKey}">Check Answer</button>
              </div>
              ${this._renderFeedback(fb, q.answer, q.explanationVi, q.translationVi)}
            </div>
          `;
        }).join('');
      }

      if (tabKey === 'errorCorrection') {
        return this.exercises.errorCorrection.map((q, idx) => {
          const val = this.questionInputs[q.id] || '';
          const fb = this.questionFeedback[q.id];
          return `
            <div class="panel-box wf-quiz-item">
              <p><strong>EC ${idx + 1}.</strong> ${escapeHtml(q.incorrectSentence)}</p>
              <p class="ex-vi">Target segment to replace: <strong>${escapeHtml(q.errorSegment)}</strong></p>
              <div style="display:flex;gap:0.5rem;flex-wrap:wrap;margin:0.5rem 0;">
                <input
                  type="text"
                  class="search-input"
                  data-text-qid="${escapeHtml(q.id)}"
                  value="${escapeHtml(val)}"
                  placeholder="Type corrected collocation..."
                />
                <button class="btn btn-primary btn-sm" data-grade-ec="${escapeHtml(q.id)}">Check Answer</button>
              </div>
              ${this._renderFeedback(fb, q.correctedSegment, q.explanationVi, q.translationVi)}
            </div>
          `;
        }).join('');
      }

      // Matching (grouped into sets of 4–5 items)
      const allMt = this.exercises.matching || [];
      const groupSize = 4;
      const totalGroups = Math.max(1, Math.ceil(allMt.length / groupSize));
      const groupIdx = Math.min(this.matchingGroupIndex, totalGroups - 1);
      const groupItems = allMt.slice(groupIdx * groupSize, (groupIdx + 1) * groupSize);
      const choices = groupItems.map((m) => m.right);

      return `
        <div class="panel-box">
          <div class="vocab-progress-banner">
            <strong>Matching Set ${groupIdx + 1} of ${totalGroups}</strong>
            <div style="display:flex;gap:0.4rem;">
              <button class="btn btn-outline btn-sm" id="mt-prev-group" ${groupIdx === 0 ? 'disabled' : ''}>← Prev Set</button>
              <button class="btn btn-outline btn-sm" id="mt-next-group" ${groupIdx >= totalGroups - 1 ? 'disabled' : ''}>Next Set →</button>
            </div>
          </div>

          ${groupItems.map((m, i) => {
            const chosen = this.matchingSelections[m.id] || this.questionInputs[m.id] || '';
            const fb = this.questionFeedback[m.id];
            return `
              <div class="wf-quiz-item">
                <p><strong>MT ${groupIdx * groupSize + i + 1}.</strong> <span class="vocab-word" style="font-size:1rem;">${escapeHtml(m.left)}</span></p>
                <div style="display:flex;gap:0.5rem;flex-wrap:wrap;margin:0.45rem 0;">
                  <select class="vocab-select" style="flex:1;min-width:240px;" data-mt-select="${escapeHtml(m.id)}">
                    <option value="">-- Select matching definition --</option>
                    ${choices.map((opt) => `<option value="${escapeHtml(opt)}" ${chosen === opt ? 'selected' : ''}>${escapeHtml(opt)}</option>`).join('')}
                  </select>
                  <button class="btn btn-primary btn-sm" data-grade-mt="${escapeHtml(m.id)}">Check Match</button>
                </div>
                ${this._renderFeedback(fb, m.right, m.explanationVi, '')}
              </div>
            `;
          }).join('')}
        </div>
      `;
    }

    _renderFeedback(fb, expected, explanationVi, translationVi) {
      if (!fb || !fb.checked) return '';
      return `
        <p class="${fb.correct ? 'wf-correct' : 'wf-wrong'}" style="margin-top:0.35rem;">
          ${fb.correct ? '✓ Correct!' : `✗ Incorrect — Expected: <strong>${escapeHtml(expected)}</strong>`}
        </p>
        ${explanationVi ? `<p class="ex-vi"><strong>Giải thích:</strong> ${escapeHtml(explanationVi)}</p>` : ''}
        ${translationVi ? `<p class="ex-vi"><strong>Dịch nghĩa:</strong> ${escapeHtml(translationVi)}</p>` : ''}
      `;
    }

    /* -------------------- Event Binding -------------------- */

    _bindEvents(filtered) {
      this.container.querySelectorAll('[data-colloc-mode]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.mode = btn.getAttribute('data-colloc-mode');
          this.flashcardFlipped = false;
          this.render();
        });
      });

      this.container.querySelector('#colloc-toggle-vi')?.addEventListener('click', () => {
        this.showVietnamese = !this.showVietnamese;
        this.render();
      });

      this.container.querySelector('#colloc-reset-filters')?.addEventListener('click', () => {
        this.filters = { query: '', pattern: 'all', cefr: 'all', topic: 'all', status: 'all' };
        this._syncFlashcardOrder(true);
        this.render();
      });

      const searchEl = this.container.querySelector('#colloc-search');
      searchEl?.addEventListener('input', (e) => {
        this.filters.query = e.target.value;
        this._syncFlashcardOrder(true);
        this.render();
        const ref = this.container.querySelector('#colloc-search');
        if (ref) {
          ref.focus();
          ref.setSelectionRange(ref.value.length, ref.value.length);
        }
      });

      const bindSelect = (selector, key) => {
        this.container.querySelector(selector)?.addEventListener('change', (e) => {
          this.filters[key] = e.target.value;
          this._syncFlashcardOrder(true);
          this.render();
        });
      };
      bindSelect('#colloc-pattern', 'pattern');
      bindSelect('#colloc-cefr', 'cefr');
      bindSelect('#colloc-topic', 'topic');
      bindSelect('#colloc-status', 'status');

      this.container.querySelectorAll('[data-colloc-speak]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.speak(btn.getAttribute('data-colloc-speak'), btn.getAttribute('data-accent') || 'en-GB');
        });
      });

      this.container.querySelectorAll('[data-colloc-id][data-field]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.getAttribute('data-colloc-id');
          const field = btn.getAttribute('data-field');
          const entry = this.collocations.find((c) => c.id === id);
          if (entry) this.toggleEntryStatus(entry, field);
        });
      });

      // Flashcard controls
      this.container.querySelectorAll('[data-fc-dir]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.flashcardDirection = btn.getAttribute('data-fc-dir');
          this.flashcardFlipped = false;
          this.render();
        });
      });
      this.container.querySelector('#colloc-fc-shuffle')?.addEventListener('click', () => this.shuffleFlashcards());
      this.container.querySelector('#colloc-fc-flip')?.addEventListener('click', () => {
        this.flashcardFlipped = !this.flashcardFlipped;
        this.render();
      });
      this.container.querySelector('#colloc-fc-prev')?.addEventListener('click', () => {
        if (this.flashcardIndex > 0) {
          this.flashcardIndex -= 1;
          this.flashcardFlipped = false;
          this.render();
        }
      });
      this.container.querySelector('#colloc-fc-next')?.addEventListener('click', () => {
        if (this.flashcardIndex < Math.max(0, filtered.length - 1)) {
          this.flashcardIndex += 1;
          this.flashcardFlipped = false;
          this.render();
        }
      });

      // Practice Center events
      this.container.querySelectorAll('[data-ex-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.activeExerciseTab = btn.getAttribute('data-ex-tab');
          this.render();
        });
      });

      this.container.querySelectorAll('input[type="radio"]').forEach((radio) => {
        radio.addEventListener('change', (e) => {
          this.questionInputs[e.target.name] = e.target.value;
        });
      });

      this.container.querySelectorAll('[data-grade-mc]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const qId = btn.getAttribute('data-grade-mc');
          const q = this.exercises.multipleChoice.find((item) => item.id === qId);
          if (!q) return;
          const selected = this.questionInputs[qId] || '';
          const correct = normalizeAnswer(selected) === normalizeAnswer(q.answer);
          this._recordQuestionResult(qId, correct, selected);
          this.render();
        });
      });

      this.container.querySelectorAll('[data-text-qid]').forEach((inp) => {
        inp.addEventListener('input', (e) => {
          this.questionInputs[e.target.getAttribute('data-text-qid')] = e.target.value;
        });
      });

      this.container.querySelectorAll('[data-grade-text]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const qId = btn.getAttribute('data-grade-text');
          const key = btn.getAttribute('data-ex-key');
          const q = (this.exercises[key] || []).find((item) => item.id === qId);
          if (!q) return;
          const raw = this.questionInputs[qId] || '';
          const norm = normalizeAnswer(raw);
          const accepted = Array.isArray(q.accepted) && q.accepted.length ? q.accepted : [q.answer];
          const correct = accepted.some((a) => normalizeAnswer(a) === norm);
          this._recordQuestionResult(qId, correct, raw);
          this.render();
        });
      });

      this.container.querySelectorAll('[data-grade-ec]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const qId = btn.getAttribute('data-grade-ec');
          const q = this.exercises.errorCorrection.find((item) => item.id === qId);
          if (!q) return;
          const raw = this.questionInputs[qId] || '';
          const norm = normalizeAnswer(raw);
          const accepted = Array.isArray(q.accepted) && q.accepted.length
            ? q.accepted
            : [q.correctedSegment, q.correctedSentence];
          const correct = accepted.some((a) => normalizeAnswer(a) === norm);
          this._recordQuestionResult(qId, correct, raw);
          this.render();
        });
      });

      this.container.querySelectorAll('[data-mt-select]').forEach((sel) => {
        sel.addEventListener('change', (e) => {
          const id = e.target.getAttribute('data-mt-select');
          this.matchingSelections[id] = e.target.value;
          this.questionInputs[id] = e.target.value;
        });
      });

      this.container.querySelectorAll('[data-grade-mt]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const qId = btn.getAttribute('data-grade-mt');
          const m = this.exercises.matching.find((item) => item.id === qId);
          if (!m) return;
          const chosen = this.matchingSelections[qId] || this.questionInputs[qId] || '';
          const correct = normalizeAnswer(chosen) === normalizeAnswer(m.right);
          this._recordQuestionResult(qId, correct, chosen);
          this.render();
        });
      });

      this.container.querySelector('#mt-prev-group')?.addEventListener('click', () => {
        if (this.matchingGroupIndex > 0) {
          this.matchingGroupIndex -= 1;
          this.render();
        }
      });
      this.container.querySelector('#mt-next-group')?.addEventListener('click', () => {
        this.matchingGroupIndex += 1;
        this.render();
      });

      this.container.querySelector('#colloc-retry-tab')?.addEventListener('click', () => {
        const list = this.exercises[this.activeExerciseTab] || [];
        list.forEach((q) => {
          delete this.questionInputs[q.id];
          delete this.questionFeedback[q.id];
          delete this.matchingSelections[q.id];
          delete this.quizMap[q.id];
        });
        writeJson(QUIZ_STORAGE_KEY, this.quizMap);
        if (this.onStateChange) {
          this.onStateChange(this.getMetrics());
        }
        this.render();
      });
    }
  }

  global.CollocationEngine = CollocationEngine;
})(window);
