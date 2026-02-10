const state = {
  token: localStorage.getItem('token') || '',
  role: localStorage.getItem('role') || '',
  user: null,
  test: null,
  currentIndex: 0,
  answers: {},
  timerHandle: null,
  config: null,
  allQuestions: []
};

const page = document.body.dataset.page;
const $ = (id) => document.getElementById(id);

function initCommon() {
  const y = $('year');
  if (y) y.textContent = new Date().getFullYear();
  const logout = $('logout-link');
  if (logout) {
    logout.addEventListener('click', (e) => {
      e.preventDefault();
      localStorage.clear();
      window.location.href = '/login.html';
    });
  }
}

function showToast(msg) {
  const t = $('toast');
  if (!t) return;
  t.textContent = msg;
  t.classList.remove('hidden');
  setTimeout(() => t.classList.add('hidden'), 2800);
}

async function api(path, options = {}) {
  const res = await fetch(path, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(state.token ? { Authorization: `Bearer ${state.token}` } : {}),
      ...(options.headers || {})
    }
  });
  const isCsv = res.headers.get('content-type')?.includes('text/csv');
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Request failed');
  }
  return isCsv ? res.text() : res.json();
}

function ensureAuth(requiredRole) {
  if (!state.token) {
    window.location.href = '/login.html';
    return false;
  }
  if (requiredRole && state.role !== requiredRole) {
    window.location.href = state.role === 'admin' ? '/admin.html' : '/student.html';
    return false;
  }
  return true;
}

async function toDataUrl(file) {
  if (!file || file.size === 0) return '';
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function initSignupPage() {
  const form = $('signup-form');
  if (!form) return;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    try {
      await api('/api/signup', {
        method: 'POST',
        body: JSON.stringify({
          name: fd.get('name'),
          fatherName: fd.get('fatherName'),
          email: fd.get('email'),
          password: fd.get('password'),
          pictureDataUrl: await toDataUrl(fd.get('picture'))
        })
      });
      showToast('Signup completed. Redirecting to login.');
      setTimeout(() => (window.location.href = '/login.html'), 900);
    } catch (err) {
      showToast(err.message);
    }
  });
}

function initLoginPage() {
  const form = $('login-form');
  if (!form) return;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    try {
      const data = await api('/api/login', {
        method: 'POST',
        body: JSON.stringify({ email: fd.get('email'), password: fd.get('password') })
      });
      localStorage.setItem('token', data.token);
      localStorage.setItem('role', data.role);
      window.location.href = data.role === 'admin' ? '/admin.html' : '/student.html';
    } catch (err) {
      showToast(err.message);
    }
  });
}

async function initStudentPage() {
  if (!ensureAuth('student')) return;
  try {
    state.user = await api('/api/me');
    state.config = await api('/api/test-config');
    $('welcome').textContent = `Welcome, ${state.user.name}`;
    renderHistory(await api('/api/student/results'));
  } catch {
    localStorage.clear();
    return (window.location.href = '/login.html');
  }

  $('open-instruction').addEventListener('click', () => {
    $('instruction-page').classList.remove('hidden');
    const c = state.config;
    $('instruction-list').innerHTML = `
      <li>You have ${c.durationMinutes} minutes to answer ${Math.min(c.totalQuestions, 999)} questions.</li>
      <li>One question will appear at a time.</li>
      <li>You cannot go back to previous questions.</li>
      <li>Click Start Test to begin.</li>
      <li>Pass percentage: ${c.passPercentage}%.</li>`;
  });

  $('start-test').addEventListener('click', startTest);
  $('next-btn').addEventListener('click', nextQuestion);
}

async function startTest() {
  try {
    const data = await api('/api/test/start');
    state.test = data;
    state.currentIndex = 0;
    state.answers = {};
    state.allQuestions = data.questions;
    $('instruction-page').classList.add('hidden');
    $('dashboard').classList.add('hidden');
    $('result-page').classList.add('hidden');
    $('test-page').classList.remove('hidden');
    renderQuestion();
    runTimer();
  } catch (err) {
    showToast(err.message);
  }
}

