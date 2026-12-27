import 'dotenv/config';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import express from 'express';
import session from 'express-session';
import multer from 'multer';
import { db } from './db.js';
import { hashPassword, passwordsMatch, verifyPassword } from './auth.js';
import { getCalendarView, isValidDate } from './services/calendar.js';
import { evaluateUrgency, summarizePersistentSymptoms } from './services/symptoms.js';
import { summarizeMeeting, transcribeAudio } from './services/huggingface.js';

const app = express();
const root = dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT) || 3000;
const sessionSecret = process.env.SESSION_SECRET || 'local-development-secret-change-me';

if (process.env.NODE_ENV === 'production' && !process.env.SESSION_SECRET) {
  throw new Error('SESSION_SECRET must be set in production.');
}

app.set('view engine', 'ejs');
app.set('views', join(root, '..', 'views'));
app.use(express.urlencoded({ extended: false, limit: '1mb' }));
app.use(express.json({ limit: '100kb' }));
app.use(session({
  secret: sessionSecret,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 1000 * 60 * 60 * 24 * 7
  }
}));
app.use((req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Referrer-Policy', 'same-origin');
  if (!req.session.csrfToken) req.session.csrfToken = crypto.randomBytes(24).toString('hex');
  res.locals.csrfToken = req.session.csrfToken;
  res.locals.currentUser = req.session.user || null;
  next();
});
app.use(express.static(join(root, '..', 'public')));

function requireCsrf(req, res, next) {
  const token = req.get('x-csrf-token') || req.body?._csrf;
  if (!token || token !== req.session.csrfToken) {
    return res.status(403).json({ error: 'Your session expired. Refresh the page and try again.' });
  }
  next();
}

function requireAuth(req, res, next) {
  if (!req.session.user) {
    if (req.get('accept')?.includes('application/json')) {
      return res.status(401).json({ error: 'Your session has expired. Sign in again, then retry.' });
    }
    return res.redirect('/login');
  }
  next();
}

function csrfFormGuard(req, res, next) {
  if (req.method === 'POST' && req.path !== '/meetings/transcribe') return requireCsrf(req, res, next);
  next();
}
app.use(csrfFormGuard);

function redirectSaved(res, section) {
  res.redirect(`/?saved=${encodeURIComponent(section)}#${section}`);
}

app.get('/calendar/day', requireAuth, (req, res) => {
  const date = String(req.query.date || '');
  if (!isValidDate(date)) return res.status(400).json({ error: 'Choose a valid calendar date.' });
  const userId = req.session.user.id;
  const appointments = db.prepare(`SELECT id, title, appointment_date, appointment_time
    FROM appointments WHERE user_id = ? AND appointment_date = ? ORDER BY appointment_time`).all(userId, date);
  const symptoms = db.prepare(`SELECT id, symptom, details, severity, symptom_date, urgent, urgent_reason, created_at
    FROM symptoms WHERE user_id = ? AND symptom_date = ? ORDER BY created_at`).all(userId, date);
  res.json({ date, appointments, symptoms });
});

app.get('/', (req, res) => {
  if (!req.session.user) return res.redirect('/login');
  const userId = req.session.user.id;
  const appointments = db.prepare('SELECT * FROM appointments WHERE user_id = ? ORDER BY appointment_date').all(userId);
  const symptoms = db.prepare('SELECT * FROM symptoms WHERE user_id = ? ORDER BY symptom_date DESC, id DESC LIMIT 200').all(userId);
  const todos = db.prepare('SELECT * FROM todos WHERE user_id = ? ORDER BY completed, due_date IS NULL, due_date, id DESC LIMIT 40').all(userId);
  const meetings = db.prepare('SELECT id, title, summary, created_at FROM meetings WHERE user_id = ? ORDER BY id DESC LIMIT 5').all(userId);
  const nextAppointment = appointments.find((item) => item.appointment_date >= new Date().toISOString().slice(0, 10));
  const nextAppointmentTime = nextAppointment?.appointment_time
    ? new Date(`1970-01-01T${nextAppointment.appointment_time}:00`).toLocaleTimeString('en', { hour: 'numeric', minute: '2-digit' })
    : '';
  const calendarView = getCalendarView(req.query.month);
  const symptomDates = db.prepare(`SELECT DISTINCT symptom_date FROM symptoms
    WHERE user_id = ? AND symptom_date BETWEEN ? AND ?`).all(
      userId,
      calendarView.calendar[0].date,
      calendarView.calendar.at(-1).date
    ).map((entry) => entry.symptom_date);

  res.render('dashboard', {
    appointments,
    symptomDates,
    ...calendarView,
    symptoms,
    symptomSummary: summarizePersistentSymptoms(symptoms),
    todos,
    meetings,
    nextAppointment,
    nextAppointmentTime,
    saved: req.query.saved || ''
  });
});

