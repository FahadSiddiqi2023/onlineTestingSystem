const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

const defaultDb = {
  users: [],
  tests: [],
  questions: [
    { id: 'q1', question: 'What does HTML stand for?', options: ['Hyper Text Markup Language', 'Home Tool Markup Language', 'Hyperlinks and Text Markup Language', 'Hyper Transfer Markup Language'], answerIndex: 0, createdAt: Date.now() },
    { id: 'q2', question: 'Which CSS property controls text size?', options: ['font-style', 'text-size', 'font-size', 'text-style'], answerIndex: 2, createdAt: Date.now() },
    { id: 'q3', question: 'Which JavaScript keyword declares a block-scoped variable?', options: ['var', 'let', 'const', 'Both let and const'], answerIndex: 3, createdAt: Date.now() },
    { id: 'q4', question: 'Which HTTP method is typically used to fetch data?', options: ['POST', 'GET', 'PUT', 'PATCH'], answerIndex: 1, createdAt: Date.now() },
    { id: 'q5', question: 'What does SQL stand for?', options: ['Structured Question Language', 'Simple Query Logic', 'Structured Query Language', 'System Query Language'], answerIndex: 2, createdAt: Date.now() }
  ],
  config: {
    durationMinutes: 60,
    totalQuestions: 50,
    passPercentage: 40,
    marksPerQuestion: 1,
    courseName: 'MCQs Certification Test'
  }
};
if (!fs.existsSync(DB_FILE)) fs.writeFileSync(DB_FILE, JSON.stringify(defaultDb, null, 2));

const sessions = {};

const readDb = () => JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
const writeDb = (db) => fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
const sendJson = (res, status, payload) => {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(payload));
};

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.pbkdf2Sync(password, salt, 10000, 64, 'sha512').toString('hex');
  return `${salt}:${hash}`;
}
function verifyPassword(password, saltedHash) {
  const [salt, hash] = saltedHash.split(':');
  const test = crypto.pbkdf2Sync(password, salt, 10000, 64, 'sha512').toString('hex');
  return crypto.timingSafeEqual(Buffer.from(hash), Buffer.from(test));
}

function parseBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => (data += chunk));
    req.on('end', () => {
      if (!data) return resolve({});
      try { resolve(JSON.parse(data)); } catch { reject(new Error('Invalid JSON payload.')); }
    });
    req.on('error', reject);
  });
}

function authUser(req) {
  const token = req.headers.authorization?.replace('Bearer ', '');
  return sessions[token] || null;
}

function createSession(user) {
  const token = crypto.randomBytes(24).toString('hex');
  sessions[token] = { id: user.id, name: user.name, role: user.role };
  return token;
}

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function mapResult(db, test) {
  const u = db.users.find((user) => user.id === test.userId) || {};
  return {
    studentName: u.name || 'Unknown',
    fatherName: u.fatherName || '-',
    attempted: test.attempted || 0,
    totalQuestions: test.totalQuestions || 0,
    correct: test.correct || 0,
    percentage: test.percentage || 0,
    status: test.status || 'Pending',
    date: new Date(test.submittedAt).toLocaleString(),
    submittedAt: test.submittedAt
  };
}