function renderQuestion() {
  const q = state.allQuestions[state.currentIndex];
  if (!q) return submitTest();
  $('progress').textContent = `Question ${state.currentIndex + 1} / ${state.allQuestions.length}`;
  $('question-box').innerHTML = `<h3>${q.question}</h3>` + q.options.map((opt, i) =>
    `<label class="option"><input type="radio" name="mcq" value="${i}" /> ${String.fromCharCode(65 + i)}. ${opt}</label>`
  ).join('');
}

function nextQuestion() {
  const selected = document.querySelector('input[name="mcq"]:checked');
  const q = state.allQuestions[state.currentIndex];
  if (selected) state.answers[q.id] = Number(selected.value);
  state.currentIndex += 1;
  if (state.currentIndex >= state.allQuestions.length) return submitTest();
  renderQuestion();
}

function runTimer() {
  clearInterval(state.timerHandle);
  state.timerHandle = setInterval(() => {
    const end = state.test.startedAt + state.test.durationMinutes * 60000;
    const diff = end - Date.now();
    if (diff <= 0) {
      $('timer').textContent = '00:00';
      clearInterval(state.timerHandle);
      submitTest(true);
      return;
    }
    const mins = String(Math.floor(diff / 60000)).padStart(2, '0');
    const secs = String(Math.floor((diff % 60000) / 1000)).padStart(2, '0');
    $('timer').textContent = `${mins}:${secs}`;
  }, 250);
}

async function submitTest(auto = false) {
  clearInterval(state.timerHandle);
  $('test-page').classList.add('hidden');
  try {
    const response = await api('/api/test/submit', {
      method: 'POST',
      body: JSON.stringify({ testId: state.test.testId, answers: state.answers })
    });
    renderResult(response.student, response.result, auto);
    renderHistory(await api('/api/student/results'));
  } catch (err) {
    showToast(err.message);
  }
}

function renderResult(student, result, auto = false) {
  const isPass = result.status === 'Pass';
  $('result-page').classList.remove('hidden');
  $('dashboard').classList.remove('hidden');
  $('result-page').innerHTML = `
    <h3>Test Result ${auto ? '(Auto-Submitted)' : ''}</h3>
    <p><strong>Student:</strong> ${student.name}</p>
    <p><strong>Total Questions Attempted:</strong> ${result.attempted} / ${result.totalQuestions}</p>
    <p><strong>Correct Answers:</strong> ${result.correct}</p>
    <p><strong>Percentage:</strong> ${result.percentage}%</p>
    <p><strong>Status:</strong> ${result.status}</p>
    <div class="${isPass ? 'pass-banner' : 'fail-banner'}">
      ${isPass ? `🎉 Congratulations! You passed with ${result.percentage}%` : 'Keep practicing! You can try again and improve your score.'}
    </div>
    ${isPass ? '<button id="download-cert">Download Certificate</button>' : ''}
  `;
  if (isPass) $('download-cert').addEventListener('click', () => downloadCertificate(student, result));
}

function downloadCertificate(student, result) {
  const win = window.open('', '_blank');
  win.document.write(`
    <html><head><title>Certificate</title><style>
    body{font-family:Arial;padding:40px;border:16px solid #1d4ed8;}
    .center{text-align:center}.small{font-size:13px;color:#334155}
    img{width:110px;height:110px;object-fit:cover;border-radius:8px;border:1px solid #94a3b8}
    </style></head><body>
      <div class="center">
      <h1>Certificate of Achievement</h1>
      <p>This certifies that</p>
      <h2>${student.name}</h2>
      ${student.pictureDataUrl ? `<img src="${student.pictureDataUrl}" alt="student photo" />` : ''}
      <p>Father's Name: <strong>${student.fatherName}</strong></p>
      <p>Course Name: <strong>${result.courseName}</strong></p>
      <p>Percentage Scored: <strong>${result.percentage}%</strong></p>
      <p>Date of Completion: <strong>${result.date}</strong></p>
      <br/><br/>
      <p>______________________________</p>
      <p class="small">Authorized Signature</p>
      <p class="small">Threshold Collegiate</p>
      </div>
      <script>window.print();</script>
    </body></html>
  `);
  win.document.close();
}

