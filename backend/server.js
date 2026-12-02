"use strict";

require("dotenv").config();

const path = require("node:path");
const { createHash, randomBytes, timingSafeEqual } = require("node:crypto");
const express = require("express");
const session = require("express-session");
const bcrypt = require("bcryptjs");
const helmet = require("helmet");
const { rateLimit } = require("express-rate-limit");
const mysql = require("mysql2/promise");

const app = express();
const port = Number(process.env.PORT || 3100);
const appRoot = path.resolve(__dirname, "..");
const sessionSecret = process.env.SESSION_SECRET;

if (!sessionSecret || sessionSecret === "replace-this-with-a-long-random-secret") {
  throw new Error("Set a unique SESSION_SECRET in backend/.env before starting the server.");
}

const pool = mysql.createPool({
  host: process.env.DB_HOST || "127.0.0.1",
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || "root",
  password: process.env.DB_PASSWORD || "",
  database: process.env.DB_NAME || "db_jadwal_kuliah",
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  dateStrings: true,
  charset: "utf8mb4"
});

const days = ["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
const resources = {
  students: {
    table: "mahasiswa",
    primaryKey: "nim",
    fields: {
      id: { column: "nim", required: true, maxLength: 20, create: true },
      name: { column: "nama_mahasiswa", required: true, maxLength: 100 },
      email: { column: "email", maxLength: 100, email: true, nullable: true },
      year: { column: "angkatan", integer: true, min: 1901, max: 2155, nullable: true },
      programId: { column: "id_prodi", integer: true, min: 1, nullable: true }
    }
  },
  lecturers: {
    table: "dosen",
    primaryKey: "nidn",
    fields: {
      id: { column: "nidn", required: true, maxLength: 20, create: true },
      name: { column: "nama_dosen", required: true, maxLength: 100 },
      email: { column: "email", maxLength: 100, email: true, nullable: true }
    }
  },
  courses: {
    table: "mata_kuliah",
    primaryKey: "kode_mk",
    fields: {
      id: { column: "kode_mk", required: true, maxLength: 15, create: true },
      name: { column: "nama_mk", required: true, maxLength: 100 },
      credits: { column: "sks", integer: true, min: 1, max: 127, required: true },
      programId: { column: "id_prodi", integer: true, min: 1, nullable: true }
    }
  },
  rooms: {
    table: "ruangan",
    primaryKey: "id_ruangan",
    fields: {
      code: { column: "kode_ruangan", required: true, maxLength: 15, create: true },
      name: { column: "nama_ruangan", required: true, maxLength: 50 },
      capacity: { column: "kapasitas", integer: true, min: 1, max: 2147483647, required: true }
    }
  },
  classes: {
    table: "kelas_kuliah",
    primaryKey: "id_kelas",
    fields: {
      course: { column: "kode_mk", required: true, maxLength: 15 },
      lecturer: { column: "nidn", required: true, maxLength: 20 },
      semesterId: { column: "id_semester", integer: true, min: 1, required: true },
      name: { column: "nama_kelas", required: true, maxLength: 10 },
      capacity: { column: "kapasitas", integer: true, min: 1, max: 1000, required: true }
    }
  },
  schedules: {
    table: "jadwal_kuliah",
    primaryKey: "id_jadwal",
    fields: {
      class: { column: "id_kelas", integer: true, min: 1, required: true },
      room: { column: "id_ruangan", integer: true, min: 1, required: true },
      day: { column: "hari", required: true, enum: days, maxLength: 10 },
      start: { column: "jam_mulai", required: true, time: true },
      end: { column: "jam_selesai", required: true, time: true }
    }
  }
};

app.disable("x-powered-by");
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
      fontSrc: ["'self'", "https://fonts.gstatic.com"],
      imgSrc: ["'self'", "data:"],
      connectSrc: ["'self'"],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"]
    }
  }
}));
app.use(express.json({ limit: "32kb" }));
app.use(session({
  name: "ruangkuliah.sid",
  secret: sessionSecret,
  resave: false,
  saveUninitialized: false,
  rolling: true,
  cookie: {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 8 * 60 * 60 * 1000
  }
}));

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Terlalu banyak percobaan masuk. Coba lagi dalam 15 menit." }
});

