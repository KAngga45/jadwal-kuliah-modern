(() => {
  "use strict";

  const DAYS = ["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
  const PAGE_SIZE = 8;
  let CURRENT_SEMESTER = "";
  let csrfToken = "";
  let isLoading = true;
  let isDarkMode = localStorage.getItem("ruangkuliah-theme-v1") === "dark";
  let krsSemesterFilter = "current";
  let krsStatusFilter = "all";
  let studentKrsSemesterFilter = "current";
  let sortState = { field: "", direction: 1 };
  let tablePage = 1;
  let toastId = 0;
  const busyActions = new Set();
  const modules = {
    students: { title: "Data Mahasiswa", singular: "Mahasiswa", description: "Kelola profil dan informasi akademik mahasiswa.", columns: [["id", "NIM"], ["name", "Nama Mahasiswa"], ["program", "Program Studi"], ["year", "Angkatan"], ["email", "Email"]], fields: [["id", "NIM", "text"], ["name", "Nama lengkap", "text"], ["programId", "Program studi", "select", "programs"], ["year", "Angkatan", "number"], ["email", "Alamat email", "email"]] },
    lecturers: { title: "Data Dosen", singular: "Dosen", description: "Kelola informasi dosen pengampu mata kuliah.", columns: [["id", "NIDN"], ["name", "Nama Dosen"], ["email", "Email"]], fields: [["id", "NIDN", "text"], ["name", "Nama lengkap", "text"], ["email", "Alamat email", "email"]] },
    courses: { title: "Mata Kuliah", singular: "Mata Kuliah", description: "Kelola katalog mata kuliah dan jumlah SKS.", columns: [["id", "Kode"], ["name", "Nama Mata Kuliah"], ["credits", "SKS"], ["program", "Program Studi"]], fields: [["id", "Kode mata kuliah", "text"], ["name", "Nama mata kuliah", "text"], ["credits", "Jumlah SKS", "number"], ["programId", "Program studi", "select", "programs"]] },
    rooms: { title: "Data Ruangan", singular: "Ruangan", description: "Kelola ruang belajar dan kapasitasnya.", columns: [["code", "Kode"], ["name", "Nama Ruangan"], ["capacity", "Kapasitas"]], fields: [["code", "Kode ruangan", "text"], ["name", "Nama ruangan", "text"], ["capacity", "Kapasitas", "number"]] },
    classes: { title: "Kelas Kuliah", singular: "Kelas", description: "Atur kelas, mata kuliah, dosen, dan kuota.", columns: [["id", "ID Kelas"], ["course", "Mata Kuliah"], ["name", "Paralel"], ["lecturer", "Dosen Pengampu"], ["capacity", "Kapasitas"], ["semester", "Semester"]], fields: [["course", "Mata kuliah", "select", "courses"], ["lecturer", "Dosen pengampu", "select", "lecturers"], ["semesterId", "Semester", "select", "semesters"], ["name", "Nama kelas", "text"], ["capacity", "Kapasitas", "number"]] },
    schedules: { title: "Jadwal Kuliah", singular: "Jadwal", description: "Atur hari, waktu, kelas, dan ruang perkuliahan.", columns: [["id", "ID Jadwal"], ["class", "Kelas"], ["day", "Hari"], ["start", "Waktu"], ["room", "Ruangan"]], fields: [["class", "Kelas", "select", "classes"], ["room", "Ruangan", "select", "rooms"], ["day", "Hari", "select-days"], ["start", "Jam mulai", "time"], ["end", "Jam selesai", "time"]] }
  };

  const emptyData = () => ({ students: [], lecturers: [], courses: [], rooms: [], classes: [], schedules: [], krs: [], programs: [], semesters: [], enrollmentCounts: {} });
  let data = emptyData();
  let user = null;
  let view = "dashboard";
  let search = "";
  let dayFilter = "Semua";
  let mobileNavOpen = false;

  async function request(url, options = {}) {
    const response = await fetch(url, {
      credentials: "same-origin",
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...(options.method && options.method !== "GET" && csrfToken ? { "X-CSRF-Token": csrfToken } : {}),
        ...(options.headers || {})
      }
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "Permintaan gagal.");
    return result;
  }
  async function refreshData() {
    data = await request("/api/data");
    CURRENT_SEMESTER = data.currentSemester || "";
  }
  async function initialize() {
    try {
      const sessionInfo = await request("/api/session");
      user = sessionInfo.user;
      csrfToken = sessionInfo.csrfToken;
      if (!user) {
        window.location.replace("/login");
        return;
      }
      await refreshData();
    } catch (error) {
      console.error("Gagal memuat sesi aplikasi.", error);
      window.location.replace("/login?error=backend");
      return;
    }
    isLoading = false;
    render();
  }
  function esc(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
  }
  function byId(collection, id) { return data[collection].find(item => item.id === id); }
  function initials(name) { return String(name || "").split(/\s+/).slice(0, 2).map(part => part[0] || "").join("").toUpperCase(); }
  function dateLabel(date = new Date()) {
    return new Intl.DateTimeFormat("id-ID", { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(date);
  }
  function shortDate(date = new Date()) {
    return { day: new Intl.DateTimeFormat("id-ID", { day: "2-digit" }).format(date), month: new Intl.DateTimeFormat("id-ID", { month: "short" }).format(date) };
  }
  function currentStudent() {
    return byId("students", user?.studentId) || data.students[0];
  }
  function studentName(id) { return byId("students", id)?.name || "Mahasiswa"; }
  function courseName(id) { return byId("courses", id)?.name || id || "Mata kuliah"; }
  function classLabel(id) {
    const item = byId("classes", id);
    return item ? `${courseName(item.course)} · Kelas ${item.name}` : id || "—";
  }
  function lecturerName(id) { return byId("lecturers", id)?.name || "Belum ditentukan"; }
  function roomName(id) { return byId("rooms", id)?.name || id || "—"; }
  function scheduleDetails(schedule) {
    const klass = byId("classes", schedule.class) || {};
    const course = byId("courses", klass.course) || {};
    return { klass, course, lecturer: lecturerName(klass.lecturer), room: roomName(schedule.room) };
  }
  function activeKrs(studentId) { return data.krs.filter(item => item.student === studentId && item.status === "Aktif" && item.semesterId === data.currentSemesterId); }
  function scheduleForClass(classId) { return data.schedules.find(item => item.class === classId); }
  function enrolledCount(classId) {
    return Number(data.enrollmentCounts?.[classId] ?? data.krs.filter(item => item.class === classId && item.status === "Aktif").length);
  }
  function getNav() {
    const common = [{ id: "dashboard", icon: "⌂", label: "Ringkasan" }];
    if (user.role === "student") return common.concat([
      { id: "my-schedule", icon: "▦", label: "Jadwal Kuliah Saya" },
      { id: "my-krs", icon: "▤", label: "Kartu Rencana Studi" }
    ]);
    return common.concat([
      { id: "schedules", icon: "▦", label: "Jadwal Kuliah" },
      { id: "krs-admin", icon: "▤", label: "Data KRS" },
      { id: "students", icon: "♙", label: "Mahasiswa" },
      { id: "lecturers", icon: "♧", label: "Dosen" },
      { id: "courses", icon: "▣", label: "Mata Kuliah" },
      { id: "classes", icon: "▧", label: "Kelas Kuliah" },
      { id: "rooms", icon: "⌂", label: "Ruangan" }
    ]);
  }
  function viewTitle() {
    if (view === "dashboard") return "Ringkasan";
    if (view === "my-schedule") return "Jadwal Kuliah Saya";
    if (view === "my-krs") return "Kartu Rencana Studi";
    if (view === "krs-admin") return "Data KRS Mahasiswa";
    return modules[view]?.title || "Ringkasan";
  }
  function render() {
    const root = document.getElementById("app");
    document.documentElement.dataset.theme = isDarkMode ? "dark" : "light";
    if (isLoading) {
      root.innerHTML = renderLoading();
      return;
    }
    if (!user) {
      window.location.replace("/login");
      return;
    }
    function renderLoading() {
      return `<main class="loading-screen"><div class="loading-brand"><span class="brand-mark">R</span> RuangKuliah</div><div class="loading-content">
        <div class="skeleton skeleton-title"></div><div class="skeleton skeleton-subtitle"></div>
        <div class="skeleton-stats">${[1, 2, 3, 4].map(() => `<div class="skeleton skeleton-stat"></div>`).join("")}</div>
        <div class="skeleton skeleton-panel"></div></div></main>`;
    }
    if (user.role === "student" && !data.students.some(item => item.id === user.studentId)) {
      window.location.replace("/login?error=profile");
      return;
    }
    root.innerHTML = `<div class="layout">${renderSidebar()}${mobileNavOpen ? `<button class="mobile-nav-backdrop" data-action="close-nav" aria-label="Tutup menu"></button>` : ""}<main class="main">
      <header class="topbar"><div class="topbar-left">
        <button class="icon-button mobile-menu" data-action="toggle-nav" aria-label="Buka menu">☰</button>
        <div class="breadcrumb">RuangKuliah <span> / </span> <strong>${esc(viewTitle())}</strong></div>
      </div><div class="top-actions"><span class="top-date">${esc(dateLabel())}</span>
      <button class="icon-button theme-toggle" data-action="toggle-theme" title="${isDarkMode ? "Aktifkan tema terang" : "Aktifkan tema gelap"}" aria-label="Ubah tema">${isDarkMode ? "☀" : "☾"}</button></div></header>
      <section class="content">${renderView()}</section>
    </main></div>`;
    animateCounters(root);
  }
  function animateCounters(root) {
    root.querySelectorAll("[data-count]").forEach(node => {
      const target = Number(node.dataset.count);
      if (!Number.isFinite(target) || target <= 0) return;
      const duration = Math.min(650, 200 + target * 16);
      const started = performance.now();
      const step = now => {
        const progress = Math.min(1, (now - started) / duration);
        node.textContent = String(Math.round(target * (1 - Math.pow(1 - progress, 3))));
        if (progress < 1 && node.isConnected) requestAnimationFrame(step);
      };
      node.textContent = "0";
      requestAnimationFrame(step);
    });
  }
  function renderSidebar() {
    const name = user.role === "admin" ? user.name || user.username || "Administrator" : currentStudent()?.name || "Mahasiswa";
    const roleLabel = user.role === "admin" ? "Admin akademik" : `NIM ${currentStudent()?.id || "—"}`;
    return `<aside class="sidebar ${mobileNavOpen ? "open" : ""}"><div class="brand"><span class="brand-mark">R</span> RuangKuliah</div>
      <p class="nav-caption">Menu utama</p><nav class="nav-list">${getNav().map(item => `<button class="nav-link ${view === item.id ? "active" : ""}" data-view="${item.id}"><span class="nav-icon">${item.icon}</span>${item.label}</button>`).join("")}</nav>
      <div class="sidebar-bottom"><div class="semester-box"><small>PERIODE AKADEMIK</small><strong>${esc(CURRENT_SEMESTER)}</strong></div>
      <div class="profile-mini"><span class="avatar">${esc(initials(name))}</span><span><strong>${esc(name)}</strong><small>${esc(roleLabel)}</small></span>
      <button data-action="logout" title="Keluar" aria-label="Keluar">⇥</button></div></div></aside>`;
  }
  function renderView() {
    if (view === "dashboard") return renderDashboard();
    if (view === "my-schedule") return renderStudentSchedule();
    if (view === "my-krs") return renderStudentKrs();
    if (view === "krs-admin") return renderAdminKrs();
    if (modules[view]) return renderModule(view);
    view = "dashboard";
    return renderDashboard();
  }
  function renderHeading(title, description, action = "") {
    return `<div class="page-heading"><div><h1>${title}</h1><p>${description}</p></div>${action ? `<div class="heading-actions">${action}</div>` : ""}</div>`;
  }
  function renderDashboard() {
    const student = user.role === "student" ? currentStudent() : null;
    const enrolled = student ? activeKrs(student.id) : [];
    const currentClassIds = new Set(data.classes.filter(item => item.semesterId === data.currentSemesterId).map(item => item.id));
    const related = student
      ? data.schedules.filter(item => enrolled.some(record => record.class === item.class))
      : data.schedules.filter(item => currentClassIds.has(item.class));
    const scheduleCount = related.length;
    const stats = user.role === "student" ? [
      ["Mata Kuliah Diambil", enrolled.length, "Semester berjalan", "▤", "blue"],
      ["Total Beban Studi", enrolled.reduce((sum, item) => sum + Number(byId("courses", byId("classes", item.class)?.course)?.credits || 0), 0), "SKS aktif", "◷", "green"],
      ["Jadwal Minggu Ini", scheduleCount, "Pertemuan terdaftar", "▦", "orange"],
      ["Periode Akademik", data.semesters.find(item => item.id === data.currentSemesterId)?.year || "—", data.semesters.find(item => item.id === data.currentSemesterId)?.period || "", "♧", "pink"]
    ] : [
      ["Total Mahasiswa", data.students.length, "Mahasiswa terdaftar", "♙", "blue"],
      ["Mata Kuliah", data.courses.length, "Dalam katalog akademik", "▣", "green"],
      ["Total Dosen", data.lecturers.length, "Dosen terdaftar", "♧", "orange"],
      ["Kelas Aktif", data.classes.filter(item => item.semesterId === data.currentSemesterId).length, "Pada semester berjalan", "▧", "pink"]
    ];
    const upcoming = related.slice().sort((a, b) => DAYS.indexOf(a.day) - DAYS.indexOf(b.day) || a.start.localeCompare(b.start)).slice(0, 4);
    const weekly = DAYS.slice(0, 5).map(day => [day, related.filter(item => item.day === day).length]);
    const max = Math.max(1, ...weekly.map(([, count]) => count));
    return `<div class="welcome"><div class="welcome-copy"><span>${user.role === "admin" ? "Portal administrasi" : "Portal mahasiswa"}</span>
      <h2>${student ? `Selamat datang, ${esc(student.name.split(" ")[0])} 👋` : "Selamat datang kembali 👋"}</h2>
      <p>${student ? "Berikut gambaran aktivitas akademik dan jadwal perkuliahanmu." : "Pantau aktivitas akademik dan kelola sistem perkuliahan dari satu tempat."}</p></div>
      <div class="welcome-date"><div><strong>${shortDate().day}</strong><small>${shortDate().month}</small></div></div></div>
      <div class="stats-grid">${stats.map(([label, value, note, icon, tone]) => `<article class="stat-card"><div><span class="stat-label">${esc(label)}</span><strong class="stat-value" ${Number.isFinite(Number(value)) ? `data-count="${esc(value)}"` : ""}>${esc(value)}</strong><small class="stat-note">${esc(note)}</small></div><span class="stat-icon ${tone}">${icon}</span></article>`).join("")}</div>
      <div class="dashboard-grid"><section class="card"><div class="card-head"><div><h3>${student ? "Jadwal Perkuliahan" : "Jadwal Terdekat"}</h3><p>${student ? "Jadwal dari mata kuliah yang kamu ambil" : `${related.length} jadwal pada periode aktif`}</p></div>
      <button class="text-link" data-view="${student ? "my-schedule" : "schedules"}">Lihat semua →</button></div>
      <div class="schedule-list">${upcoming.length ? upcoming.map(item => renderScheduleItem(item)).join("") : `<div class="empty-state"><span>▦</span>Belum ada jadwal terdaftar.</div>`}</div></section>
      <section class="card"><div class="card-head"><div><h3>Aktivitas Mingguan</h3><p>Jumlah pertemuan per hari</p></div><span class="badge badge-blue">Minggu ini</span></div>
      <div class="week-list">${weekly.map(([day, count]) => `<div class="week-row"><span>${day}</span><div class="week-bar"><i style="width:${count / max * 100}%"></i></div><b>${count}</b></div>`).join("")}</div>
      <div class="section-spacer"><button class="btn btn-secondary" style="width:100%" data-view="${student ? "my-krs" : "krs-admin"}">${student ? "Buka Kartu Rencana Studi" : "Tinjau data KRS"} <span>→</span></button></div></section>
      ${student ? "" : renderCapacitySummary()}</div>`;
  }
  function renderCapacitySummary() {
    const activeClasses = data.classes.filter(item => item.semesterId === data.currentSemesterId);
    const items = activeClasses.map(item => ({
      ...item,
      courseInfo: byId("courses", item.course),
      occupied: enrolledCount(item.id),
      ratio: Number(item.capacity) ? Math.min(100, Math.round(enrolledCount(item.id) / Number(item.capacity) * 100)) : 0
    })).slice(0, 5);
    return `<section class="card capacity-card"><div class="card-head"><div><h3>Kapasitas Kelas</h3><p>Ringkasan keterisian untuk periode aktif</p></div><button class="text-link" data-view="classes">Kelola kelas →</button></div>
      ${items.length ? items.map(item => `<div class="capacity-row"><div class="capacity-info"><strong>${esc(item.courseInfo?.name || item.course)} · ${esc(item.name)}</strong><span>${item.occupied}/${esc(item.capacity)} mahasiswa · ${Math.max(0, Number(item.capacity) - item.occupied)} kursi tersisa</span></div><div class="capacity-track"><i style="width:${item.ratio}%"></i></div></div>`).join("") : `<div class="empty-state">Belum ada kelas pada semester aktif.</div>`}
      <div class="quick-actions"><button class="btn btn-secondary" data-view="schedules">＋ Kelola jadwal</button><button class="btn btn-secondary" data-view="students">＋ Data mahasiswa</button></div></section>`;
  }
  function renderScheduleItem(schedule) {
    const details = scheduleDetails(schedule);
    return `<article class="schedule-item"><div class="time-block">${esc(schedule.start)}<br>${esc(schedule.end)}</div>
      <div class="schedule-info"><strong>${esc(details.course.name || "Mata kuliah")}</strong><small>${esc(schedule.day)} · ${esc(details.lecturer)} · Kelas ${esc(details.klass.name || "—")}</small></div>
      <span class="room-tag">${esc(details.room)}</span></article>`;
  }
  function renderStudentSchedule() {
    const student = currentStudent();
    const enrolledIds = new Set(activeKrs(student.id).map(item => item.class));
    let rows = data.schedules.filter(item => enrolledIds.has(item.class));
    if (dayFilter !== "Semua") rows = rows.filter(item => item.day === dayFilter);
    if (search.trim()) rows = rows.filter(item => {
      const details = scheduleDetails(item);
      return `${details.course.name} ${details.lecturer} ${details.room} ${item.day}`.toLowerCase().includes(search.toLowerCase());
    });
    rows.sort((a, b) => DAYS.indexOf(a.day) - DAYS.indexOf(b.day) || a.start.localeCompare(b.start));
    return `${renderHeading("Jadwal Kuliah Saya", `Jadwal perkuliahan untuk ${esc(student.name)} · ${esc(CURRENT_SEMESTER)}`)}
      <div class="krs-grid"><article class="krs-stat"><small>Jadwal terdaftar</small><strong>${rows.length} <em>pertemuan</em></strong></article>
      <article class="krs-stat"><small>Mata kuliah aktif</small><strong>${activeKrs(student.id).length} <em>mata kuliah</em></strong></article>
      <article class="krs-stat"><small>Semester</small><strong style="font-size:15px">${esc(CURRENT_SEMESTER)}</strong></article></div>
      <section class="card table-card"><div class="table-toolbar"><h3>Daftar Jadwal</h3><div class="table-controls"><div class="search-box"><span>⌕</span><input class="control" data-search placeholder="Cari mata kuliah, dosen, ruang..." value="${esc(search)}"></div></div></div>
      <div class="day-filter" style="padding:14px 18px 4px">${["Semua", ...DAYS].map(day => `<button class="day-pill ${dayFilter === day ? "selected" : ""}" data-day="${day}">${day}</button>`).join("")}</div>
      ${renderScheduleTable(rows, true)}</section>`;
  }
  function renderScheduleTable(rows, studentView = false) {
    return `<div class="table-wrap"><table><thead><tr><th>Hari & Waktu</th><th>Mata Kuliah</th><th>Dosen</th><th>Ruangan</th><th>Kelas</th></tr></thead><tbody>${rows.length ? rows.map(item => {
      const info = scheduleDetails(item);
      return `<tr><td><strong>${esc(item.day)}</strong><span class="muted-line">${esc(item.start)} – ${esc(item.end)}</span></td>
        <td><strong>${esc(info.course.name || "Mata kuliah")}</strong><span class="muted-line">${esc(info.course.id || "")} · ${esc(info.course.credits || "—")} SKS</span></td>
        <td>${esc(info.lecturer)}</td><td>${esc(info.room)}</td><td><span class="badge badge-blue">${esc(info.klass.name || "—")}</span></td></tr>`;
    }).join("") : `<tr><td colspan="5"><div class="empty-state"><span>▦</span>${studentView ? "Tidak ada jadwal yang cocok dengan filter." : "Belum ada jadwal."}</div></td></tr>`}</tbody></table></div>
      <div class="table-footer"><span>Menampilkan ${rows.length} jadwal</span><span>${esc(CURRENT_SEMESTER)}</span></div>`;
  }
  function renderStudentKrs() {
    const student = currentStudent();
    const studentRecords = data.krs.filter(item => item.student === student.id);
    const chosen = studentKrsSemesterFilter === "current"
      ? studentRecords.filter(item => item.semesterId === data.currentSemesterId)
      : studentKrsSemesterFilter === "all"
        ? studentRecords
        : studentRecords.filter(item => item.semesterId === studentKrsSemesterFilter);
    const currentActive = activeKrs(student.id);
    const courseIds = new Set(currentActive.map(item => byId("classes", item.class)?.course).filter(Boolean));
    const available = data.classes.filter(item => item.semester === CURRENT_SEMESTER && !courseIds.has(item.course) && enrolledCount(item.id) < Number(item.capacity));
    const credits = currentActive.reduce((sum, item) => sum + Number(byId("courses", byId("classes", item.class)?.course)?.credits || 0), 0);
    return `${renderHeading("Kartu Rencana Studi", `Kelola mata kuliah yang kamu ambil pada semester ${esc(CURRENT_SEMESTER)}.`)}
      <div class="krs-grid"><article class="krs-stat"><small>Mata kuliah aktif</small><strong>${currentActive.length} <em>mata kuliah</em></strong></article>
      <article class="krs-stat"><small>Total beban studi</small><strong>${credits} <em>SKS</em></strong></article>
      <article class="krs-stat"><small>Semester aktif</small><strong style="font-size:15px">${esc(CURRENT_SEMESTER)}</strong></article></div>
      <section class="card table-card"><div class="table-toolbar"><div><h3>Kelas tersedia</h3><p style="color:var(--muted);font-size:11px;margin:5px 0 0">Pilih kelas untuk menambahkannya ke KRS.</p></div><span class="badge badge-green">${available.length} tersedia</span></div>
      ${renderAvailableClasses(available)}</section>
      <section class="card table-card section-spacer"><div class="table-toolbar"><div><h3>KRS Saya</h3><p style="color:var(--muted);font-size:11px;margin:5px 0 0">Riwayat pengambilan mata kuliah.</p></div><div class="table-controls"><select class="control" data-student-krs-semester aria-label="Filter semester KRS"><option value="current" ${studentKrsSemesterFilter === "current" ? "selected" : ""}>Semester aktif</option><option value="all" ${studentKrsSemesterFilter === "all" ? "selected" : ""}>Semua semester</option>${data.semesters.map(item => `<option value="${esc(item.id)}" ${studentKrsSemesterFilter === item.id ? "selected" : ""}>${esc(item.name)}</option>`).join("")}</select><span class="badge badge-blue">${chosen.length} entri</span></div></div>
      ${renderChosenClasses(chosen)}</section>`;
  }
  function renderAvailableClasses(classes) {
    return `<div class="table-wrap"><table><thead><tr><th>Mata Kuliah</th><th>Kelas / SKS</th><th>Dosen</th><th>Jadwal</th><th>Kursi tersedia</th><th>Aksi</th></tr></thead><tbody>${classes.length ? classes.map(item => {
      const course = byId("courses", item.course) || {};
      const schedule = scheduleForClass(item.id);
      const remaining = Number(item.capacity) - enrolledCount(item.id);
      return `<tr><td><strong>${esc(course.name)}</strong><span class="muted-line">${esc(course.id)}</span></td>
        <td>Kelas ${esc(item.name)}<span class="muted-line">${esc(course.credits)} SKS</span></td><td>${esc(lecturerName(item.lecturer))}</td>
        <td>${schedule ? `${esc(schedule.day)}<span class="muted-line">${esc(schedule.start)} – ${esc(schedule.end)} · ${esc(roomName(schedule.room))}</span>` : "Belum dijadwalkan"}</td>
        <td><span class="badge ${remaining <= 5 ? "badge-amber" : "badge-green"}">${remaining} kursi</span></td>
        <td><button class="btn btn-primary btn-small" data-action="enroll" data-id="${esc(item.id)}">Ambil kelas</button></td></tr>`;
    }).join("") : `<tr><td colspan="6"><div class="empty-state"><span>✓</span>Tidak ada kelas lain yang tersedia. Semua mata kuliah sudah diambil atau kuota penuh.</div></td></tr>`}</tbody></table></div>`;
  }
  function renderChosenClasses(items) {
    return `<div class="table-wrap"><table><thead><tr><th>Mata Kuliah</th><th>Kelas</th><th>SKS</th><th>Tanggal diambil</th><th>Status</th><th>Aksi</th></tr></thead><tbody>${items.length ? items.map(item => {
      const klass = byId("classes", item.class) || {};
      const course = byId("courses", klass.course) || {};
      const canCancel = item.status === "Aktif" && item.semesterId === data.currentSemesterId;
      return `<tr><td><strong>${esc(course.name)}</strong><span class="muted-line">${esc(course.id)}</span></td><td>${esc(klass.name || "—")}</td><td>${esc(course.credits)} SKS</td><td>${esc(item.date)}</td><td><span class="badge ${item.status === "Aktif" ? "badge-green" : "badge-red"}">${esc(item.status)}</span></td>
        <td>${canCancel ? `<button class="btn btn-danger btn-small" data-action="drop-krs" data-id="${esc(item.id)}">Batalkan</button>` : "—"}</td></tr>`;
    }).join("") : `<tr><td colspan="6"><div class="empty-state"><span>▤</span>Belum ada mata kuliah di KRS.</div></td></tr>`}</tbody></table></div>`;
  }
  function renderModule(key) {
    const config = modules[key];
    let items = data[key].slice();
    if (search.trim()) items = items.filter(item => Object.values(item).some(value => String(value).toLowerCase().includes(search.toLowerCase())));
    if (sortState.field) {
      items.sort((left, right) => {
        const a = String(left[sortState.field] ?? "").toLocaleLowerCase("id");
        const b = String(right[sortState.field] ?? "").toLocaleLowerCase("id");
        return a.localeCompare(b, "id", { numeric: true }) * sortState.direction;
      });
    }
    const total = items.length;
    const extra = key === "schedules" ? `<button class="btn btn-primary" data-action="add" data-module="${key}">＋ Tambah Jadwal</button>` : `<button class="btn btn-primary" data-action="add" data-module="${key}">＋ Tambah ${config.singular}</button>`;
    return `${renderHeading(config.title, config.description, extra)}
      <section class="card table-card"><div class="table-toolbar"><h3>Daftar ${config.title}</h3><div class="table-controls"><span class="badge badge-blue">${items.length} data</span>
      <div class="search-box"><span>⌕</span><input class="control" data-search placeholder="Cari data..." value="${esc(search)}"></div></div></div>
      ${renderModuleTable(key, config, items, total)}</section>`;
  }
  function displayValue(key, field, value) {
    if (key === "classes" && field === "course") return courseName(value);
    if (key === "classes" && field === "lecturer") return lecturerName(value);
    if (key === "schedules" && field === "class") return classLabel(value);
    if (key === "schedules" && field === "room") return roomName(value);
    return value || "—";
  }
  function renderModuleTable(key, config, items, total = items.length) {
    const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    tablePage = Math.min(tablePage, totalPages);
    const pageRows = items.slice((tablePage - 1) * PAGE_SIZE, tablePage * PAGE_SIZE);
    return `<div class="table-wrap"><table><thead><tr>${config.columns.map(([field, label]) => `<th aria-sort="${sortState.field === field ? (sortState.direction === 1 ? "ascending" : "descending") : "none"}"><button class="sort-button" data-sort-field="${field}">${label}<span>${sortState.field === field ? (sortState.direction === 1 ? "↑" : "↓") : "↕"}</span></button></th>`).join("")}<th>Aksi</th></tr></thead><tbody>${pageRows.length ? pageRows.map((item, index) => {
      const firstCol = config.columns[0][0];
      return `<tr>${config.columns.map(([field], colIndex) => {
        let value = item[field];
        if (key === "classes") value = displayValue(key, field, value);
        if (key === "schedules" && field === "class") value = classLabel(item.class);
        if (key === "schedules" && field === "room") value = roomName(item.room);
        if (key === "schedules" && field === "start") value = `${item.start} – ${item.end}`;
        if (colIndex === 0) return `<td><div class="cell-primary"><span class="tiny-avatar">${esc(initials(String(item[firstCol])))}</span><strong>${esc(value)}</strong></div></td>`;
        if (key === "classes" && field === "course") return `<td><strong>${esc(value)}</strong><span class="muted-line">${esc(item.course)}</span></td>`;
        if (key === "schedules" && field === "class") return `<td><strong>${esc(value)}</strong></td>`;
        return `<td>${esc(value)}</td>`;
      }).join("")}<td><div class="table-actions"><button class="action-btn" title="Edit" aria-label="Edit ${esc(modules[key].singular)}" data-action="edit" data-module="${key}" data-id="${esc(item.id)}">✎</button><button class="action-btn delete" title="Hapus" aria-label="Hapus ${esc(modules[key].singular)}" data-action="delete" data-module="${key}" data-id="${esc(item.id)}">×</button></div></td></tr>`;
    }).join("") : `<tr><td colspan="${config.columns.length + 1}"><div class="empty-state"><span>⌕</span>Tidak ada data yang cocok.</div></td></tr>`}</tbody></table></div>
    <div class="table-footer"><span>Menampilkan ${total ? (tablePage - 1) * PAGE_SIZE + 1 : 0}–${Math.min(tablePage * PAGE_SIZE, total)} dari ${total} data</span>
      <div class="pagination"><button class="page-button" data-page="${tablePage - 1}" ${tablePage <= 1 ? "disabled" : ""} aria-label="Halaman sebelumnya">‹</button><span>Halaman ${tablePage} dari ${totalPages}</span><button class="page-button" data-page="${tablePage + 1}" ${tablePage >= totalPages ? "disabled" : ""} aria-label="Halaman berikutnya">›</button></div></div>`;
  }
  function renderAdminKrs() {
    let rows = data.krs.slice();
    if (krsSemesterFilter === "current") rows = rows.filter(item => item.semesterId === data.currentSemesterId);
    else if (krsSemesterFilter !== "all") rows = rows.filter(item => item.semesterId === krsSemesterFilter);
    if (krsStatusFilter !== "all") rows = rows.filter(item => item.status.toLowerCase() === krsStatusFilter);
    if (search.trim()) rows = rows.filter(item => `${item.id} ${item.student} ${studentName(item.student)} ${classLabel(item.class)} ${item.status}`.toLowerCase().includes(search.toLowerCase()));
    if (sortState.field) {
      rows.sort((left, right) => {
        const sortValue = item => {
          const klass = byId("classes", item.class) || {};
          const course = byId("courses", klass.course) || {};
          if (sortState.field === "studentName") return studentName(item.student);
          if (sortState.field === "courseName") return course.name || "";
          if (sortState.field === "className") return klass.name || "";
          if (sortState.field === "credits") return course.credits || "";
          return item[sortState.field] || "";
        };
        return String(sortValue(left)).localeCompare(String(sortValue(right)), "id", { numeric: true }) * sortState.direction;
      });
    }
    const active = rows.filter(item => item.status === "Aktif").length;
    const totalCredits = rows.filter(item => item.status === "Aktif").reduce((sum, item) => sum + Number(byId("courses", byId("classes", item.class)?.course)?.credits || 0), 0);
    return `${renderHeading("Data KRS Mahasiswa", "Pantau mata kuliah yang diambil mahasiswa pada semester berjalan.")}
      <div class="krs-grid"><article class="krs-stat"><small>Total pengambilan</small><strong>${rows.length} <em>entri KRS</em></strong></article>
      <article class="krs-stat"><small>Status aktif</small><strong>${active} <em>pengambilan</em></strong></article>
      <article class="krs-stat"><small>Total SKS aktif</small><strong>${totalCredits} <em>SKS tercatat</em></strong></article></div>
      <section class="card table-card"><div class="table-toolbar"><h3>Daftar KRS</h3><div class="table-controls">
      <select class="control" data-krs-semester aria-label="Filter semester"><option value="current" ${krsSemesterFilter === "current" ? "selected" : ""}>Semester aktif</option><option value="all" ${krsSemesterFilter === "all" ? "selected" : ""}>Semua semester</option>${data.semesters.map(item => `<option value="${esc(item.id)}" ${krsSemesterFilter === item.id ? "selected" : ""}>${esc(item.name)}</option>`).join("")}</select>
      <select class="control" data-krs-status aria-label="Filter status"><option value="all" ${krsStatusFilter === "all" ? "selected" : ""}>Semua status</option><option value="aktif" ${krsStatusFilter === "aktif" ? "selected" : ""}>Aktif</option><option value="tidak aktif" ${krsStatusFilter === "tidak aktif" ? "selected" : ""}>Tidak Aktif</option></select>
      <div class="search-box"><span>⌕</span><input class="control" data-search placeholder="Cari nama, NIM, mata kuliah..." value="${esc(search)}"></div></div></div>
      ${renderKrsAdminTable(rows)}</section>`;
  }
  function renderKrsAdminTable(rows) {
    const columns = [["studentName", "Mahasiswa"], ["courseName", "Mata Kuliah"], ["className", "Kelas"], ["credits", "SKS"], ["date", "Tanggal diambil"], ["status", "Status"]];
    const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
    tablePage = Math.min(tablePage, totalPages);
    const pageRows = rows.slice((tablePage - 1) * PAGE_SIZE, tablePage * PAGE_SIZE);
    return `<div class="table-wrap"><table><thead><tr>${columns.map(([field, label]) => `<th aria-sort="${sortState.field === field ? (sortState.direction === 1 ? "ascending" : "descending") : "none"}"><button class="sort-button" data-sort-field="${field}">${label}<span>${sortState.field === field ? (sortState.direction === 1 ? "↑" : "↓") : "↕"}</span></button></th>`).join("")}</tr></thead><tbody>${pageRows.length ? pageRows.map(item => {
      const klass = byId("classes", item.class) || {};
      const course = byId("courses", klass.course) || {};
      return `<tr><td><div class="cell-primary"><span class="tiny-avatar">${esc(initials(studentName(item.student)))}</span><span><strong>${esc(studentName(item.student))}</strong><span class="muted-line">${esc(item.student)}</span></span></div></td>
        <td><strong>${esc(course.name)}</strong></td><td>${esc(klass.name || "—")}</td><td>${esc(course.credits)} SKS</td><td>${esc(item.date)}</td>
        <td><span class="badge ${item.status === "Aktif" ? "badge-green" : "badge-red"}">${esc(item.status)}</span></td></tr>`;
    }).join("") : `<tr><td colspan="6"><div class="empty-state"><span>▤</span>Belum ada data KRS.</div></td></tr>`}</tbody></table></div>
      <div class="table-footer"><span>Menampilkan ${rows.length ? (tablePage - 1) * PAGE_SIZE + 1 : 0}–${Math.min(tablePage * PAGE_SIZE, rows.length)} dari ${rows.length} entri · ${esc(CURRENT_SEMESTER)}</span><div class="pagination"><button class="page-button" data-page="${tablePage - 1}" ${tablePage <= 1 ? "disabled" : ""} aria-label="Halaman sebelumnya">‹</button><span>Halaman ${tablePage} dari ${totalPages}</span><button class="page-button" data-page="${tablePage + 1}" ${tablePage >= totalPages ? "disabled" : ""} aria-label="Halaman berikutnya">›</button></div></div>`;
  }

  function openForm(module, id = "") {
    const config = modules[module];
    const item = id ? byId(module, id) : {};
    if (!config) return;
    const fields = config.fields.map(([name, label, type, source]) => {
      const value = item?.[name] ?? (name === "semesterId" ? data.currentSemesterId : "");
      const inputId = `${module}-${name}`;
      const readonly = id && (name === "id" || (module === "rooms" && name === "code")) ? "readonly" : "";
      const required = ["email", "year", "programId"].includes(name) ? "" : "required";
      const max = name === "credits" ? 127 : name === "capacity" ? (module === "classes" ? 1000 : 2147483647) : name === "year" ? 2155 : "";
      const min = name === "year" ? 1901 : ["credits", "capacity"].includes(name) ? 1 : "";
      let input;
      if (type === "select") {
        const options = data[source].map(option => {
          let optionLabel = `${option.name || option.id} · ${option.id}`;
          if (source === "classes") optionLabel = classLabel(option.id);
          if (source === "rooms") optionLabel = `${option.name} · ${option.code}`;
          if (source === "programs") optionLabel = `${option.name} · ${option.code}`;
          if (source === "semesters") optionLabel = option.name;
          return `<option value="${esc(option.id)}" ${String(value) === String(option.id) ? "selected" : ""}>${esc(optionLabel)}</option>`;
        }).join("");
        input = `<select id="${inputId}" class="control" name="${name}" ${required}><option value="">Pilih ${label.toLowerCase()}</option>${options}</select>`;
      } else if (type === "select-days") {
        input = `<select id="${inputId}" class="control" name="${name}" ${required}><option value="">Pilih hari</option>${DAYS.map(day => `<option ${value === day ? "selected" : ""}>${day}</option>`).join("")}</select>`;
      } else input = `<input id="${inputId}" class="control" type="${type}" name="${name}" value="${esc(value)}" ${readonly} ${min ? `min="${min}"` : ""} ${max ? `max="${max}"` : ""} ${required}>`;
      return `<div class="field"><label for="${inputId}">${label}${required ? '<span class="required-mark" aria-hidden="true"> *</span>' : ""}</label>${input}</div>`;
    }).join("");
    document.getElementById("modal-root").innerHTML = `<div class="modal-backdrop"><section class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title">
      <header class="modal-head"><h3 id="modal-title">${id ? "Edit" : "Tambah"} ${config.singular}</h3><button class="modal-close" data-action="close-modal" aria-label="Tutup">×</button></header>
      <form data-form-module="${module}" data-edit-id="${esc(id)}"><div class="modal-body"><div class="form-grid">${fields}</div></div>
      <footer class="modal-foot"><button type="button" class="btn btn-secondary" data-action="close-modal">Batal</button><button class="btn btn-primary" type="submit">Simpan data</button></footer></form></section></div>`;
  }
  function toast(message, type = "success") {
    const root = document.getElementById("toast-root");
    const el = document.createElement("div");
    const tone = type === true ? "error" : type;
    el.className = `toast ${["error", "warning", "info"].includes(tone) ? tone : ""}`;
    el.setAttribute("role", tone === "error" ? "alert" : "status");
    el.textContent = message;
    root.appendChild(el);
    const id = ++toastId;
    window.setTimeout(() => {
      el.classList.add("toast-exit");
      window.setTimeout(() => el.remove(), 220);
    }, 3200 + (id % 2) * 100);
  }
  function navigate(next) {
    view = next;
    search = "";
    dayFilter = "Semua";
    tablePage = 1;
    sortState = { field: "", direction: 1 };
    mobileNavOpen = false;
    render();
  }
  async function handleAction(action, target) {
    if (action === "toggle-theme") {
      isDarkMode = !isDarkMode;
      localStorage.setItem("ruangkuliah-theme-v1", isDarkMode ? "dark" : "light");
      render();
    } else if (action === "logout") {
      await request("/api/logout", { method: "POST" });
      window.location.assign("/");
    } else if (action === "toggle-nav") {
      mobileNavOpen = !mobileNavOpen;
      render();
    } else if (action === "close-nav") {
      mobileNavOpen = false;
      render();
    } else if (action === "add") {
      openForm(target.dataset.module);
    } else if (action === "edit") {
      openForm(target.dataset.module, target.dataset.id);
    } else if (action === "close-modal") {
      document.getElementById("modal-root").innerHTML = "";
    } else if (action === "delete") {
      const { module, id } = target.dataset;
      const label = modules[module].singular.toLowerCase();
      if (!window.confirm(`Hapus ${label} ${id}? Data yang terhubung mungkin ikut terdampak.`)) return;
      await request(`/api/admin/${module}/${encodeURIComponent(id)}`, { method: "DELETE" });
      await refreshData();
      render();
      toast(`${modules[module].singular} berhasil dihapus.`);
    } else if (action === "enroll") {
      const klass = byId("classes", target.dataset.id);
      if (!klass) return;
      const student = currentStudent();
      const already = activeKrs(student.id).some(item => byId("classes", item.class)?.course === klass.course);
      if (already) return toast("Mata kuliah ini sudah ada di KRS.", true);
      if (enrolledCount(klass.id) >= Number(klass.capacity)) return toast("Kuota kelas sudah penuh.", true);
      await request("/api/krs", { method: "POST", body: JSON.stringify({ classId: klass.id }) });
      await refreshData();
      render();
      toast("Mata kuliah berhasil ditambahkan ke KRS.");
    } else if (action === "drop-krs") {
      const record = data.krs.find(item => item.id === target.dataset.id);
      if (!record || !window.confirm(`Batalkan ${classLabel(record.class)} dari KRS?`)) return;
      await request(`/api/krs/${encodeURIComponent(record.id)}`, { method: "DELETE" });
      await refreshData();
      render();
      toast("Mata kuliah berhasil dibatalkan.");
    }
  }
  document.addEventListener("click", event => {
    if (event.target.classList.contains("modal-backdrop")) {
      handleAction("close-modal", event.target);
      return;
    }
    const viewTarget = event.target.closest("[data-view]");
    if (viewTarget) {
      navigate(viewTarget.dataset.view);
      return;
    }
    const dayTarget = event.target.closest("[data-day]");
    if (dayTarget) {
      dayFilter = dayTarget.dataset.day;
      render();
      return;
    }
    const sortTarget = event.target.closest("[data-sort-field]");
    if (sortTarget) {
      const field = sortTarget.dataset.sortField;
      sortState = { field, direction: sortState.field === field ? -sortState.direction : 1 };
      tablePage = 1;
      render();
      return;
    }
    const pageTarget = event.target.closest("[data-page]");
    if (pageTarget) {
      tablePage = Math.max(1, Number(pageTarget.dataset.page) || 1);
      render();
      return;
    }
    const actionTarget = event.target.closest("[data-action]");
    if (actionTarget) {
      if (busyActions.has(actionTarget)) return;
      busyActions.add(actionTarget);
      const originalMarkup = actionTarget.innerHTML;
      actionTarget.disabled = true;
      actionTarget.setAttribute("aria-busy", "true");
      actionTarget.innerHTML = `<span class="spinner" aria-hidden="true"></span>`;
      handleAction(actionTarget.dataset.action, actionTarget).catch(error => toast(error.message, true)).finally(() => {
        busyActions.delete(actionTarget);
        if (actionTarget.isConnected) {
          actionTarget.disabled = false;
          actionTarget.removeAttribute("aria-busy");
          actionTarget.innerHTML = originalMarkup;
        }
      });
    }
  });
  document.addEventListener("pointerdown", event => {
    if (!(event.target instanceof Element) || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const button = event.target.closest("button, .btn");
    if (!button || button.disabled) return;
    const bounds = button.getBoundingClientRect();
    const ripple = document.createElement("span");
    ripple.className = "ripple";
    ripple.style.left = `${event.clientX - bounds.left}px`;
    ripple.style.top = `${event.clientY - bounds.top}px`;
    button.appendChild(ripple);
    window.setTimeout(() => ripple.remove(), 500);
  });
  document.addEventListener("input", event => {
    if (event.target.matches("[data-search]")) {
      const cursor = event.target.selectionStart;
      search = event.target.value;
      tablePage = 1;
      render();
      const input = document.querySelector("[data-search]");
      if (input) { input.focus(); input.setSelectionRange(cursor, cursor); }
    }
  });
  document.addEventListener("change", event => {
    if (event.target.matches("[data-krs-semester]")) {
      krsSemesterFilter = event.target.value;
      render();
    } else if (event.target.matches("[data-student-krs-semester]")) {
      studentKrsSemesterFilter = event.target.value;
      render();
    } else if (event.target.matches("[data-krs-status]")) {
      krsStatusFilter = event.target.value;
      render();
    }
  });
  document.addEventListener("submit", async event => {
    const form = event.target.closest("[data-form-module]");
    if (!form) return;
    event.preventDefault();
    const module = form.dataset.formModule;
    const editId = form.dataset.editId;
    const values = Object.fromEntries(new FormData(form).entries());
    const duplicate = values.id && data[module].some(row => row.id === values.id && row.id !== editId);
    if (duplicate) {
      toast(`ID ${values.id} sudah digunakan. Gunakan ID yang berbeda.`, true);
      return;
    }
    if (module === "schedules" && values.start >= values.end) {
      toast("Jam selesai harus setelah jam mulai.", true);
      return;
    }
    if (module === "classes" && editId && Number(values.capacity) < enrolledCount(editId)) {
      toast("Kapasitas tidak boleh lebih kecil dari jumlah mahasiswa yang sudah terdaftar.", true);
      return;
    }
    const submit = form.querySelector('[type="submit"]');
    const submitLabel = submit.innerHTML;
    submit.disabled = true;
    submit.setAttribute("aria-busy", "true");
    submit.innerHTML = `<span class="spinner" aria-hidden="true"></span> Menyimpan…`;
    try {
      const route = editId
        ? `/api/admin/${module}/${encodeURIComponent(editId)}`
        : `/api/admin/${module}`;
      await request(route, {
        method: editId ? "PUT" : "POST",
        body: JSON.stringify(values)
      });
      await refreshData();
      document.getElementById("modal-root").innerHTML = "";
      render();
      toast(`${modules[module].singular} berhasil ${editId ? "diperbarui" : "ditambahkan"}.`);
    } catch (error) {
      toast(error.message || "Data gagal disimpan.", true);
      if (submit.isConnected) {
        submit.disabled = false;
        submit.removeAttribute("aria-busy");
        submit.innerHTML = submitLabel;
      }
    }
  });
  initialize();
})();
