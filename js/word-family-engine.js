/**
 * Reusable Word Family Engine (Step 3 – Unit-agnostic)
 * Modes: Interactive Mind Map | Comparison Table | Detailed Learning Cards
 * Features: Search, POS/CEFR/Family/Status filters, Web Speech API,
 * Shared LocalStorage records with Section A, and Word Formation Mini Quizzes.
 */
(function (global) {
  'use strict';

  const WF_STORAGE_KEY = 'pem_wf_progress_v1';
  const VOCAB_STORAGE_KEY = 'pem_vocab_progress_v1';
  const QUIZ_STORAGE_KEY = 'pem_wf_quiz_v1';

  function readJson(key, fallback) {
    try {
      return JSON.parse(localStorage.getItem(key)) ?? fallback;
    } catch {
      return fallback;
    }
  }

  function writeJson(key, value) {
    localStorage.setItem(key, JSON.stringify(value));
  }

  function escapeHtml(v) {
    return String(v ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function highlightTarget(sentence, word) {
    const escaped = escapeHtml(sentence);
    if (!word) return escaped;
    const safeWord = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return escaped.replace(new RegExp(`\\b(${safeWord})\\b`, 'gi'), '<mark class="wf-mark">$1</mark>');
  }

  class WordFamilyEngine {
    constructor(options) {
      this.container = options.container;
      this.unitId = options.unitId;
      this.dataUrl = options.dataUrl;
      this.onStateChange = typeof options.onStateChange === 'function' ? options.onStateChange : null;

      this.families = [];
      this.mode = 'mindmap'; // 'mindmap' | 'table' | 'cards'
      this.activeFamilyIndex = 0;
      this.selectedFormId = null;
      this.showVietnamese = true;
      this.filters = {
        query: '',
        familyId: 'all',
        pos: 'all',
        cefr: 'all',
        status: 'all'
      };
      this.quizAnswers = {};
      this.quizSubmitted = {};
      this.wfState = readJson(WF_STORAGE_KEY, {});
      this.vocabState = readJson(VOCAB_STORAGE_KEY, {});
      this.quizProgress = readJson(QUIZ_STORAGE_KEY, {});
    }

    async init() {
      if (!this.container) return;
      try {
        const res = await fetch(this.dataUrl);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const payload = await res.json();
        this.families = Array.isArray(payload.families) ? payload.families : [];
        const firstForm = this.families[0]?.forms?.[0];
        this.selectedFormId = firstForm ? firstForm.id : null;
        this.render();
      } catch (err) {
        this.container.innerHTML = `
          <div class="coming-soon-box">
            <span class="badge badge-soon">Word Families Data Notice</span>
            <h3>Could not load <code>${escapeHtml(this.dataUrl)}</code></h3>
            <p>${escapeHtml(err.message)}</p>
          </div>
        `;
      }
    }

    speak(text, accent = 'en-GB') {
      if (!('speechSynthesis' in global)) return;
      global.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = accent;
      utter.rate = 0.95;
      const voices = global.speechSynthesis.getVoices() || [];
      const match = voices.find((v) => v.lang && v.lang.toLowerCase().startsWith(accent.toLowerCase()));
      if (match) utter.voice = match;
      global.speechSynthesis.speak(utter);
    }

    _sharedKey(form) {
      return form.sharedVocabId || form.id;
    }

    getFormStatus(form) {
      const key = this._sharedKey(form);
      const shared = this.vocabState[key] || {};
      const local = this.wfState[form.id] || {};
      return {
        saved: Boolean(shared.saved || local.saved),
        review: Boolean(shared.review || local.review),
        learned: Boolean(shared.learned || local.learned)
      };
    }

    toggleFormStatus(form, field) {
      const current = this.getFormStatus(form);
      const nextVal = !current[field];
      const key = this._sharedKey(form);

      this.wfState[form.id] = {
        ...(this.wfState[form.id] || {}),
        [field]: nextVal,
        unitId: this.unitId,
        updatedAt: new Date().toISOString()
      };

      this.vocabState[key] = {
        ...(this.vocabState[key] || {}),
        [field]: nextVal,
        unitId: this.unitId,
        source: 'word-families',
        updatedAt: new Date().toISOString()
      };

      writeJson(WF_STORAGE_KEY, this.wfState);
      writeJson(VOCAB_STORAGE_KEY, this.vocabState);
      if (this.onStateChange) this.onStateChange(this.getMetrics());
      this.render();
    }

    getMetrics() {
      let totalForms = 0;
      let learnedForms = 0;
      let savedForms = 0;
      let reviewForms = 0;
      let completedQuizzes = 0;

      this.families.forEach((fam) => {
        (fam.forms || []).forEach((f) => {
          totalForms += 1;
          const st = this.getFormStatus(f);
          if (st.learned) learnedForms += 1;
          if (st.saved) savedForms += 1;
          if (st.review) reviewForms += 1;
        });
        if (this.quizProgress[fam.id]?.completed) {
          completedQuizzes += 1;
        }
      });

      const masteryPct = totalForms > 0 ? Math.round((learnedForms / totalForms) * 100) : 0;
      return {
        totalFamilies: this.families.length,
        totalForms,
        learnedForms,
        savedForms,
        reviewForms,
        completedQuizzes,
        masteryPct
      };
    }

    getFilteredFamilies() {
      const q = this.filters.query.trim().toLowerCase();
      return this.families.filter((fam) => {
        if (this.filters.familyId !== 'all' && fam.id !== this.filters.familyId) return false;
        const matchingForms = (fam.forms || []).filter((f) => {
          const st = this.getFormStatus(f);
          if (this.filters.pos !== 'all' && f.pos !== this.filters.pos) return false;
          if (this.filters.cefr !== 'all' && !f.cefr.includes(this.filters.cefr)) return false;
          if (this.filters.status === 'learned' && !st.learned) return false;
          if (this.filters.status === 'review' && !st.review) return false;
          if (this.filters.status === 'saved' && !st.saved) return false;
          if (q) {
            const hay = `${fam.rootWord} ${f.word} ${f.meaningVi} ${f.definitionEn}`.toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        });
        return matchingForms.length > 0 || (q && fam.rootWord.toLowerCase().includes(q));
      });
    }

    render() {
      const m = this.getMetrics();
      const filtered = this.getFilteredFamilies();
      if (this.activeFamilyIndex >= filtered.length) this.activeFamilyIndex = 0;
      const activeFamily = filtered[this.activeFamilyIndex] || this.families[0];

      this.container.innerHTML = `
        <div class="wf-engine">
          <div class="wf-metrics-strip">
            <span><strong>Families:</strong> ${m.totalFamilies}</span>
            <span><strong>Forms:</strong> ${m.totalForms}</span>
            <span><strong>Learned:</strong> ${m.learnedForms}</span>
            <span><strong>Saved:</strong> ${m.savedForms}</span>
            <span><strong>Review:</strong> ${m.reviewForms}</span>
            <span><strong>Quizzes Done:</strong> ${m.completedQuizzes}/${m.totalFamilies}</span>
            <span><strong>Mastery:</strong> ${m.masteryPct}%</span>
          </div>

          <div class="vocab-progress-banner">
            <div class="vocab-mode-switch">
              <button class="btn btn-sm ${this.mode === 'mindmap' ? 'btn-primary' : 'btn-outline'}" data-wf-mode="mindmap">1. Interactive Mind Map</button>
              <button class="btn btn-sm ${this.mode === 'table' ? 'btn-primary' : 'btn-outline'}" data-wf-mode="table">2. Comparison Table</button>
              <button class="btn btn-sm ${this.mode === 'cards' ? 'btn-primary' : 'btn-outline'}" data-wf-mode="cards">3. Detailed Cards</button>
            </div>
            <div style="display:flex;gap:0.4rem;">
              <button class="btn btn-outline btn-sm" id="wf-prev-fam">← Prev Family</button>
              <button class="btn btn-outline btn-sm" id="wf-next-fam">Next Family →</button>
              <button class="btn btn-outline btn-sm" id="wf-toggle-vi">${this.showVietnamese ? 'Hide VI' : 'Show VI'}</button>
            </div>
          </div>

          <div class="vocab-controls">
            <input type="search" id="wf-search" class="search-input" placeholder="Search English or Vietnamese..." value="${escapeHtml(this.filters.query)}" />
            <select id="wf-family" class="vocab-select">
              <option value="all">All Families (${this.families.length})</option>
              ${this.families.map((f) => `<option value="${f.id}" ${this.filters.familyId === f.id ? 'selected' : ''}>${escapeHtml(f.rootWord)}</option>`).join('')}
            </select>
            <select id="wf-pos" class="vocab-select">
              <option value="all" ${this.filters.pos === 'all' ? 'selected' : ''}>All POS</option>
              <option value="noun" ${this.filters.pos === 'noun' ? 'selected' : ''}>Noun</option>
              <option value="verb" ${this.filters.pos === 'verb' ? 'selected' : ''}>Verb</option>
              <option value="adjective" ${this.filters.pos === 'adjective' ? 'selected' : ''}>Adjective</option>
              <option value="adverb" ${this.filters.pos === 'adverb' ? 'selected' : ''}>Adverb</option>
            </select>
            <select id="wf-cefr" class="vocab-select">
              <option value="all" ${this.filters.cefr === 'all' ? 'selected' : ''}>B2 &amp; C1</option>
              <option value="B2" ${this.filters.cefr === 'B2' ? 'selected' : ''}>B2</option>
              <option value="C1" ${this.filters.cefr === 'C1' ? 'selected' : ''}>C1</option>
            </select>
            <select id="wf-status" class="vocab-select">
              <option value="all" ${this.filters.status === 'all' ? 'selected' : ''}>All Statuses</option>
              <option value="learned" ${this.filters.status === 'learned' ? 'selected' : ''}>Learned</option>
              <option value="review" ${this.filters.status === 'review' ? 'selected' : ''}>Review</option>
              <option value="saved" ${this.filters.status === 'saved' ? 'selected' : ''}>Saved</option>
            </select>
          </div>

          ${!activeFamily
            ? '<div class="coming-soon-box"><h3>No matching word families</h3></div>'
            : `
              ${this.mode === 'mindmap' ? this._renderMindMap(activeFamily) : ''}
              ${this.mode === 'table' ? this._renderComparisonTable(activeFamily) : ''}
              ${this.mode === 'cards' ? this._renderDetailedCards(activeFamily) : ''}
              ${this._renderQuizBlock(activeFamily)}
            `
          }
        </div>
      `;

      this._bindEvents(filtered, activeFamily);
    }

    _renderMindMap(fam) {
      const posGroups = [
        { key: 'noun', label: 'Nouns (n)', cls: 'pos-noun' },
        { key: 'verb', label: 'Verbs (v)', cls: 'pos-verb' },
        { key: 'adjective', label: 'Adjectives (adj)', cls: 'pos-adj' },
        { key: 'adverb', label: 'Adverbs (adv)', cls: 'pos-adv' }
      ];

      const selected = (fam.forms || []).find((f) => f.id === this.selectedFormId) || fam.forms?.[0];

      return `
        <div class="wf-mindmap">
          <div class="wf-center-node">
            <span class="badge badge-gold">Word Family</span>
            <h3>${escapeHtml(fam.rootWord)}</h3>
            ${this.showVietnamese ? `<p>${escapeHtml(fam.overviewVi)}</p>` : ''}
          </div>
          <div class="wf-branches">
            ${posGroups.map((g) => {
              const items = (fam.forms || []).filter((f) => f.pos === g.key);
              return `
                <div class="wf-branch ${g.cls}">
                  <h4>${g.label}</h4>
                  ${items.length
                    ? items.map((item) => `
                        <button class="wf-node-btn ${selected?.id === item.id ? 'active' : ''}" data-select-form="${item.id}">
                          <strong>${escapeHtml(item.word)}</strong>
                          <span>${escapeHtml(item.cefr)}</span>
                        </button>
                      `).join('')
                    : '<p class="wf-unavailable">Not naturally used in political B2–C1 register</p>'
                  }
                </div>
              `;
            }).join('')}
          </div>
          ${selected ? this._renderSingleCard(selected) : ''}
        </div>
      `;
    }

    _renderComparisonTable(fam) {
      return `
        <div class="panel-box" style="overflow-x:auto;">
          <h3 style="font-family:var(--font-serif);margin-bottom:0.5rem;">Comparison Table: ${escapeHtml(fam.rootWord)}</h3>
          ${this.showVietnamese ? `<p style="font-size:0.86rem;color:var(--text-secondary);margin-bottom:0.85rem;">${escapeHtml(fam.comparisonNoteVi)}</p>` : ''}
          <table class="academic-table">
            <thead>
              <tr>
                <th>Word</th>
                <th>POS</th>
                <th>Vietnamese</th>
                <th>Grammatical Function</th>
                <th>Example</th>
              </tr>
            </thead>
            <tbody>
              ${(fam.forms || []).map((f) => `
                <tr>
                  <td><strong>${escapeHtml(f.word)}</strong><br/><span class="badge badge-gold">${escapeHtml(f.cefr)}</span></td>
                  <td>${escapeHtml(f.pos)}</td>
                  <td>${this.showVietnamese ? escapeHtml(f.meaningVi) : '<em>Hidden</em>'}</td>
                  <td>${escapeHtml(f.grammarExplanationVi)}</td>
                  <td>${highlightTarget(f.examples?.[0]?.en || '', f.word)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `;
    }

    _renderDetailedCards(fam) {
      return `<div class="vocab-list">${(fam.forms || []).map((f) => this._renderSingleCard(f)).join('')}</div>`;
    }

    _renderSingleCard(f) {
      const st = this.getFormStatus(f);
      return `
        <article class="vocab-card ${st.learned ? 'is-learned' : ''}">
          <div class="vocab-card-head">
            <div>
              <h3 class="vocab-word">${escapeHtml(f.word)}</h3>
              <div class="vocab-ipa">
                <span>UK ${escapeHtml(f.ipaUk)}</span> • <span>US ${escapeHtml(f.ipaUs)}</span>
              </div>
            </div>
            <div class="vocab-badges">
              <span class="badge badge-navy">${escapeHtml(f.pos)}</span>
              <span class="badge badge-gold">${escapeHtml(f.cefr)}</span>
              ${st.learned ? '<span class="badge badge-success">Learned</span>' : ''}
            </div>
          </div>
          ${this.showVietnamese ? `<p class="vocab-vi"><strong>Nghĩa:</strong> ${escapeHtml(f.meaningVi)}</p>` : ''}
          <p class="vocab-def">${escapeHtml(f.definitionEn)}</p>
          <div class="vocab-actions">
            <button class="btn btn-outline btn-sm" data-wf-speak="${escapeHtml(f.word)}" data-accent="en-GB">🔊 UK</button>
            <button class="btn btn-outline btn-sm" data-wf-speak="${escapeHtml(f.word)}" data-accent="en-US">🔊 US</button>
            <button class="btn btn-sm ${st.saved ? 'btn-gold' : 'btn-outline'}" data-wf-field="saved" data-form-id="${f.id}">${st.saved ? '★ Saved' : '☆ Save'}</button>
            <button class="btn btn-sm ${st.review ? 'btn-gold' : 'btn-outline'}" data-wf-field="review" data-form-id="${f.id}">${st.review ? '↻ Review' : '+ Review'}</button>
            <button class="btn btn-sm ${st.learned ? 'btn-primary' : 'btn-outline'}" data-wf-field="learned" data-form-id="${f.id}">${st.learned ? '✓ Learned' : 'Mark Learned'}</button>
          </div>
          <div class="vocab-details-body">
            <p><strong>Ngữ pháp:</strong> ${escapeHtml(f.grammarExplanationVi)}</p>
            <p><strong>Mẫu câu:</strong> ${(f.patterns || []).join(' | ')}</p>
            ${(f.examples || []).map((ex) => `
              <div class="vocab-example-item">
                <div>
                  <p class="ex-en">${highlightTarget(ex.en, f.word)}</p>
                  ${this.showVietnamese ? `<p class="ex-vi">${escapeHtml(ex.vi)}</p>` : ''}
                </div>
                <button class="btn btn-outline btn-sm" data-wf-speak="${escapeHtml(ex.en)}" data-accent="en-GB">▶ Listen</button>
              </div>
            `).join('')}
            <p><strong>Collocations:</strong> ${(f.collocations || []).join(', ')}</p>
            <p><strong>Lưu ý lỗi thường gặp:</strong> ${escapeHtml(f.mistakesVi)}</p>
          </div>
        </article>
      `;
    }

    _renderQuizBlock(fam) {
      const quizzes = fam.quizzes || [];
      if (!quizzes.length) return '';
      const savedScore = this.quizProgress[fam.id];

      return `
        <div class="panel-box wf-quiz-box">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.85rem;">
            <h3 style="font-family:var(--font-serif);">Word Formation Mini Quiz (${escapeHtml(fam.rootWord)})</h3>
            ${savedScore ? `<span class="badge badge-success">Score: ${savedScore.score}/${quizzes.length}</span>` : ''}
          </div>
          ${quizzes.map((q, idx) => {
            const val = this.quizAnswers[q.id] || '';
            const checked = this.quizSubmitted[q.id];
            const isCorrect = checked && (q.accepted || [q.answer]).map((a) => a.toLowerCase()).includes(val.trim().toLowerCase());
            return `
              <div class="wf-quiz-item">
                <p><strong>${idx + 1}.</strong> ${escapeHtml(q.prompt)} <span class="badge badge-navy">${escapeHtml(q.hint)}</span></p>
                <div style="display:flex;gap:0.5rem;margin:0.45rem 0;">
                  <input type="text" class="search-input wf-quiz-input" data-qid="${q.id}" value="${escapeHtml(val)}" placeholder="Type target word form..." />
                  <button class="btn btn-primary btn-sm" data-check-qid="${q.id}">Check Answer</button>
                </div>
                ${checked ? `
                  <p class="${isCorrect ? 'wf-correct' : 'wf-wrong'}">
                    ${isCorrect ? '✓ Correct' : `✗ Incorrect — Expected: <strong>${escapeHtml(q.answer)}</strong>`}
                  </p>
                  <p class="ex-vi"><strong>Giải thích:</strong> ${escapeHtml(q.explanationVi)}</p>
                  <p class="ex-vi"><strong>Dịch:</strong> ${escapeHtml(q.translationVi)}</p>
                ` : ''}
              </div>
            `;
          }).join('')}
          <button class="btn btn-outline btn-sm" id="wf-retry-quiz" data-fam-id="${fam.id}">Retry Quiz</button>
        </div>
      `;
    }

    _bindEvents(filtered, activeFamily) {
      this.container.querySelectorAll('[data-wf-mode]').forEach((btn) => {
        btn.addEventListener('click', () => { this.mode = btn.getAttribute('data-wf-mode'); this.render(); });
      });
      this.container.querySelector('#wf-prev-fam')?.addEventListener('click', () => {
        this.activeFamilyIndex = (this.activeFamilyIndex - 1 + filtered.length) % Math.max(1, filtered.length);
        this.selectedFormId = filtered[this.activeFamilyIndex]?.forms?.[0]?.id || null;
        this.render();
      });
      this.container.querySelector('#wf-next-fam')?.addEventListener('click', () => {
        this.activeFamilyIndex = (this.activeFamilyIndex + 1) % Math.max(1, filtered.length);
        this.selectedFormId = filtered[this.activeFamilyIndex]?.forms?.[0]?.id || null;
        this.render();
      });
      this.container.querySelector('#wf-toggle-vi')?.addEventListener('click', () => {
        this.showVietnamese = !this.showVietnamese;
        this.render();
      });

      const bindFilter = (id, key) => {
        this.container.querySelector(id)?.addEventListener('input', (e) => { this.filters[key] = e.target.value; this.render(); });
        this.container.querySelector(id)?.addEventListener('change', (e) => { this.filters[key] = e.target.value; this.render(); });
      };
      bindFilter('#wf-search', 'query');
      bindFilter('#wf-family', 'familyId');
      bindFilter('#wf-pos', 'pos');
      bindFilter('#wf-cefr', 'cefr');
      bindFilter('#wf-status', 'status');

      this.container.querySelectorAll('[data-select-form]').forEach((btn) => {
        btn.addEventListener('click', () => { this.selectedFormId = btn.getAttribute('data-select-form'); this.render(); });
      });
      this.container.querySelectorAll('[data-wf-speak]').forEach((btn) => {
        btn.addEventListener('click', () => this.speak(btn.getAttribute('data-wf-speak'), btn.getAttribute('data-accent')));
      });
      this.container.querySelectorAll('[data-wf-field]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const formId = btn.getAttribute('data-form-id');
          const field = btn.getAttribute('data-wf-field');
          const form = this.families.flatMap((f) => f.forms || []).find((x) => x.id === formId);
          if (form) this.toggleFormStatus(form, field);
        });
      });

      this.container.querySelectorAll('.wf-quiz-input').forEach((inp) => {
        inp.addEventListener('input', (e) => { this.quizAnswers[e.target.getAttribute('data-qid')] = e.target.value; });
      });
      this.container.querySelectorAll('[data-check-qid]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const qid = btn.getAttribute('data-check-qid');
          this.quizSubmitted[qid] = true;
          if (activeFamily) {
            const qs = activeFamily.quizzes || [];
            const score = qs.filter((q) => {
              const ans = (this.quizAnswers[q.id] || '').trim().toLowerCase();
              return (q.accepted || [q.answer]).some((a) => a.toLowerCase() === ans);
            }).length;
            this.quizProgress[activeFamily.id] = { score, total: qs.length, completed: score === qs.length };
            writeJson(QUIZ_STORAGE_KEY, this.quizProgress);
          }
          this.render();
        });
      });
      this.container.querySelector('#wf-retry-quiz')?.addEventListener('click', (e) => {
        const famId = e.target.getAttribute('data-fam-id');
        const fam = this.families.find((x) => x.id === famId);
        (fam?.quizzes || []).forEach((q) => {
          delete this.quizAnswers[q.id];
          delete this.quizSubmitted[q.id];
        });
        delete this.quizProgress[famId];
        writeJson(QUIZ_STORAGE_KEY, this.quizProgress);
        this.render();
      });
    }
  }

  global.WordFamilyEngine = WordFamilyEngine;
})(window);