function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

function requireAuth(req, res, next) {
  if (!req.session.user) return res.status(401).json({ error: "Silakan masuk terlebih dahulu." });
  next();
}

function requireAdmin(req, res, next) {
  if (req.session.user?.role !== "admin") return res.status(403).json({ error: "Akses khusus administrator." });
  next();
}

function requireCsrf(req, res, next) {
  const expected = req.session.csrfToken;
  const provided = req.get("X-CSRF-Token");
  if (!expected || !provided) return res.status(403).json({ error: "Token keamanan tidak valid. Muat ulang halaman." });
  const expectedBytes = Buffer.from(expected);
  const providedBytes = Buffer.from(provided);
  if (expectedBytes.length !== providedBytes.length || !timingSafeEqual(expectedBytes, providedBytes)) {
    return res.status(403).json({ error: "Token keamanan tidak valid. Muat ulang halaman." });
  }
  next();
}

function sendPublicUser(user) {
  return {
    role: user.role === "mahasiswa" ? "student" : "admin",
    studentId: user.role === "mahasiswa" ? user.nim : null,
    username: user.username,
    name: user.name || user.username
  };
}

function toInteger(value, label, options = {}) {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || (options.min !== undefined && parsed < options.min) || (options.max !== undefined && parsed > options.max)) {
    const error = new Error(`${label} tidak valid.`);
    error.status = 400;
    throw error;
  }
  return parsed;
}

function normalizeValue(value, label, rules) {
  const text = value === undefined || value === null ? "" : String(value).trim();
  if (!text) {
    if (rules.required) {
      const error = new Error(`${label} wajib diisi.`);
      error.status = 400;
      throw error;
    }
    return rules.nullable ? null : "";
  }
  if (rules.maxLength && text.length > rules.maxLength) {
    const error = new Error(`${label} maksimal ${rules.maxLength} karakter.`);
    error.status = 400;
    throw error;
  }
  if (rules.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) {
    const error = new Error("Format email tidak valid.");
    error.status = 400;
    throw error;
  }
  if (rules.enum && !rules.enum.includes(text)) {
    const error = new Error(`${label} tidak valid.`);
    error.status = 400;
    throw error;
  }
  if (rules.time && !/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(text)) {
    const error = new Error(`${label} tidak valid.`);
    error.status = 400;
    throw error;
  }
  if (rules.integer) return toInteger(text, label, rules);
  return text;
}

function normalizeResourceBody(resource, body, creating) {
  const spec = resources[resource];
  if (!spec || !body || typeof body !== "object" || Array.isArray(body)) {
    const error = new Error("Permintaan tidak valid.");
    error.status = 400;
    throw error;
  }
  const columns = [];
  const values = [];
  for (const [field, rules] of Object.entries(spec.fields)) {
    if (!creating && rules.create) continue;
    if (creating && rules.create === false) continue;
    const value = normalizeValue(body[field], field, rules);
    if (value === undefined) continue;
    columns.push(rules.column);
    values.push(value);
  }
  return { columns, values };
}

async function assertScheduleAvailable(queryable, schedule, excludeId = 0) {
  if (schedule.start >= schedule.end) {
    const error = new Error("Jam selesai harus lebih besar dari jam mulai.");
    error.status = 400;
    throw error;
  }
  const [[conflict]] = await queryable.execute(
    `SELECT id_jadwal FROM jadwal_kuliah
     WHERE hari = ? AND id_jadwal <> ?
       AND (id_ruangan = ? OR id_kelas = ?)
       AND jam_mulai < ? AND jam_selesai > ?
     LIMIT 1`,
    [schedule.day, excludeId, schedule.room, schedule.class, schedule.end, schedule.start]
  );
  if (conflict) {
    const error = new Error("Jadwal bentrok: kelas atau ruangan sudah digunakan pada waktu tersebut.");
    error.status = 409;
    throw error;
  }
}