function renderHistory(rows) {
  const box = $('history-list');
  if (!box) return;
  box.innerHTML = rows.length
    ? rows.map((r) => `<div class="table-row">${r.date} | Correct ${r.correct}/${r.totalQuestions} | ${r.percentage}% | ${r.status}</div>`).join('')
    : '<p>No attempts yet.</p>';
}

async function initAdminPage() {
  if (!ensureAuth('admin')) return;
  try {
    await api('/api/me');
    const [questions, results, config] = await Promise.all([
      api('/api/admin/questions'),
      api('/api/admin/results'),
      api('/api/test-config')
    ]);
    renderQuestions(questions);
    renderResults(results);
    fillConfig(config);
  } catch {
    localStorage.clear();
    return (window.location.href = '/login.html');
  }

  $('config-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = Object.fromEntries(new FormData(e.target).entries());
    try {
      await api('/api/admin/config', { method: 'PUT', body: JSON.stringify(payload) });
      showToast('Test structure updated.');
    } catch (err) { showToast(err.message); }
  });

  $('question-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await api('/api/admin/questions', {
        method: 'POST',
        body: JSON.stringify({ question: fd.get('question'), options: [fd.get('a'), fd.get('b'), fd.get('c'), fd.get('d')], answerIndex: Number(fd.get('answerIndex')) })
      });
      e.target.reset();
      renderQuestions(await api('/api/admin/questions'));
      showToast('MCQ uploaded');
    } catch (err) { showToast(err.message); }
  });

  $('download-csv').addEventListener('click', async () => {
    try {
      const csv = await api('/api/admin/results.csv');
      const blob = new Blob([csv], { type: 'text/csv' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'results.csv';
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (err) { showToast(err.message); }
  });
}

function fillConfig(c) {
  const f = $('config-form');
  if (!f) return;
  f.durationMinutes.value = c.durationMinutes;
  f.totalQuestions.value = c.totalQuestions;
  f.passPercentage.value = c.passPercentage;
  f.marksPerQuestion.value = c.marksPerQuestion;
  f.courseName.value = c.courseName;
}

function renderQuestions(questions) {
  const list = $('question-list');
  list.innerHTML = questions.map((q) => `
    <div class="table-row">
      <strong>${q.question}</strong>
      <div>${q.options.map((o, i) => `<div>${String.fromCharCode(65 + i)}. ${o} ${q.answerIndex === i ? '✅' : ''}</div>`).join('')}</div>
      <small>Created: ${q.createdAt ? new Date(q.createdAt).toLocaleString() : '-'}</small>
      <div class="row-actions">
        <button data-act="edit" data-id="${q.id}">Edit</button>
        <button data-act="delete" data-id="${q.id}">Delete</button>
      </div>
    </div>`).join('');

  [...list.querySelectorAll('button')].forEach((btn) => {
    btn.onclick = async () => {
      const id = btn.dataset.id;
      if (btn.dataset.act === 'delete') {
        await api(`/api/admin/questions/${id}`, { method: 'DELETE' });
        showToast('Deleted');
      } else {
        const text = prompt('Updated question text:');
        if (text) await api(`/api/admin/questions/${id}`, { method: 'PUT', body: JSON.stringify({ question: text }) });
        showToast('Updated');
      }
      renderQuestions(await api('/api/admin/questions'));
    };
  });
}

function renderResults(rows) {
  $('results-list').innerHTML = rows.length
    ? rows.map((r) => `<div class="table-row">${r.studentName} | ${r.fatherName} | ${r.attempted} attempted | ${r.correct} correct | ${r.percentage}% | ${r.status} | ${r.date}</div>`).join('')
    : '<p>No completed tests yet.</p>';
}

initCommon();
if (page === 'signup') initSignupPage();
if (page === 'login') initLoginPage();
if (page === 'student') initStudentPage();
if (page === 'admin') initAdminPage();