app.get('/login', (req, res) => {
  if (req.session.user) return res.redirect('/');
  res.render('auth', { mode: 'login', error: '' });
});

app.get('/register', (req, res) => {
  if (req.session.user) return res.redirect('/');
  res.render('auth', { mode: 'register', error: '' });
});

app.post('/register', async (req, res, next) => {
  const name = String(req.body.name || '').trim().slice(0, 80);
  const email = String(req.body.email || '').trim().toLowerCase().slice(0, 200);
  const password = String(req.body.password || '');
  const passwordConfirmation = String(req.body.password_confirmation || '');
  if (!passwordsMatch(password, passwordConfirmation)) {
    return res.status(400).render('auth', { mode: 'register', error: 'Passwords do not match.' });
  }
  if (!name || !email.includes('@') || password.length < 10) {
    return res.status(400).render('auth', { mode: 'register', error: 'Enter your name, a valid email, and a password with at least 10 characters.' });
  }
  try {
    const result = db.prepare('INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)')
      .run(name, email, await hashPassword(password));
    req.session.user = { id: Number(result.lastInsertRowid), name, email };
    res.redirect('/');
  } catch (error) {
    if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      return res.status(409).render('auth', { mode: 'register', error: 'An account with that email already exists.' });
    }
    next(error);
  }
});

app.post('/login', async (req, res, next) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  try {
    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (!user || !(await verifyPassword(password, user.password_hash))) {
      return res.status(401).render('auth', { mode: 'login', error: 'Email or password was not recognized.' });
    }
    req.session.regenerate((error) => {
      if (error) return next(error);
      req.session.user = { id: user.id, name: user.name, email: user.email };
      req.session.csrfToken = crypto.randomBytes(24).toString('hex');
      res.redirect('/');
    });
  } catch (error) {
    next(error);
  }
});

app.post('/logout', requireAuth, (req, res, next) => {
  req.session.destroy((error) => {
    if (error) return next(error);
    res.clearCookie('connect.sid');
    res.redirect('/login');
  });
});