async function getAcademicData(user) {
  const studentFilter = user.role === "student";
  const studentParams = studentFilter ? [user.studentId] : [];
  const [
    semesterRows,
    programs,
    students,
    lecturers,
    courses,
    rooms,
    classes,
    schedules,
    krs,
    enrollmentRows
  ] = await Promise.all([
    pool.query("SELECT id_semester AS id, tahun_ajaran, periode FROM semester ORDER BY id_semester DESC"),
    pool.query("SELECT id_prodi AS id, kode_prodi AS code, nama_prodi AS name FROM program_studi ORDER BY nama_prodi"),
    pool.query(
      `SELECT m.nim AS id, m.nama_mahasiswa AS name, m.email, CAST(m.angkatan AS CHAR) AS year,
              CAST(m.id_prodi AS CHAR) AS programId, p.nama_prodi AS program
       FROM mahasiswa m LEFT JOIN program_studi p ON p.id_prodi = m.id_prodi
       ${studentFilter ? "WHERE m.nim = ?" : ""}
       ORDER BY m.nama_mahasiswa`,
      studentParams
    ),
    pool.query("SELECT nidn AS id, nama_dosen AS name, email FROM dosen ORDER BY nama_dosen"),
    pool.query(
      `SELECT mk.kode_mk AS id, mk.nama_mk AS name, CAST(mk.sks AS CHAR) AS credits,
              CAST(mk.id_prodi AS CHAR) AS programId, p.nama_prodi AS program
       FROM mata_kuliah mk LEFT JOIN program_studi p ON p.id_prodi = mk.id_prodi
       ORDER BY mk.nama_mk`
    ),
    pool.query("SELECT CAST(id_ruangan AS CHAR) AS id, kode_ruangan AS code, nama_ruangan AS name, CAST(kapasitas AS CHAR) AS capacity FROM ruangan ORDER BY kode_ruangan"),
    pool.query(
      `SELECT CAST(k.id_kelas AS CHAR) AS id, k.kode_mk AS course, k.nidn AS lecturer,
              CAST(k.id_semester AS CHAR) AS semesterId,
              CONCAT(s.tahun_ajaran, ' ', s.periode) AS semester,
              k.nama_kelas AS name, CAST(k.kapasitas AS CHAR) AS capacity
       FROM kelas_kuliah k
       JOIN semester s ON s.id_semester = k.id_semester
       ORDER BY s.id_semester DESC, k.kode_mk, k.nama_kelas`
    ),
    pool.query(
      `SELECT CAST(id_jadwal AS CHAR) AS id, CAST(id_kelas AS CHAR) AS class,
              CAST(id_ruangan AS CHAR) AS room, hari AS day,
              TIME_FORMAT(jam_mulai, '%H:%i') AS start, TIME_FORMAT(jam_selesai, '%H:%i') AS end
       FROM jadwal_kuliah
       ORDER BY FIELD(hari, 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'), jam_mulai`
    ),
    pool.query(
      `SELECT CAST(k.id_krs AS CHAR) AS id, k.nim AS student, CAST(k.id_kelas AS CHAR) AS class,
              CAST(kk.id_semester AS CHAR) AS semesterId,
              DATE_FORMAT(k.tanggal_ambil, '%Y-%m-%d') AS date, COALESCE(k.status, 'Aktif') AS status
       FROM krs k JOIN kelas_kuliah kk ON kk.id_kelas = k.id_kelas ${studentFilter ? "WHERE k.nim = ?" : ""}
       ORDER BY k.tanggal_ambil DESC, k.id_krs DESC`,
      studentParams
    ),
    pool.query("SELECT CAST(id_kelas AS CHAR) AS class, COUNT(*) AS total FROM krs WHERE COALESCE(status, 'Aktif') = 'Aktif' GROUP BY id_kelas")
  ]);
  const semesterList = semesterRows[0].map(row => ({
    id: String(row.id),
    name: `${row.tahun_ajaran} ${row.periode}`,
    year: row.tahun_ajaran,
    period: row.periode
  }));
  return {
    currentSemester: semesterList[0]?.name || "",
    currentSemesterId: semesterList[0]?.id || "",
    semesters: semesterList,
    programs: programs[0].map(row => ({ ...row, id: String(row.id) })),
    students: students[0],
    lecturers: lecturers[0],
    courses: courses[0],
    rooms: rooms[0],
    classes: classes[0],
    schedules: schedules[0],
    krs: krs[0].map(row => ({ ...row, status: row.status || "Aktif" })),
    enrollmentCounts: Object.fromEntries(enrollmentRows[0].map(row => [row.class, Number(row.total)]))
  };
}