function routeApi(req, res) {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const pathname = url.pathname;

  if (req.method === 'POST' && pathname === '/api/signup') {
    return parseBody(req).then((body) => {
      const { name, fatherName, email, password, pictureDataUrl } = body;
      if (!name || !fatherName || !email || !password) return sendJson(res, 400, { error: 'Missing required fields.' });
      const db = readDb();
      if (db.users.find((u) => u.email.toLowerCase() === String(email).toLowerCase())) return sendJson(res, 400, { error: 'Email already exists.' });
      db.users.push({
        id: crypto.randomUUID(),
        name,
        fatherName,
        email,
        passwordHash: hashPassword(password),
        pictureDataUrl: pictureDataUrl || '',
        role: 'student',
        createdAt: Date.now()
      });
      writeDb(db);
      return sendJson(res, 201, { message: 'Signup successful.' });
    }).catch((err) => sendJson(res, 400, { error: err.message }));
  }

  if (req.method === 'POST' && pathname === '/api/login') {
    return parseBody(req).then((body) => {
      const { email, password } = body;
      const db = readDb();
      let user;
      if (email === 'admin@mcq.local') {
        if (password !== 'admin123') return sendJson(res, 401, { error: 'Invalid credentials.' });
        user = { id: 'admin-1', name: 'Admin', role: 'admin' };
      } else {
        user = db.users.find((u) => u.email.toLowerCase() === String(email).toLowerCase());
        if (!user || !verifyPassword(password || '', user.passwordHash)) return sendJson(res, 401, { error: 'Invalid credentials.' });
      }
      return sendJson(res, 200, { token: createSession(user), role: user.role, name: user.name });
    }).catch((err) => sendJson(res, 400, { error: err.message }));
  }

  if (req.method === 'GET' && pathname === '/api/me') {
    const session = authUser(req);
    if (!session) return sendJson(res, 401, { error: 'Unauthorized.' });
    const db = readDb();
    const user = db.users.find((u) => u.id === session.id);
    return sendJson(res, 200, { ...session, fatherName: user?.fatherName || '' });
  }

  if (req.method === 'GET' && pathname === '/api/test-config') {
    if (!authUser(req)) return sendJson(res, 401, { error: 'Unauthorized.' });
    return sendJson(res, 200, readDb().config);
  }

  if (req.method === 'GET' && pathname === '/api/test/start') {
    const session = authUser(req);
    if (!session || session.role !== 'student') return sendJson(res, 401, { error: 'Unauthorized.' });
    const db = readDb();
    const selected = shuffle(db.questions).slice(0, Math.min(db.config.totalQuestions, db.questions.length));
    const test = {
      id: crypto.randomUUID(),
      userId: session.id,
      questionIds: selected.map((q) => q.id),
      answers: {},
      startedAt: Date.now(),
      submittedAt: null,
      attempted: 0,
      correct: 0,
      percentage: 0,
      status: 'Pending',
      totalQuestions: selected.length
    };
    db.tests.push(test);
    writeDb(db);
    return sendJson(res, 200, {
      testId: test.id,
      startedAt: test.startedAt,
      durationMinutes: db.config.durationMinutes,
      questions: selected.map((q) => ({ id: q.id, question: q.question, options: q.options }))
    });
  }

  if (req.method === 'POST' && pathname === '/api/test/submit') {
    const session = authUser(req);
    if (!session || session.role !== 'student') return sendJson(res, 401, { error: 'Unauthorized.' });
    return parseBody(req).then((body) => {
      const db = readDb();
      const test = db.tests.find((t) => t.id === body.testId && t.userId === session.id);
      if (!test) return sendJson(res, 404, { error: 'Test not found.' });
      if (test.submittedAt) return sendJson(res, 200, { message: 'Already submitted.', result: test });

      const qs = db.questions.filter((q) => test.questionIds.includes(q.id));
      const answers = body.answers || {};
      let attempted = 0;
      let correct = 0;
      qs.forEach((q) => {
        const selected = answers[q.id];
        if (selected === 0 || selected) {
          attempted += 1;
          if (Number(selected) === q.answerIndex) correct += 1;
        }
      });

      test.answers = answers;
      test.attempted = attempted;
      test.correct = correct;
      test.percentage = Number(((correct / (qs.length || 1)) * 100).toFixed(2));
      test.status = test.percentage >= db.config.passPercentage ? 'Pass' : 'Fail';
      test.submittedAt = Date.now();
      writeDb(db);

      const user = db.users.find((u) => u.id === session.id);
      return sendJson(res, 200, {
        student: { name: user.name, fatherName: user.fatherName, pictureDataUrl: user.pictureDataUrl || '' },
        result: {
          totalQuestions: qs.length,
          attempted: test.attempted,
          correct: test.correct,
          percentage: test.percentage,
          status: test.status,
          courseName: db.config.courseName,
          date: new Date(test.submittedAt).toLocaleDateString()
        }
      });
    }).catch((err) => sendJson(res, 400, { error: err.message }));
  }

  if (req.method === 'GET' && pathname === '/api/student/results') {
    const session = authUser(req);
    if (!session || session.role !== 'student') return sendJson(res, 401, { error: 'Unauthorized.' });
    const db = readDb();
    const rows = db.tests
      .filter((t) => t.userId === session.id && t.submittedAt)
      .sort((a, b) => b.submittedAt - a.submittedAt)
      .map((t) => ({
        correct: t.correct,
        attempted: t.attempted,
        totalQuestions: t.totalQuestions,
        percentage: t.percentage,
        status: t.status,
        date: new Date(t.submittedAt).toLocaleString()
      }));
    return sendJson(res, 200, rows);
  }

  if (req.method === 'GET' && pathname === '/api/admin/questions') {
    const session = authUser(req);
    if (!session || session.role !== 'admin') return sendJson(res, 401, { error: 'Unauthorized.' });
    return sendJson(res, 200, readDb().questions);
  }

  if (req.method === 'POST' && pathname === '/api/admin/questions') {
    const session = authUser(req);
    if (!session || session.role !== 'admin') return sendJson(res, 401, { error: 'Unauthorized.' });
    return parseBody(req).then((body) => {
      if (!body.question || !Array.isArray(body.options) || body.options.length !== 4) return sendJson(res, 400, { error: 'Need question and 4 options.' });
      const db = readDb();
      db.questions.push({
        id: crypto.randomUUID(),
        question: body.question,
        options: body.options,
        answerIndex: Number(body.answerIndex) || 0,
        createdAt: Date.now(),
        updatedAt: Date.now()
      });
      writeDb(db);
      return sendJson(res, 201, { message: 'Question added.' });
    }).catch((err) => sendJson(res, 400, { error: err.message }));
  }

  if (req.method === 'PUT' && pathname.startsWith('/api/admin/questions/')) {
    const session = authUser(req);
    if (!session || session.role !== 'admin') return sendJson(res, 401, { error: 'Unauthorized.' });
    const id = pathname.split('/').pop();
    return parseBody(req).then((body) => {
      const db = readDb();
      const q = db.questions.find((x) => x.id === id);
      if (!q) return sendJson(res, 404, { error: 'Question not found.' });
      q.question = body.question || q.question;
      q.options = Array.isArray(body.options) && body.options.length === 4 ? body.options : q.options;
      if (body.answerIndex !== undefined) q.answerIndex = Number(body.answerIndex);
      q.updatedAt = Date.now();
      writeDb(db);
      return sendJson(res, 200, { message: 'Updated.' });
    }).catch((err) => sendJson(res, 400, { error: err.message }));
  }

  if (req.method === 'DELETE' && pathname.startsWith('/api/admin/questions/')) {
    const session = authUser(req);
    if (!session || session.role !== 'admin') return sendJson(res, 401, { error: 'Unauthorized.' });
    const id = pathname.split('/').pop();
    const db = readDb();
    db.questions = db.questions.filter((q) => q.id !== id);
    writeDb(db);
    return sendJson(res, 200, { message: 'Deleted.' });
  }

  if (req.method === 'PUT' && pathname === '/api/admin/config') {
    const session = authUser(req);
    if (!session || session.role !== 'admin') return sendJson(res, 401, { error: 'Unauthorized.' });
    return parseBody(req).then((body) => {
      const db = readDb();
      db.config = {
        ...db.config,
        durationMinutes: Number(body.durationMinutes) || db.config.durationMinutes,
        totalQuestions: Number(body.totalQuestions) || db.config.totalQuestions,
        passPercentage: Number(body.passPercentage) || db.config.passPercentage,
        marksPerQuestion: Number(body.marksPerQuestion) || db.config.marksPerQuestion,
        courseName: body.courseName || db.config.courseName
      };
      writeDb(db);
      return sendJson(res, 200, { message: 'Configuration updated.', config: db.config });
    }).catch((err) => sendJson(res, 400, { error: err.message }));
  }

  if (req.method === 'GET' && pathname === '/api/admin/results') {
    const session = authUser(req);
    if (!session || session.role !== 'admin') return sendJson(res, 401, { error: 'Unauthorized.' });
    const db = readDb();
    const rows = db.tests.filter((t) => t.submittedAt).sort((a, b) => b.submittedAt - a.submittedAt).map((t) => mapResult(db, t));
    return sendJson(res, 200, rows);
  }

  if (req.method === 'GET' && pathname === '/api/admin/results.csv') {
    const session = authUser(req);
    if (!session || session.role !== 'admin') return sendJson(res, 401, { error: 'Unauthorized.' });
    const db = readDb();
    const header = ['Student Name', 'Father Name', 'Attempted', 'Total Questions', 'Correct', 'Percentage', 'Status', 'Date'];
    const lines = [header.join(',')];
    db.tests.filter((t) => t.submittedAt).forEach((t) => {
      const r = mapResult(db, t);
      lines.push([r.studentName, r.fatherName, r.attempted, r.totalQuestions, r.correct, r.percentage, r.status, new Date(r.submittedAt).toISOString()]
        .map((x) => `"${String(x).replaceAll('"', '""')}"`).join(','));
    });
    res.writeHead(200, { 'Content-Type': 'text/csv', 'Content-Disposition': 'attachment; filename="results.csv"' });
    return res.end(lines.join('\n'));
  }

  return sendJson(res, 404, { error: 'API route not found' });
}

const mimeTypes = {
  '.html': 'text/html',
  '.css': 'text/css',
  '.js': 'application/javascript',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml'
};

const server = http.createServer((req, res) => {
  if (req.url.startsWith('/api/')) return routeApi(req, res);

  const requested = req.url === '/' ? '/index.html' : req.url;
  const filePath = path.join(PUBLIC_DIR, requested);
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }

  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      return res.end('Not Found');
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': mimeTypes[ext] || 'application/octet-stream' });
    res.end(content);
  });
});

server.listen(PORT, () => {
  console.log(`MCQ testing system running on http://localhost:${PORT}`);
});