app.post('/appointments', requireAuth, (req, res) => {
  const title = String(req.body.title || 'Doctor visit').trim().slice(0, 100) || 'Doctor visit';
  const date = String(req.body.appointment_date || '');
  const time = String(req.body.appointment_time || '');
  if (!isValidDate(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
    return res.status(400).send('Enter a valid appointment date and time.');
  }
  db.prepare('INSERT INTO appointments (user_id, title, appointment_date, appointment_time) VALUES (?, ?, ?, ?)')
    .run(req.session.user.id, title, date, time);
  redirectSaved(res, 'daily');
});

app.post('/appointments/:id/edit', requireAuth, (req, res) => {
  const appointmentId = Number(req.params.id);
  const title = String(req.body.title || '').trim().slice(0, 100);
  const date = String(req.body.appointment_date || '');
  const time = String(req.body.appointment_time || '');
  if (!Number.isInteger(appointmentId) || appointmentId < 1 || !title || !isValidDate(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
    return res.status(400).json({ error: 'Enter a visit name, valid date, and time.' });
  }
  const result = db.prepare(`UPDATE appointments SET title = ?, appointment_date = ?, appointment_time = ?
    WHERE id = ? AND user_id = ?`).run(title, date, time, appointmentId, req.session.user.id);
  if (!result.changes) return res.status(404).json({ error: 'Appointment not found.' });
  res.json({ updated: true });
});

app.post('/symptoms', requireAuth, (req, res) => {
  const symptom = String(req.body.symptom || '').trim().slice(0, 120);
  const details = String(req.body.details || '').trim().slice(0, 1000);
  const symptomDate = String(req.body.symptom_date || '');
  const severity = Number(req.body.severity);
  if (!symptom || !isValidDate(symptomDate) || !Number.isInteger(severity) || severity < 1 || severity > 10) {
    return res.status(400).send('Enter a symptom, date, and severity from 1 to 10.');
  }
  const urgency = evaluateUrgency(`${symptom}. ${details}`);
  db.prepare(`INSERT INTO symptoms (user_id, symptom, details, severity, symptom_date, urgent, urgent_reason)
    VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .run(req.session.user.id, symptom, details, severity, symptomDate, Number(urgency.urgent), urgency.reason);
  redirectSaved(res, 'daily');
});

app.post('/symptoms/:id/edit', requireAuth, (req, res) => {
  const symptomId = Number(req.params.id);
  const symptom = String(req.body.symptom || '').trim().slice(0, 120);
  const details = String(req.body.details || '').trim().slice(0, 1000);
  const symptomDate = String(req.body.symptom_date || '');
  const severity = Number(req.body.severity);
  if (!Number.isInteger(symptomId) || symptomId < 1 || !symptom || !isValidDate(symptomDate) || !Number.isInteger(severity) || severity < 1 || severity > 10) {
    return res.status(400).json({ error: 'Enter a symptom, valid date, and severity from 1 to 10.' });
  }
  const urgency = evaluateUrgency(`${symptom}. ${details}`);
  const result = db.prepare(`UPDATE symptoms SET symptom = ?, details = ?, severity = ?, symptom_date = ?, urgent = ?, urgent_reason = ?
    WHERE id = ? AND user_id = ?`).run(
      symptom, details, severity, symptomDate, Number(urgency.urgent), urgency.reason, symptomId, req.session.user.id
    );
  if (!result.changes) return res.status(404).json({ error: 'Symptom entry not found.' });
  res.json({ updated: true, urgent: urgency.urgent, urgentReason: urgency.reason });
});

app.post('/todos/:id/toggle', requireAuth, (req, res) => {
  db.prepare(`UPDATE todos SET completed = CASE completed WHEN 0 THEN 1 ELSE 0 END
    WHERE id = ? AND user_id = ?`).run(Number(req.params.id), req.session.user.id);
  redirectSaved(res, 'overview');
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, callback) => {
    const allowed = ['audio/mpeg', 'audio/mp4', 'audio/wav', 'audio/x-wav', 'audio/webm', 'audio/ogg', 'audio/flac', 'audio/x-m4a'];
    callback(allowed.includes(file.mimetype) ? null : new Error('Choose an MP3, WAV, M4A, OGG, or WebM audio file.'), allowed.includes(file.mimetype));
  }
});

app.post('/meetings/transcribe', requireAuth, upload.single('audio'), requireCsrf, async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Choose or record an audio file first.' });
  const title = String(req.body.title || 'Doctor visit').trim().slice(0, 100) || 'Doctor visit';
  try {
    const transcript = await transcribeAudio(req.file.buffer, undefined, req.file.mimetype);
    const { summary, instructions } = await summarizeMeeting(transcript);
    const saved = db.prepare(`INSERT INTO meetings (user_id, title, transcript, summary, suggested_instructions)
      VALUES (?, ?, ?, ?, ?)`).run(req.session.user.id, title, transcript, summary, JSON.stringify(instructions));
    res.json({ id: Number(saved.lastInsertRowid), transcript, summary, instructions });
  } catch (error) {
    const status = error.message.includes('not configured') ? 503 : 502;
    res.status(status).json({ error: error.message.includes('not configured') ? error.message : 'The recording could not be processed. Check your model configuration or try again.' });
  }
});

app.post('/meetings/:id/instructions', requireAuth, (req, res) => {
  const meetingId = Number(req.params.id);
  const meeting = db.prepare('SELECT * FROM meetings WHERE id = ? AND user_id = ?').get(meetingId, req.session.user.id);
  if (!meeting) return res.status(404).json({ error: 'Meeting not found.' });
  const instructions = Array.isArray(req.body.instructions)
    ? req.body.instructions
    : req.body.instructions ? [req.body.instructions] : [];
  const cleaned = instructions.map((item) => String(item).trim().slice(0, 240)).filter(Boolean).slice(0, 10);
  const insertTodo = db.prepare('INSERT INTO todos (user_id, meeting_id, description) VALUES (?, ?, ?)');
  db.exec('BEGIN');
  try {
    for (const instruction of cleaned) insertTodo.run(req.session.user.id, meetingId, instruction);
    db.prepare('UPDATE meetings SET suggested_instructions = ? WHERE id = ? AND user_id = ?')
      .run(JSON.stringify(cleaned), meetingId, req.session.user.id);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  res.json({ saved: cleaned.length });
});

app.use((error, req, res, _next) => {
  if (error instanceof multer.MulterError) {
    const message = error.code === 'LIMIT_FILE_SIZE' ? 'Audio must be 25 MB or smaller.' : 'Upload one audio file at a time.';
    return req.path === '/meetings/transcribe' ? res.status(400).json({ error: message }) : res.status(400).send(message);
  }
  if (req.path === '/meetings/transcribe') {
    return res.status(400).json({ error: error.message || 'The audio file could not be uploaded.' });
  }
  if (req.path.endsWith('/edit') && req.get('accept')?.includes('application/json')) {
    console.error('Record update failed:', error.message);
    return res.status(500).json({ error: 'Could not save these changes. Refresh the page and try again.' });
  }
  console.error('Request failed:', error.message);
  res.status(500).send('Something went wrong. Please try again.');
});

app.listen(port, () => {
  console.log(`Health Visit Companion listening on http://localhost:${port}`);
});