app.get("/api/health", asyncRoute(async (req, res) => {
  await pool.query("SELECT 1");
  res.json({ status: "ok", database: process.env.DB_NAME || "db_jadwal_kuliah" });
}));

app.get("/api/session", (req, res) => {
  if (!req.session.csrfToken) req.session.csrfToken = randomBytes(32).toString("hex");
  res.json({ user: req.session.user || null, csrfToken: req.session.csrfToken });
});

app.post("/api/login", loginLimiter, requireCsrf, asyncRoute(async (req, res) => {
  const username = typeof req.body?.username === "string" ? req.body.username.trim() : "";
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  if (!username || !password || username.length > 50 || password.length > 4096) {
    return res.status(400).json({ error: "Username dan password wajib diisi." });
  }
  const [accounts] = await pool.execute(
    "SELECT id_user, username, password, role, nim FROM users WHERE username = ?",
    [username]
  );
  let account = null;
  for (const row of accounts) {
    const compatibleHash = row.password.replace(/^\$2y\$/, "$2b$");
    if (await bcrypt.compare(password, compatibleHash)) {
      account = row;
      break;
    }
  }
  if (!account || !["admin", "mahasiswa"].includes(account.role) || (account.role === "mahasiswa" && !account.nim)) {
    return res.status(401).json({ error: "Username atau password salah." });
  }
  const [[profile]] = account.role === "mahasiswa"
    ? await pool.execute("SELECT nama_mahasiswa AS name FROM mahasiswa WHERE nim = ?", [account.nim])
    : [[{ name: account.username }]];
  await new Promise((resolve, reject) => req.session.regenerate(error => error ? reject(error) : resolve()));
  req.session.user = sendPublicUser({ ...account, name: profile?.name });
  req.session.csrfToken = randomBytes(32).toString("hex");
  await new Promise((resolve, reject) => req.session.save(error => error ? reject(error) : resolve()));
  res.json({ user: req.session.user, csrfToken: req.session.csrfToken });
}));

app.post("/api/logout", requireCsrf, (req, res, next) => {
  req.session.destroy(error => {
    if (error) return next(error);
    res.clearCookie("ruangkuliah.sid", { httpOnly: true, sameSite: "lax" });
    res.json({ success: true });
  });
});

app.get("/api/data", requireAuth, asyncRoute(async (req, res) => {
  res.json(await getAcademicData(req.session.user));
}));

app.post("/api/admin/:resource", requireAuth, requireAdmin, requireCsrf, asyncRoute(async (req, res) => {
  const { columns, values } = normalizeResourceBody(req.params.resource, req.body, true);
  const spec = resources[req.params.resource];
  if (req.params.resource === "schedules") {
    const schedule = Object.fromEntries(Object.entries(spec.fields).map(([field, rules]) => [field, values[columns.indexOf(rules.column)]]));
    await assertScheduleAvailable(pool, schedule);
  }
  const names = columns.map(column => `\`${column}\``).join(", ");
  const placeholders = columns.map(() => "?").join(", ");
  const [result] = await pool.execute(`INSERT INTO \`${spec.table}\` (${names}) VALUES (${placeholders})`, values);
  res.status(201).json({ id: String(result.insertId || req.body.id || req.body.code || "") });
}));

