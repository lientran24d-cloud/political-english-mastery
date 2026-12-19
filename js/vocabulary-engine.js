/**
 * Reusable Vocabulary Learning Engine (Phase 2 – Unit-agnostic)
 * Supports List Mode, Flashcard Mode, Web Speech API (UK/US/Examples),
 * multi-facet filtering, and LocalStorage progress persistence.
 */
(function (global) {
  'use strict';

  const STORAGE_KEY = 'pem_vocab_progress_v1';

  function loadProgressMap() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
    } catch {
      return {};
    }
  }

  function saveProgressMap(map) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  }

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  class VocabularyEngine {
    constructor(options) {
      this.container = options.container;
      this.unitId = options.unitId;
      this.dataUrl = options.dataUrl;
      this.onStateChange = typeof options.onStateChange === 'function' ? options.onStateChange : null;

      this.entries = [];
      this.mode = 'list'; // 'list' | 'flashcard'
      this.filters = {
        query: '',
        pos: 'all',
        cefr: 'all',
        status: 'all' // 'all' | 'new' | 'learned' | 'review' | 'saved'
      };
      this.showVietnamese = true;
      this.flashcardIndex = 0;
      this.flashcardFlipped = false;
      this.speechStatus = '';
      this.progressMap = loadProgressMap();
      this.voices = [];
    }

    async init() {
      if (!this.container) return;
      this._initVoices();

      this.container.innerHTML = `
        <div class="loading-state">
          <div class="spinner"></div>
          <p>Loading Unit ${String(this.unitId).padStart(2, '0')} academic vocabulary...</p>
        </div>
      `;

      try {
        const res = await fetch(this.dataUrl);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const payload = await res.json();
        this.entries = Array.isArray(payload.entries) ? payload.entries : [];
        this.render();
      } catch (err) {
        this.container.innerHTML = `
          <div class="coming-soon-box">
            <span class="badge badge-soon">Vocabulary Data Unavailable</span>
            <h3>Could not load <code>${escapeHtml(this.dataUrl)}</code></h3>
            <p>${escapeHtml(err.message)}</p>
          </div>
        `;
      }
    }

    _initVoices() {
      if (!('speechSynthesis' in global)) return;
      const load = () => {
        this.voices = global.speechSynthesis.getVoices() || [];
      };
      load();
      if (typeof global.speechSynthesis.addEventListener === 'function') {
        global.speechSynthesis.addEventListener('voiceschanged', load);
      }
    }

    _pickVoice(langPrefix) {
      if (!this.voices.length) return null;
      const exact = this.voices.find((v) => v.lang && v.lang.toLowerCase() === langPrefix.toLowerCase());
      if (exact) return exact;
      return this.voices.find((v) => v.lang && v.lang.toLowerCase().startsWith(langPrefix.slice(0, 2).toLowerCase())) || null;
    }

    speak(text, accent = 'en-GB') {
      if (!('speechSynthesis' in global)) {
        this.speechStatus = 'Web Speech API is not supported in this browser.';
        this._updateSpeechBanner();
        return;
      }
      global.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = accent;
      utterance.rate = 0.95;
      const voice = this._pickVoice(accent);
      if (voice) utterance.voice = voice;

      this.speechStatus = `Speaking (${accent}): "${text}"`;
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
      const el = this.container.querySelector('#vocab-speech-status');
      if (el) el.textContent = this.speechStatus;
    }

    getEntryState(entryId) {
      return this.progressMap[entryId] || {
        learned: false,
        review: false,
        saved: false,
        updatedAt: null
      };
    }

    _updateEntryState(entryId, patch) {
      const current = this.getEntryState(entryId);
      this.progressMap[entryId] = {
        ...current,
        ...patch,
        unitId: this.unitId,
        updatedAt: new Date().toISOString()
      };
      saveProgressMap(this.progressMap);
      if (this.onStateChange) {
        this.onStateChange(this.getSummary());
      }
    }

    getSummary() {
      const total = this.entries.length;
      let learned = 0;
      let review = 0;
      let saved = 0;

      this.entries.forEach((e) => {
        const st = this.getEntryState(e.id);
        if (st.learned) learned += 1;
        if (st.review) review += 1;
        if (st.saved) saved += 1;
      });

      const pct = total > 0 ? Math.round((learned / total) * 100) : 0;
      return { total, learned, review, saved, pct };
    }

    getFilteredEntries() {
      const q = this.filters.query.trim().toLowerCase();
      return this.entries.filter((entry) => {
        const st = this.getEntryState(entry.id);
        if (this.filters.pos !== 'all' && entry.pos !== this.filters.pos) return false;
        if (this.filters.cefr !== 'all' && !entry.cefr.includes(this.filters.cefr)) return false;

        if (this.filters.status === 'learned' && !st.learned) return false;
        if (this.filters.status === 'review' && !st.review) return false;
        if (this.filters.status === 'saved' && !st.saved) return false;
        if (this.filters.status === 'new' && (st.learned || st.review || st.saved)) return false;

        if (q) {
          const hay = [
            entry.word,
            entry.meaningVi,
            entry.definitionEn,
            ...(entry.collocations || [])
          ].join(' ').toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
    }

    render() {
      const summary = this.getSummary();
      const filtered = this.getFilteredEntries();
      if (this.flashcardIndex >= filtered.length) {
        this.flashcardIndex = Math.max(0, filtered.length - 1);
      }

      this.container.innerHTML = `
        <div class="vocab-engine">
          <div class="vocab-progress-banner">
            <div>
              <strong>Unit Vocabulary Mastery:</strong>
              <span>${summary.learned}/${summary.total} learned (${summary.pct}%)</span>
              <span class="vocab-meta-sep">•</span>
              <span>${summary.review} in Review</span>
              <span class="vocab-meta-sep">•</span>
              <span>${summary.saved} Saved</span>
            </div>
            <div class="vocab-mode-switch" role="tablist" aria-label="Vocabulary learning modes">
              <button class="btn btn-sm ${this.mode === 'list' ? 'btn-primary' : 'btn-outline'}" data-mode="list">
                Vocabulary List Mode
              </button>
              <button class="btn btn-sm ${this.mode === 'flashcard' ? 'btn-primary' : 'btn-outline'}" data-mode="flashcard">
                Interactive Flashcard Mode
              </button>
            </div>
          </div>

          <div class="progress-bar-wrap" style="margin-bottom: 1rem;">
            <div class="progress-bar-fill" style="width: ${summary.pct}%;"></div>
          </div>

          <div class="vocab-controls">
            <input
              type="search"
              id="vocab-search"
              class="search-input"
              placeholder="Search English word or Vietnamese meaning..."
              value="${escapeHtml(this.filters.query)}"
            />

            <select id="vocab-pos" class="vocab-select" aria-label="Filter by part of speech">
              <option value="all" ${this.filters.pos === 'all' ? 'selected' : ''}>All POS</option>
              <option value="noun" ${this.filters.pos === 'noun' ? 'selected' : ''}>Noun</option>
              <option value="verb" ${this.filters.pos === 'verb' ? 'selected' : ''}>Verb</option>
              <option value="adjective" ${this.filters.pos === 'adjective' ? 'selected' : ''}>Adjective</option>
              <option value="adverb" ${this.filters.pos === 'adverb' ? 'selected' : ''}>Adverb</option>
            </select>

            <select id="vocab-cefr" class="vocab-select" aria-label="Filter by CEFR level">
              <option value="all" ${this.filters.cefr === 'all' ? 'selected' : ''}>All Levels (B2–C1)</option>
              <option value="B2" ${this.filters.cefr === 'B2' ? 'selected' : ''}>B2</option>
              <option value="C1" ${this.filters.cefr === 'C1' ? 'selected' : ''}>C1</option>
            </select>

            <select id="vocab-status" class="vocab-select" aria-label="Filter by learning status">
              <option value="all" ${this.filters.status === 'all' ? 'selected' : ''}>All Statuses</option>
              <option value="new" ${this.filters.status === 'new' ? 'selected' : ''}>New / Unmarked</option>
              <option value="review" ${this.filters.status === 'review' ? 'selected' : ''}>In Review</option>
              <option value="learned" ${this.filters.status === 'learned' ? 'selected' : ''}>Learned</option>
              <option value="saved" ${this.filters.status === 'saved' ? 'selected' : ''}>Saved</option>
            </select>

            <button id="toggle-vi-meanings" class="btn btn-outline btn-sm">
              ${this.showVietnamese ? 'Hide Vietnamese' : 'Show Vietnamese'}
            </button>
          </div>

          <div id="vocab-speech-status" class="vocab-speech-status" aria-live="polite">${escapeHtml(this.speechStatus)}</div>

          <p class="vocab-result-count">
            Showing <strong>${filtered.length}</strong> of <strong>${this.entries.length}</strong> entries
          </p>

          ${this.mode === 'list' ? this._renderListMode(filtered) : this._renderFlashcardMode(filtered)}
        </div>
      `;

      this._bindEvents(filtered);
    }

    _renderActionButtons(entry) {
      const st = this.getEntryState(entry.id);
      return `
        <div class="vocab-actions">
          <button class="btn btn-outline btn-sm" data-speak-word="${escapeHtml(entry.word)}" data-accent="en-GB">🔊 UK</button>
          <button class="btn btn-outline btn-sm" data-speak-word="${escapeHtml(entry.word)}" data-accent="en-US">🔊 US</button>
          <button class="btn btn-sm ${st.saved ? 'btn-gold' : 'btn-outline'}" data-toggle-field="saved" data-id="${escapeHtml(entry.id)}">
            ${st.saved ? '★ Saved' : '☆ Save'}
          </button>
          <button class="btn btn-sm ${st.review ? 'btn-gold' : 'btn-outline'}" data-toggle-field="review" data-id="${escapeHtml(entry.id)}">
            ${st.review ? '↻ In Review' : '+ Review'}
          </button>
          <button class="btn btn-sm ${st.learned ? 'btn-primary' : 'btn-outline'}" data-toggle-field="learned" data-id="${escapeHtml(entry.id)}">
            ${st.learned ? '✓ Learned' : 'Mark Learned'}
          </button>
        </div>
      `;
    }

    _renderListMode(filtered) {
      if (!filtered.length) {
        return `<div class="coming-soon-box"><h3>No matching vocabulary entries</h3><p>Try adjusting your search term or filters.</p></div>`;
      }

      return `
        <div class="vocab-list">
          ${filtered.map((entry) => {
            const st = this.getEntryState(entry.id);
            return `
              <article class="vocab-card ${st.learned ? 'is-learned' : ''}">
                <div class="vocab-card-head">
                  <div>
                    <h3 class="vocab-word">${escapeHtml(entry.word)}</h3>
                    <div class="vocab-ipa">
                      <span>UK: ${escapeHtml(entry.ipaUk)}</span>
                      <span>•</span>
                      <span>US: ${escapeHtml(entry.ipaUs)}</span>
                    </div>
                  </div>
                  <div class="vocab-badges">
                    <span class="badge badge-navy">${escapeHtml(entry.pos)}</span>
                    <span class="badge badge-gold">${escapeHtml(entry.cefr)}</span>
                    ${st.learned ? '<span class="badge badge-success">Learned</span>' : ''}
                    ${st.review ? '<span class="badge badge-soon">Review</span>' : ''}
                  </div>
                </div>

                ${this.showVietnamese
                  ? `<p class="vocab-vi"><strong>Nghĩa tiếng Việt:</strong> ${escapeHtml(entry.meaningVi)}</p>`
                  : ''
                }
                <p class="vocab-def">${escapeHtml(entry.definitionEn)}</p>

                ${this._renderActionButtons(entry)}

                <details class="vocab-details">
                  <summary>Grammar, Examples, Collocations &amp; Usage Notes</summary>
                  <div class="vocab-details-body">
                    <p><strong>Grammatical Usage:</strong> ${escapeHtml(entry.grammaticalUsage)}</p>
                    <p><strong>Patterns:</strong> ${(entry.grammaticalPatterns || []).map(escapeHtml).join(' | ')}</p>
                    <div class="vocab-examples">
                      ${(entry.examples || []).map((ex, i) => `
                        <div class="vocab-example-item">
                          <div>
                            <p class="ex-en">${i + 1}. ${escapeHtml(ex.en)}</p>
                            ${this.showVietnamese ? `<p class="ex-vi">${escapeHtml(ex.vi)}</p>` : ''}
                          </div>
                          <button class="btn btn-outline btn-sm" data-speak-example="${escapeHtml(ex.en)}" data-accent="en-GB">▶ Listen</button>
                        </div>
                      `).join('')}
                    </div>
                    <p><strong>Collocations:</strong> ${(entry.collocations || []).map(escapeHtml).join(', ')}</p>
                    <p><strong>Synonyms:</strong> ${(entry.synonyms || []).join(', ') || '—'} | <strong>Antonyms:</strong> ${(entry.antonyms || []).join(', ') || '—'}</p>
                    <p><strong>Word Forms:</strong> ${(entry.wordForms || []).map(escapeHtml).join(', ')}</p>
                    <p><strong>Usage Notes:</strong> ${escapeHtml(entry.usageNotes)}</p>
                  </div>
                </details>
              </article>
            `;
          }).join('')}
        </div>
      `;
    }

    _renderFlashcardMode(filtered) {
      if (!filtered.length) {
        return `<div class="coming-soon-box"><h3>No flashcards match current filters</h3><p>Reset filters to browse flashcards.</p></div>`;
      }

      const entry = filtered[this.flashcardIndex] || filtered[0];
      const st = this.getEntryState(entry.id);

      return `
        <div class="flashcard-wrap">
          <div class="flashcard ${this.flashcardFlipped ? 'is-flipped' : ''}">
            <div class="flashcard-top">
              <span class="badge badge-navy">${escapeHtml(entry.pos)}</span>
              <span class="badge badge-gold">${escapeHtml(entry.cefr)}</span>
              <span class="flashcard-counter">Card ${this.flashcardIndex + 1} / ${filtered.length}</span>
            </div>

            ${!this.flashcardFlipped ? `
              <div class="flashcard-front">
                <h3 class="flashcard-word">${escapeHtml(entry.word)}</h3>
                <p class="vocab-ipa">UK ${escapeHtml(entry.ipaUk)} • US ${escapeHtml(entry.ipaUs)}</p>
                ${this.showVietnamese ? `<p class="vocab-vi">${escapeHtml(entry.meaningVi)}</p>` : ''}
              </div>
            ` : `
              <div class="flashcard-back">
                <p class="vocab-def"><strong>Definition:</strong> ${escapeHtml(entry.definitionEn)}</p>
                ${this.showVietnamese ? `<p class="vocab-vi"><strong>Vietnamese:</strong> ${escapeHtml(entry.meaningVi)}</p>` : ''}
                <p><strong>Usage:</strong> ${escapeHtml(entry.grammaticalUsage)}</p>
                <p><strong>Example:</strong> "${escapeHtml((entry.examples && entry.examples[0] && entry.examples[0].en) || '')}"</p>
                ${this.showVietnamese && entry.examples && entry.examples[0]
                  ? `<p class="ex-vi">${escapeHtml(entry.examples[0].vi)}</p>` : ''}
                <p><strong>Collocations:</strong> ${(entry.collocations || []).join(', ')}</p>
              </div>
            `}

            ${this._renderActionButtons(entry)}

            <div class="flashcard-nav">
              <button id="fc-prev" class="btn btn-outline btn-sm" ${this.flashcardIndex === 0 ? 'disabled' : ''}>← Previous</button>
              <button id="fc-flip" class="btn btn-primary btn-sm">${this.flashcardFlipped ? 'Show Front' : 'Flip Card'}</button>
              <button id="fc-next" class="btn btn-outline btn-sm" ${this.flashcardIndex >= filtered.length - 1 ? 'disabled' : ''}>Next →</button>
            </div>
          </div>
        </div>
      `;
    }

    _bindEvents(filtered) {
      this.container.querySelectorAll('[data-mode]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.mode = btn.getAttribute('data-mode');
          this.flashcardFlipped = false;
          this.render();
        });
      });

      const searchInput = this.container.querySelector('#vocab-search');
      searchInput?.addEventListener('input', (e) => {
        this.filters.query = e.target.value;
        this.flashcardIndex = 0;
        this.render();
        const ref = this.container.querySelector('#vocab-search');
        if (ref) {
          ref.focus();
          ref.setSelectionRange(ref.value.length, ref.value.length);
        }
      });

      this.container.querySelector('#vocab-pos')?.addEventListener('change', (e) => {
        this.filters.pos = e.target.value;
        this.flashcardIndex = 0;
        this.render();
      });

      this.container.querySelector('#vocab-cefr')?.addEventListener('change', (e) => {
        this.filters.cefr = e.target.value;
        this.flashcardIndex = 0;
        this.render();
      });

      this.container.querySelector('#vocab-status')?.addEventListener('change', (e) => {
        this.filters.status = e.target.value;
        this.flashcardIndex = 0;
        this.render();
      });

      this.container.querySelector('#toggle-vi-meanings')?.addEventListener('click', () => {
        this.showVietnamese = !this.showVietnamese;
        this.render();
      });

      this.container.querySelectorAll('[data-speak-word]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.speak(btn.getAttribute('data-speak-word'), btn.getAttribute('data-accent') || 'en-GB');
        });
      });

      this.container.querySelectorAll('[data-speak-example]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.speak(btn.getAttribute('data-speak-example'), btn.getAttribute('data-accent') || 'en-GB');
        });
      });

      this.container.querySelectorAll('[data-toggle-field]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.getAttribute('data-id');
          const field = btn.getAttribute('data-toggle-field');
          const current = this.getEntryState(id);
          this._updateEntryState(id, { [field]: !current[field] });
          this.render();
        });
      });

      this.container.querySelector('#fc-prev')?.addEventListener('click', () => {
        if (this.flashcardIndex > 0) {
          this.flashcardIndex -= 1;
          this.flashcardFlipped = false;
          this.render();
        }
      });

      this.container.querySelector('#fc-next')?.addEventListener('click', () => {
        if (this.flashcardIndex < filtered.length - 1) {
          this.flashcardIndex += 1;
          this.flashcardFlipped = false;
          this.render();
        }
      });

      this.container.querySelector('#fc-flip')?.addEventListener('click', () => {
        this.flashcardFlipped = !this.flashcardFlipped;
        this.render();
      });
    }
  }

  global.VocabularyEngine = VocabularyEngine;
})(window);
