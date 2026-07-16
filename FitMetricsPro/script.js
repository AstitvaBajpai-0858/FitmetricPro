/* ==========================================================================
   FitMetrics Pro — Application Logic
   Modules:
   1. Constants & state
   2. Utilities
   3. Date/time, greeting, quote of the day
   4. Theme toggle
   5. BMI calculation & categorization
   6. Live preview + validation
   7. Gauge rendering
   8. Dashboard, recommendations, daily targets
   9. Member storage (localStorage) + table (search/sort/delete/export)
   10. Charts
   11. Report generation (print / PDF)
   12. Reveal-on-scroll + init
   ========================================================================== */

(() => {
  'use strict';

  /* ------------------------------------------------------------------
   * 1. Constants & state
   * ---------------------------------------------------------------- */

  const STORAGE_KEY = 'fitmetricsPro.members';
  const THEME_KEY = 'fitmetricsPro.theme';

  const CATEGORY = {
    UNDERWEIGHT: 'underweight',
    HEALTHY: 'healthy',
    OVERWEIGHT: 'overweight',
    OBESE: 'obese'
  };

  const CATEGORY_LABELS = {
    underweight: 'Underweight',
    healthy: 'Healthy',
    overweight: 'Overweight',
    obese: 'Obese'
  };

  const CATEGORY_COLORS = {
    underweight: '#0A84FF',
    healthy: '#30D158',
    overweight: '#FF9F0A',
    obese: '#FF453A'
  };

  // Application state — holds the most recently calculated assessment
  const state = {
    members: [],
    current: null,           // last calculated assessment object
    sort: { key: 'date', dir: 'desc' },
    search: '',
    charts: {}
  };

  /* ------------------------------------------------------------------
   * 2. Utilities
   * ---------------------------------------------------------------- */

  const $ = (sel, ctx = document) => ctx.querySelector(sel);
  const $$ = (sel, ctx = document) => Array.from(ctx.querySelectorAll(sel));

  function clamp(value, min, max) {
    return Math.min(Math.max(value, min), max);
  }

  /** Animate a numeric text value from its current displayed value to `to`. */
  function animateValue(el, to, { decimals = 0, duration = 700, suffix = '' } = {}) {
    const fromText = el.textContent.replace(/[^\d.-]/g, '');
    const from = parseFloat(fromText) || 0;
    const start = performance.now();

    function tick(now) {
      const progress = clamp((now - start) / duration, 0, 1);
      // ease-out cubic
      const eased = 1 - Math.pow(1 - progress, 3);
      const value = from + (to - from) * eased;
      el.textContent = value.toFixed(decimals) + suffix;
      if (progress < 1) requestAnimationFrame(tick);
      else el.textContent = to.toFixed(decimals) + suffix;
    }
    requestAnimationFrame(tick);
  }

  /** Show a small toast notification. */
  let toastTimer = null;
  function showToast(message, isError = false) {
    const toast = $('#toast');
    toast.textContent = message;
    toast.classList.toggle('is-error', isError);
    toast.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('is-visible'), 2800);
  }

  function formatDate(date) {
    return date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  }

  function formatTime(date) {
    return date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }

  function uid() {
    return 'm_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
  }

  /* ------------------------------------------------------------------
   * 3. Date/time, greeting, quote of the day
   * ---------------------------------------------------------------- */

  function tickClock() {
    const now = new Date();
    $('#dateText').textContent = formatDate(now);
    $('#timeText').textContent = formatTime(now);
    $('#footerYear').textContent = now.getFullYear();
  }

  function setGreeting(name) {
    const hour = new Date().getHours();
    let salutation = 'Good evening';
    if (hour < 12) salutation = 'Good morning';
    else if (hour < 17) salutation = 'Good afternoon';
    const who = name ? name.split(' ')[0] : 'Athlete';
    $('#greeting').textContent = `${salutation}, ${who}.`;
  }

  const QUOTES = [
    'The body achieves what the mind believes.',
    'Discipline is choosing between what you want now and what you want most.',
    'Strength does not come from what you can do — it comes from overcoming what you once couldn\u2019t.',
    'Take care of your body. It\u2019s the only place you have to live.',
    'Small daily improvements lead to staggering long-term results.',
    'Your only limit is the one you set yourself.',
    'Progress, not perfection.',
    'A one-hour workout is 4% of your day — no excuses.',
    'Fitness is not about being better than someone else. It\u2019s about being better than you used to be.',
    'Consistency is what transforms average into excellence.',
    'Energy and persistence conquer all things.',
    'Sweat is just fat crying.',
    'Push yourself, because no one else is going to do it for you.',
    'The pain of discipline is far less than the pain of regret.'
  ];

  function setQuoteOfDay() {
    const start = new Date(new Date().getFullYear(), 0, 0);
    const diff = Date.now() - start.getTime();
    const dayOfYear = Math.floor(diff / 86400000);
    const quote = QUOTES[dayOfYear % QUOTES.length];
    $('#quoteText').textContent = `\u201C${quote}\u201D`;
  }

  /* ------------------------------------------------------------------
   * 4. Theme toggle
   * ---------------------------------------------------------------- */

  function initTheme() {
    const saved = localStorage.getItem(THEME_KEY);
    const theme = saved || 'dark';
    document.body.setAttribute('data-theme', theme);
    $('#themeToggle').setAttribute('aria-pressed', String(theme === 'light'));

    $('#themeToggle').addEventListener('click', () => {
      const next = document.body.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      document.body.setAttribute('data-theme', next);
      localStorage.setItem(THEME_KEY, next);
      $('#themeToggle').setAttribute('aria-pressed', String(next === 'light'));
      // Refresh charts so their colors/gridlines adapt to the new theme
      renderCharts();
    });
  }

  /* ------------------------------------------------------------------
   * 5. BMI calculation & categorization
   * ---------------------------------------------------------------- */

  function computeBmi(weightKg, heightCm) {
    const heightM = heightCm / 100;
    return weightKg / (heightM * heightM);
  }

  function categorize(bmi) {
    if (bmi < 18.5) return CATEGORY.UNDERWEIGHT;
    if (bmi < 25) return CATEGORY.HEALTHY;
    if (bmi < 30) return CATEGORY.OVERWEIGHT;
    return CATEGORY.OBESE;
  }

  /** A 0-100 "fitness score" — peaks near the middle of the healthy band (BMI 22). */
  function fitnessScore(bmi) {
    const distance = Math.abs(bmi - 22);
    return Math.round(clamp(100 - distance * 4.5, 4, 100));
  }

  /* ------------------------------------------------------------------
   * 6. Live preview + validation
   * ---------------------------------------------------------------- */

  const FIELDS = {
    fullName: { required: true },
    age: { required: true, min: 2, max: 120, type: 'number' },
    gender: { required: true },
    height: { required: true, min: 50, max: 260, type: 'number' },
    weight: { required: true, min: 10, max: 400, type: 'number' }
  };

  function validateField(name) {
    const el = $(`#${name}`);
    const errEl = $(`#err-${name}`);
    const rules = FIELDS[name];
    const raw = el.value.trim();
    let message = '';

    if (rules.required && raw === '') {
      message = 'This field is required.';
    } else if (rules.type === 'number' && raw !== '') {
      const num = Number(raw);
      if (Number.isNaN(num)) {
        message = 'Please enter a valid number.';
      } else if (rules.min !== undefined && num < rules.min) {
        message = `Minimum value is ${rules.min}.`;
      } else if (rules.max !== undefined && num > rules.max) {
        message = `Maximum value is ${rules.max}.`;
      }
    }

    errEl.textContent = message;
    el.setAttribute('aria-invalid', message ? 'true' : 'false');
    return message === '';
  }

  function validateForm() {
    let valid = true;
    Object.keys(FIELDS).forEach((name) => {
      if (!validateField(name)) valid = false;
    });
    return valid;
  }

  function updateLivePreview() {
    const heightVal = parseFloat($('#height').value);
    const weightVal = parseFloat($('#weight').value);
    const previewEl = $('#livePreviewValue');

    if (!heightVal || !weightVal || heightVal <= 0 || weightVal <= 0) {
      previewEl.textContent = '\u2014';
      previewEl.style.color = '';
      return;
    }

    const bmi = computeBmi(weightVal, heightVal);
    const category = categorize(bmi);
    previewEl.textContent = `${bmi.toFixed(1)} \u2014 ${CATEGORY_LABELS[category]}`;
    previewEl.style.color = CATEGORY_COLORS[category];
  }

  /* ------------------------------------------------------------------
   * 7. Gauge rendering
   * ---------------------------------------------------------------- */

  const GAUGE_MIN = 12;   // BMI value mapped to the left end of the arc
  const GAUGE_MAX = 40;   // BMI value mapped to the right end of the arc

  function renderGauge(bmi, category) {
    const progressPath = $('#gaugeProgress');
    const needle = $('#gaugeNeedle');
    const total = progressPath.getTotalLength();

    const fraction = clamp((bmi - GAUGE_MIN) / (GAUGE_MAX - GAUGE_MIN), 0, 1);

    // Initialise dasharray once based on the actual rendered path length
    progressPath.style.strokeDasharray = `${total}`;
    // Force reflow so the transition from the previous offset is visible
    // eslint-disable-next-line no-unused-expressions
    progressPath.getBoundingClientRect();
    progressPath.style.strokeDashoffset = `${total * (1 - fraction)}`;

    const angle = -90 + fraction * 180;
    needle.style.transform = `rotate(${angle}deg)`;

    animateValue($('#gaugeBmi'), bmi, { decimals: 1, duration: 900 });

    const categoryEl = $('#gaugeCategory');
    categoryEl.textContent = CATEGORY_LABELS[category];
    categoryEl.style.color = CATEGORY_COLORS[category];
    categoryEl.style.borderColor = `${CATEGORY_COLORS[category]}55`;
  }

  function resetGauge() {
    const progressPath = $('#gaugeProgress');
    const total = progressPath.getTotalLength();
    progressPath.style.strokeDasharray = `${total}`;
    progressPath.style.strokeDashoffset = `${total}`;
    $('#gaugeNeedle').style.transform = 'rotate(-90deg)';
    $('#gaugeBmi').textContent = '--.-';
    const categoryEl = $('#gaugeCategory');
    categoryEl.textContent = 'Awaiting data';
    categoryEl.style.color = '';
    categoryEl.style.borderColor = '';
  }

  /* ------------------------------------------------------------------
   * 8. Dashboard, recommendations, daily targets
   * ---------------------------------------------------------------- */

  function updateDashboard(assessment) {
    const { bmi, category, score } = assessment;

    animateValue($('#statBmi'), bmi, { decimals: 1, duration: 800 });
    $('#statBmiSub').textContent = `${CATEGORY_LABELS[category]} range`;

    $('#statStatus').textContent = CATEGORY_LABELS[category];
    $('#statStatus').style.color = CATEGORY_COLORS[category];
    $('#statStatusSub').textContent = bmiRangeText(category);

    $('#statClass').textContent = bodyClassification(category);
    $('#statClassSub').textContent = 'Based on WHO BMI bands';

    animateValue($('#statScore'), score, { decimals: 0, duration: 900 });
    $('#statScoreSub').textContent = scoreSubtext(score);

    $$('.stat-card').forEach((card) => {
      card.classList.remove('pulse');
      // restart animation
      void card.offsetWidth;
      card.classList.add('pulse');
    });
  }

  function bmiRangeText(category) {
    switch (category) {
      case CATEGORY.UNDERWEIGHT: return 'BMI below 18.5';
      case CATEGORY.HEALTHY: return 'BMI 18.5 \u2013 24.9';
      case CATEGORY.OVERWEIGHT: return 'BMI 25 \u2013 29.9';
      default: return 'BMI 30 and above';
    }
  }

  function bodyClassification(category) {
    switch (category) {
      case CATEGORY.UNDERWEIGHT: return 'Lean / Underfueled';
      case CATEGORY.HEALTHY: return 'Balanced';
      case CATEGORY.OVERWEIGHT: return 'Above Range';
      default: return 'High Risk Range';
    }
  }

  function scoreSubtext(score) {
    if (score >= 85) return 'Excellent — keep it up';
    if (score >= 65) return 'Good — minor tweaks help';
    if (score >= 40) return 'Fair — room to improve';
    return 'Needs attention';
  }

  // ---- Recommendation engine -----------------------------------------

  const RECOMMENDATIONS = {
    underweight: [
      {
        icon: '🍽️',
        title: 'Calorie Surplus',
        items: [
          'Add 300\u2013500 kcal above your maintenance level daily.',
          'Favor energy-dense whole foods: nuts, nut butters, oats, avocado.',
          'Eat 4\u20136 smaller meals if large portions feel difficult.'
        ]
      },
      {
        icon: '🏋️',
        title: 'Strength Training',
        items: [
          'Train major muscle groups 3\u20134x per week with progressive overload.',
          'Prioritize compound lifts: squats, presses, rows, deadlifts.',
          'Limit excessive cardio so calories support muscle growth.'
        ]
      },
      {
        icon: '🥚',
        title: 'Protein Strategy',
        items: [
          'Aim for roughly 1.6\u20131.8g of protein per kg of bodyweight.',
          'Spread protein evenly across meals for better muscle synthesis.',
          'Consider a post-workout shake if appetite is a limiting factor.'
        ]
      }
    ],
    healthy: [
      {
        icon: '⚖️',
        title: 'Maintenance Guidance',
        items: [
          'Keep calorie intake close to your maintenance estimate.',
          'Re-check your weight weekly and adjust by ~100 kcal if it drifts.',
          'Maintain consistent sleep and hydration habits.'
        ]
      },
      {
        icon: '🥗',
        title: 'Balanced Nutrition',
        items: [
          'Build plates around protein, fiber-rich carbs, and healthy fats.',
          'Include 5+ servings of fruit and vegetables daily.',
          'Limit ultra-processed foods to occasional treats.'
        ]
      },
      {
        icon: '🏃',
        title: 'Exercise Optimization',
        items: [
          'Mix 2\u20133 strength sessions with 2\u20133 cardio or mobility sessions weekly.',
          'Periodize training intensity to avoid plateaus and burnout.',
          'Track performance metrics, not just the scale.'
        ]
      }
    ],
    overweight: [
      {
        icon: '🔥',
        title: 'Fat Loss Guidance',
        items: [
          'Target a moderate deficit of 300\u2013500 kcal below maintenance.',
          'Prioritize protein to preserve lean mass during the deficit.',
          'Track intake for 1\u20132 weeks to identify easy calorie wins.'
        ]
      },
      {
        icon: '🚴',
        title: 'Cardio Suggestions',
        items: [
          'Add 150\u2013200 minutes of moderate cardio per week (brisk walking, cycling).',
          'Include 1\u20132 short higher-intensity intervals if cleared for it.',
          'Use daily step count (8,000\u201310,000) as a simple consistency metric.'
        ]
      },
      {
        icon: '🥦',
        title: 'Nutrition Recommendations',
        items: [
          'Fill half your plate with vegetables to increase volume, not calories.',
          'Reduce liquid calories: sugary drinks, alcohol, sweetened coffee.',
          'Plan meals ahead to avoid impulsive high-calorie choices.'
        ]
      }
    ],
    obese: [
      {
        icon: '🚶',
        title: 'Beginner Exercise Plan',
        items: [
          'Start with 15\u201320 minute walks daily and build gradually.',
          'Add low-impact mobility and bodyweight strength work 2x per week.',
          'Prioritize joint-friendly activities: swimming, cycling, elliptical.'
        ]
      },
      {
        icon: '📉',
        title: 'Sustainable Calorie Reduction',
        items: [
          'Aim for a gentle deficit (\u224810\u201315% below maintenance) to start.',
          'Focus on one or two habit changes at a time rather than a full overhaul.',
          'Expect ~0.5\u20131% of bodyweight loss per week as a healthy pace.'
        ]
      },
      {
        icon: '🌙',
        title: 'Lifestyle Improvements',
        items: [
          'Prioritize 7\u20139 hours of sleep \u2014 it strongly affects appetite hormones.',
          'Manage stress with short daily routines: walking, breathing, journaling.',
          'Consider checking in with a healthcare professional for a tailored plan.'
        ]
      }
    ]
  };

  function renderRecommendations(category) {
    const grid = $('#recsGrid');
    grid.innerHTML = '';
    RECOMMENDATIONS[category].forEach((rec) => {
      const card = document.createElement('div');
      card.className = 'card glass rec-card reveal is-visible';
      card.innerHTML = `
        <div class="rec-card__head">
          <span class="rec-card__icon" aria-hidden="true">${rec.icon}</span>
          <span class="rec-card__title">${rec.title}</span>
        </div>
        <ul>${rec.items.map((i) => `<li>${i}</li>`).join('')}</ul>
      `;
      grid.appendChild(card);
    });
  }

  // ---- Daily targets ----------------------------------------------------

  function calcDailyTargets(assessment) {
    const { weight, height, age, gender, category } = assessment;

    // Water intake — ~33ml per kg of bodyweight
    const waterLitres = (weight * 0.033).toFixed(1);

    // Protein — varies with body composition goal
    let proteinFactor = 1.6;
    if (category === CATEGORY.UNDERWEIGHT) proteinFactor = 1.8;
    if (category === CATEGORY.OVERWEIGHT || category === CATEGORY.OBESE) proteinFactor = 2.0;
    const protein = Math.round(weight * proteinFactor);

    // Maintenance calories — Mifflin-St Jeor BMR x activity multiplier
    let bmr;
    if (gender === 'male') {
      bmr = 10 * weight + 6.25 * height - 5 * age + 5;
    } else if (gender === 'female') {
      bmr = 10 * weight + 6.25 * height - 5 * age - 161;
    } else {
      bmr = 10 * weight + 6.25 * height - 5 * age - 78; // average of male/female offsets
    }
    const calories = Math.round((bmr * 1.375) / 10) * 10;

    // Recommended activity level text
    const activity = {
      underweight: 'Light \u2014 prioritize recovery',
      healthy: 'Moderate \u2014 3\u20135x / week',
      overweight: 'Moderate-High \u2014 daily movement',
      obese: 'Light-Moderate \u2014 start gently'
    }[category];

    return {
      water: `${waterLitres} L`,
      protein: `${protein} g`,
      calories: `${calories.toLocaleString()} kcal`,
      activity
    };
  }

  function renderTargets(targets) {
    $('#targetWater').textContent = targets.water;
    $('#targetProtein').textContent = targets.protein;
    $('#targetCalories').textContent = targets.calories;
    $('#targetActivity').textContent = targets.activity;
  }

  /* ------------------------------------------------------------------
   * 9. Member storage + table
   * ---------------------------------------------------------------- */

  function loadMembers() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      state.members = raw ? JSON.parse(raw) : [];
    } catch (e) {
      state.members = [];
    }
  }

  function saveMembers() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state.members));
  }

  function addMember(assessment) {
    state.members.push({
      id: uid(),
      name: assessment.name,
      age: assessment.age,
      gender: assessment.gender,
      height: assessment.height,
      weight: assessment.weight,
      bmi: Number(assessment.bmi.toFixed(1)),
      category: assessment.category,
      score: assessment.score,
      date: new Date().toISOString()
    });
    saveMembers();
    renderTable();
    renderCharts();
  }

  function deleteMember(id) {
    state.members = state.members.filter((m) => m.id !== id);
    saveMembers();
    renderTable();
    renderCharts();
    showToast('Record deleted.');
  }

  function clearAllMembers() {
    if (!state.members.length) return;
    if (!confirm('Remove all saved member records? This cannot be undone.')) return;
    state.members = [];
    saveMembers();
    renderTable();
    renderCharts();
    showToast('All records cleared.');
  }

  function getFilteredSortedMembers() {
    const term = state.search.trim().toLowerCase();
    let list = state.members.slice();

    if (term) {
      list = list.filter((m) => m.name.toLowerCase().includes(term));
    }

    const { key, dir } = state.sort;
    list.sort((a, b) => {
      let av = a[key];
      let bv = b[key];
      if (key === 'date') {
        av = new Date(av).getTime();
        bv = new Date(bv).getTime();
      } else if (typeof av === 'string') {
        av = av.toLowerCase();
        bv = bv.toLowerCase();
      }
      if (av < bv) return dir === 'asc' ? -1 : 1;
      if (av > bv) return dir === 'asc' ? 1 : -1;
      return 0;
    });

    return list;
  }

  function renderTable() {
    const tbody = $('#membersTableBody');
    const list = getFilteredSortedMembers();

    if (!list.length) {
      const message = state.members.length
        ? 'No members match your search.'
        : 'No members recorded yet. Run an assessment above to add the first record.';
      tbody.innerHTML = `<tr class="empty-row"><td colspan="9">${message}</td></tr>`;
      updateSortArrows();
      return;
    }

    tbody.innerHTML = list.map((m) => {
      const date = new Date(m.date);
      return `
        <tr>
          <td>${escapeHtml(m.name)}</td>
          <td>${m.age}</td>
          <td>${capitalize(m.gender)}</td>
          <td>${m.height} cm</td>
          <td>${m.weight} kg</td>
          <td><strong>${m.bmi.toFixed(1)}</strong></td>
          <td><span class="badge badge--${m.category}">${CATEGORY_LABELS[m.category]}</span></td>
          <td>${formatDate(date)}</td>
          <td>
            <button class="row-delete" data-id="${m.id}" aria-label="Delete ${escapeHtml(m.name)}'s record" title="Delete record">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>
            </button>
          </td>
        </tr>`;
    }).join('');

    $$('.row-delete', tbody).forEach((btn) => {
      btn.addEventListener('click', () => deleteMember(btn.dataset.id));
    });

    updateSortArrows();
  }

  function updateSortArrows() {
    $$('#membersTable th[data-sort]').forEach((th) => {
      const arrow = $('.sort-arrow', th);
      if (th.dataset.sort === state.sort.key) {
        arrow.textContent = state.sort.dir === 'asc' ? '\u25B2' : '\u25BC';
      } else {
        arrow.textContent = '';
      }
    });
  }

  function capitalize(str) {
    return str.charAt(0).toUpperCase() + str.slice(1);
  }

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  function exportCsv() {
    const list = getFilteredSortedMembers();
    if (!list.length) {
      showToast('No records to export.', true);
      return;
    }
    const headers = ['Name', 'Age', 'Gender', 'Height (cm)', 'Weight (kg)', 'BMI', 'Category', 'Date'];
    const rows = list.map((m) => [
      m.name, m.age, capitalize(m.gender), m.height, m.weight, m.bmi.toFixed(1),
      CATEGORY_LABELS[m.category], formatDate(new Date(m.date))
    ]);

    const csv = [headers, ...rows]
      .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\r\n');

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `fitmetrics-members-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('CSV export ready.');
  }

  /* ------------------------------------------------------------------
   * 10. Charts
   * ---------------------------------------------------------------- */

  function chartTextColor() {
    return getComputedStyle(document.body).getPropertyValue('--text-secondary').trim() || '#9aa0b5';
  }

  function chartGridColor() {
    return getComputedStyle(document.body).getPropertyValue('--glass-border').trim() || 'rgba(255,255,255,0.08)';
  }

  function destroyCharts() {
    Object.values(state.charts).forEach((c) => c && c.destroy());
    state.charts = {};
  }

  function renderCharts() {
    if (typeof Chart === 'undefined') return;
    destroyCharts();

    const sorted = state.members.slice().sort((a, b) => new Date(a.date) - new Date(b.date));
    const labels = sorted.map((m) => `${formatDate(new Date(m.date))} \u2014 ${m.name}`);
    const bmiData = sorted.map((m) => m.bmi);
    const weightData = sorted.map((m) => m.weight);

    const textColor = chartTextColor();
    const gridColor = chartGridColor();

    Chart.defaults.color = textColor;
    Chart.defaults.font.family = "'Inter', sans-serif";

    const commonScales = {
      x: { grid: { color: gridColor }, ticks: { color: textColor, maxRotation: 0, autoSkip: true } },
      y: { grid: { color: gridColor }, ticks: { color: textColor } }
    };

    // BMI trend
    state.charts.bmi = new Chart($('#bmiTrendChart'), {
      type: 'line',
      data: {
        labels,
        datasets: [{
          label: 'BMI',
          data: bmiData,
          borderColor: '#0A84FF',
          backgroundColor: 'rgba(10,132,255,0.18)',
          tension: 0.35,
          fill: true,
          pointRadius: 3,
          pointBackgroundColor: '#0A84FF'
        }]
      },
      options: {
        responsive: true,
        animation: { duration: 900, easing: 'easeOutCubic' },
        plugins: { legend: { display: false } },
        scales: commonScales
      }
    });

    // Weight trend
    state.charts.weight = new Chart($('#weightTrendChart'), {
      type: 'line',
      data: {
        labels,
        datasets: [{
          label: 'Weight (kg)',
          data: weightData,
          borderColor: '#30D158',
          backgroundColor: 'rgba(48,209,88,0.18)',
          tension: 0.35,
          fill: true,
          pointRadius: 3,
          pointBackgroundColor: '#30D158'
        }]
      },
      options: {
        responsive: true,
        animation: { duration: 900, easing: 'easeOutCubic' },
        plugins: { legend: { display: false } },
        scales: commonScales
      }
    });

    // Category distribution
    const counts = { underweight: 0, healthy: 0, overweight: 0, obese: 0 };
    state.members.forEach((m) => { counts[m.category] = (counts[m.category] || 0) + 1; });

    state.charts.category = new Chart($('#categoryChart'), {
      type: 'doughnut',
      data: {
        labels: Object.keys(counts).map((k) => CATEGORY_LABELS[k]),
        datasets: [{
          data: Object.values(counts),
          backgroundColor: Object.keys(counts).map((k) => CATEGORY_COLORS[k]),
          borderWidth: 0,
          hoverOffset: 8
        }]
      },
      options: {
        responsive: true,
        animation: { duration: 900, easing: 'easeOutCubic' },
        plugins: {
          legend: { position: 'bottom', labels: { color: textColor, padding: 16, usePointStyle: true } }
        },
        cutout: '62%'
      }
    });
  }

  /* ------------------------------------------------------------------
   * 11. Report generation (print / PDF)
   * ---------------------------------------------------------------- */

  function populateReportSheet(assessment, targets) {
    $('#reportDate').textContent = `${formatDate(new Date())} \u00B7 ${formatTime(new Date())}`;
    $('#rName').textContent = assessment.name;
    $('#rAge').textContent = assessment.age;
    $('#rGender').textContent = capitalize(assessment.gender);
    $('#rHeight').textContent = `${assessment.height} cm`;
    $('#rWeight').textContent = `${assessment.weight} kg`;

    $('#rBmi').textContent = assessment.bmi.toFixed(1);
    $('#rCategory').textContent = CATEGORY_LABELS[assessment.category];
    $('#rScore').textContent = `${assessment.score} / 100`;

    const recList = $('#rRecommendations');
    recList.innerHTML = '';
    RECOMMENDATIONS[assessment.category].forEach((rec) => {
      rec.items.forEach((item) => {
        const li = document.createElement('li');
        li.textContent = `${rec.title}: ${item}`;
        recList.appendChild(li);
      });
    });

    $('#rWater').textContent = targets.water;
    $('#rProtein').textContent = targets.protein;
    $('#rCalories').textContent = targets.calories;
    $('#rActivity').textContent = targets.activity;
  }

  function ensureAssessment() {
    if (!state.current) {
      showToast('Run an assessment first.', true);
      return false;
    }
    return true;
  }

  function handlePrint() {
    if (!ensureAssessment()) return;
    populateReportSheet(state.current, calcDailyTargets(state.current));
    window.print();
  }

  async function handleDownloadPdf() {
    if (!ensureAssessment()) return;
    const btn = $('#downloadPdfBtn');
    const originalContent = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = '<span class="is-loading-spinner"></span><span>Preparing\u2026</span>';

    try {
      populateReportSheet(state.current, calcDailyTargets(state.current));
      const sheet = $('#reportSheet');

      // Temporarily bring on-screen for accurate rendering, off the visible viewport
      sheet.style.left = '0';
      sheet.style.top = '0';
      sheet.style.zIndex = '-1';
      sheet.style.opacity = '1';

      const canvas = await html2canvas(sheet, {
        backgroundColor: '#0c0c12',
        scale: 2,
        useCORS: true
      });

      sheet.style.left = '-9999px';
      sheet.style.zIndex = '';

      const imgData = canvas.toDataURL('image/png');
      const { jsPDF } = window.jspdf;
      const pdf = new jsPDF('p', 'mm', 'a4');
      const pageWidth = pdf.internal.pageSize.getWidth();
      const pageHeight = pdf.internal.pageSize.getHeight();
      const imgWidth = pageWidth;
      const imgHeight = (canvas.height * imgWidth) / canvas.width;

      let heightLeft = imgHeight;
      let position = 0;

      pdf.addImage(imgData, 'PNG', 0, position, imgWidth, imgHeight);
      heightLeft -= pageHeight;

      while (heightLeft > 0) {
        position = heightLeft - imgHeight;
        pdf.addPage();
        pdf.addImage(imgData, 'PNG', 0, position, imgWidth, imgHeight);
        heightLeft -= pageHeight;
      }

      const filename = `FitMetrics-Report-${state.current.name.replace(/\s+/g, '_')}-${new Date().toISOString().slice(0, 10)}.pdf`;
      pdf.save(filename);
      showToast('PDF report downloaded.');
    } catch (err) {
      console.error(err);
      showToast('Could not generate PDF.', true);
    } finally {
      btn.disabled = false;
      btn.innerHTML = originalContent;
    }
  }

  /* ------------------------------------------------------------------
   * 12. Reveal-on-scroll + init
   * ---------------------------------------------------------------- */

  function initReveal() {
    const items = $$('.reveal');
    if (!('IntersectionObserver' in window)) {
      items.forEach((el) => el.classList.add('is-visible'));
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });
    items.forEach((el) => observer.observe(el));
  }

  function handleSubmit(event) {
    event.preventDefault();
    if (!validateForm()) {
      showToast('Please fix the highlighted fields.', true);
      return;
    }

    const btn = $('#calcBtn');
    const originalContent = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = '<span class="is-loading-spinner"></span><span>Calculating\u2026</span>';

    const name = $('#fullName').value.trim();
    const age = Number($('#age').value);
    const gender = $('#gender').value;
    const height = Number($('#height').value);
    const weight = Number($('#weight').value);

    const bmi = computeBmi(weight, height);
    const category = categorize(bmi);
    const score = fitnessScore(bmi);

    const assessment = { name, age, gender, height, weight, bmi, category, score };
    state.current = assessment;

    // Simulate a brief processing delay for a premium "calculating" feel
    setTimeout(() => {
      renderGauge(bmi, category);
      updateDashboard(assessment);
      renderRecommendations(category);
      renderTargets(calcDailyTargets(assessment));
      addMember(assessment);
      setGreeting(name);

      btn.disabled = false;
      btn.innerHTML = originalContent;
      showToast(`Assessment saved for ${name.split(' ')[0]}.`);

      // Smoothly bring the dashboard into view
      $('#dashboard-section').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 550);
  }

  function handleReset() {
    Object.keys(FIELDS).forEach((name) => {
      $(`#err-${name}`).textContent = '';
      $(`#${name}`).removeAttribute('aria-invalid');
    });
    setTimeout(updateLivePreview, 0);
  }

  function bindEvents() {
    $('#bmiForm').addEventListener('submit', handleSubmit);
    $('#resetBtn').addEventListener('click', handleReset);

    Object.keys(FIELDS).forEach((name) => {
      const el = $(`#${name}`);
      el.addEventListener('blur', () => validateField(name));
      el.addEventListener('input', () => {
        if (el.getAttribute('aria-invalid') === 'true') validateField(name);
        if (name === 'height' || name === 'weight') updateLivePreview();
      });
    });

    $('#memberSearch').addEventListener('input', (e) => {
      state.search = e.target.value;
      renderTable();
    });

    $$('#membersTable th[data-sort]').forEach((th) => {
      const onSort = () => {
        const key = th.dataset.sort;
        if (state.sort.key === key) {
          state.sort.dir = state.sort.dir === 'asc' ? 'desc' : 'asc';
        } else {
          state.sort.key = key;
          state.sort.dir = 'asc';
        }
        renderTable();
      };
      th.addEventListener('click', onSort);
      th.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSort(); }
      });
    });

    $('#exportCsvBtn').addEventListener('click', exportCsv);
    $('#clearAllBtn').addEventListener('click', clearAllMembers);

    $('#printReportBtn').addEventListener('click', handlePrint);
    $('#downloadPdfBtn').addEventListener('click', handleDownloadPdf);
  }

  function init() {
    initTheme();
    tickClock();
    setInterval(tickClock, 1000);
    setGreeting(null);
    setQuoteOfDay();

    loadMembers();
    state.sort = { key: 'date', dir: 'desc' };
    renderTable();

    resetGauge();
    bindEvents();
    initReveal();

    // Defer chart rendering slightly so canvas elements have their final size
    requestAnimationFrame(() => renderCharts());
  }

  document.addEventListener('DOMContentLoaded', init);
})();