app.put("/api/admin/:resource/:id", requireAuth, requireAdmin, requireCsrf, asyncRoute(async (req, res) => {
  const spec = resources[req.params.resource];
  if (!spec) return res.status(404).json({ error: "Data tidak ditemukan." });
  const { columns, values } = normalizeResourceBody(req.params.resource, req.body, false);
  if (req.params.resource === "schedules") {
    const schedule = Object.fromEntries(Object.entries(spec.fields).map(([field, rules]) => [field, values[columns.indexOf(rules.column)]]));
    await assertScheduleAvailable(pool, schedule, toInteger(req.params.id, "ID jadwal", { min: 1 }));
  }
  const assignments = columns.map(column => `\`${column}\` = ?`).join(", ");
  const primaryKey = `\`${spec.primaryKey}\``;
  const [result] = await pool.execute(
    `UPDATE \`${spec.table}\` SET ${assignments} WHERE ${primaryKey} = ?`,
    [...values, req.params.id]
  );
  if (!result.affectedRows) return res.status(404).json({ error: "Data tidak ditemukan." });
  res.json({ success: true });
}));

app.delete("/api/admin/:resource/:id", requireAuth, requireAdmin, requireCsrf, asyncRoute(async (req, res) => {
  const spec = resources[req.params.resource];
  if (!spec) return res.status(404).json({ error: "Data tidak ditemukan." });
  const [result] = await pool.execute(
    `DELETE FROM \`${spec.table}\` WHERE \`${spec.primaryKey}\` = ?`,
    [req.params.id]
  );
  if (!result.affectedRows) return res.status(404).json({ error: "Data tidak ditemukan." });
  res.json({ success: true });
}));

app.post("/api/krs", requireAuth, requireCsrf, asyncRoute(async (req, res) => {
  if (req.session.user.role !== "student") return res.status(403).json({ error: "Hanya mahasiswa yang dapat mengambil kelas." });
  const classId = toInteger(req.body?.classId, "Kelas", { min: 1 });
  const connection = await pool.getConnection();
  const acquiredLocks = [];
  try {
    const [[classRow]] = await connection.execute(
      "SELECT id_kelas, kode_mk, id_semester, kapasitas FROM kelas_kuliah WHERE id_kelas = ? AND id_semester = (SELECT MAX(id_semester) FROM semester)",
      [classId]
    );
    if (!classRow) {
      const error = new Error("Kelas tidak ditemukan.");
      error.status = 404;
      throw error;
    }
    const lockNames = [
      `rk:${createHash("sha256").update(`student:${req.session.user.studentId}`).digest("hex").slice(0, 32)}`,
      `rk:${createHash("sha256").update(`course:${classRow.kode_mk}:${classRow.id_semester}`).digest("hex").slice(0, 32)}`,
      `rk:${createHash("sha256").update(`class:${classId}`).digest("hex").slice(0, 32)}`
    ].sort();
    for (const lockName of lockNames) {
      const [[lock]] = await connection.execute("SELECT GET_LOCK(?, 5) AS acquired", [lockName]);
      if (Number(lock.acquired) !== 1) {
        const error = new Error("Kelas sedang diproses pengguna lain. Coba lagi.");
        error.status = 409;
        throw error;
      }
      acquiredLocks.push(lockName);
    }
    const [[duplicate]] = await connection.execute(
      `SELECT COUNT(*) AS total FROM krs k
       JOIN kelas_kuliah prior ON prior.id_kelas = k.id_kelas
       WHERE k.nim = ? AND prior.kode_mk = ? AND prior.id_semester = ?
         AND COALESCE(k.status, 'Aktif') = 'Aktif'`,
      [req.session.user.studentId, classRow.kode_mk, classRow.id_semester]
    );
    if (Number(duplicate.total)) {
      const error = new Error("Mata kuliah tersebut sudah ada di KRS.");
      error.status = 409;
      throw error;
    }
    const [[occupied]] = await connection.execute(
      "SELECT COUNT(*) AS total FROM krs WHERE id_kelas = ? AND COALESCE(status, 'Aktif') = 'Aktif'",
      [classId]
    );
    if (Number(occupied.total) >= Number(classRow.kapasitas)) {
      const error = new Error("Kapasitas kelas sudah penuh.");
      error.status = 409;
      throw error;
    }
    await connection.query(
      "CALL sp_tambah_krs(?, ?, CURDATE())",
      [req.session.user.studentId, classId]
    );
    const [[created]] = await connection.execute("SELECT LAST_INSERT_ID() AS id");
    res.status(201).json({ id: String(created.id) });
  } catch (error) {
    throw error;
  } finally {
    for (const lockName of acquiredLocks.reverse()) {
      try {
        await connection.execute("SELECT RELEASE_LOCK(?)", [lockName]);
      } catch (error) {
        console.error("Could not release KRS advisory lock.", error);
      }
    }
    connection.release();
  }
}));

app.delete("/api/krs/:id", requireAuth, requireCsrf, asyncRoute(async (req, res) => {
  if (req.session.user.role !== "student") return res.status(403).json({ error: "Hanya mahasiswa yang dapat mengubah KRS." });
  const id = toInteger(req.params.id, "ID KRS", { min: 1 });
  const [result] = await pool.execute(
    `UPDATE krs SET status = 'Tidak Aktif'
     WHERE id_krs = ? AND nim = ? AND COALESCE(status, 'Aktif') = 'Aktif'
       AND id_kelas IN (SELECT id_kelas FROM kelas_kuliah WHERE id_semester = (SELECT MAX(id_semester) FROM semester))`,
    [id, req.session.user.studentId]
  );
  if (!result.affectedRows) return res.status(404).json({ error: "Data KRS aktif tidak ditemukan." });
  res.json({ success: true });
}));

app.get("/", (req, res) => res.sendFile(path.join(appRoot, "landing.html")));
app.get("/login", (req, res) => req.session.user
  ? res.redirect("/portal")
  : res.sendFile(path.join(appRoot, "login.html")));
app.get("/portal", (req, res) => req.session.user
  ? res.sendFile(path.join(appRoot, "index.html"))
  : res.redirect("/login"));
app.get("/assets/kampus.jpg", (req, res) => res.sendFile(path.join(appRoot, "assets", "kampus.jpg")));
for (const asset of ["app.js", "styles.css", "site.js", "landing.js", "login.js"]) {
  app.get(`/${asset}`, (req, res) => res.sendFile(path.join(appRoot, asset)));
}

app.use((req, res) => res.status(404).json({ error: "Alamat tidak ditemukan." }));
app.use((error, req, res, next) => {
  console.error(`${req.method} ${req.path}:`, error);
  if (res.headersSent) return next(error);
  if (error.code === "ER_NO_REFERENCED_ROW_2") return res.status(400).json({ error: "Data referensi tidak ditemukan." });
  if (error.code === "ER_ROW_IS_REFERENCED_2") return res.status(409).json({ error: "Data masih digunakan oleh data lain." });
  if (error.code === "ER_DUP_ENTRY") return res.status(409).json({ error: "Data dengan kode atau identitas tersebut sudah terdaftar." });
  if (error.code === "ER_SIGNAL_EXCEPTION" || error.sqlState === "45000") return res.status(409).json({ error: "Kuota kelas sudah penuh." });
  res.status(error.status || 500).json({ error: error.status ? error.message : "Terjadi kesalahan pada server." });
});

async function start() {
  await pool.query("SELECT 1");
  app.listen(port, "127.0.0.1", () => {
    console.log(`RuangKuliah tersedia di http://127.0.0.1:${port}`);
    console.log(`Terhubung ke MySQL database: ${process.env.DB_NAME || "db_jadwal_kuliah"}`);
  });
}

start().catch(error => {
  console.error("Backend gagal dijalankan. Pastikan MySQL aktif dan backend/.env benar.", error);
  process.exitCode = 1;
});
