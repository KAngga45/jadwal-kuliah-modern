# RuangKuliah

Portal akademik dengan landing page, halaman login terpisah, antarmuka HTML/CSS/JavaScript, dan backend Node.js/Express. Backend membaca dan memperbarui database MariaDB/MySQL `db_jadwal_kuliah` milik aplikasi lama; data akademik tidak disalin ke `localStorage`.

## Prasyarat

- Node.js LTS 20 atau lebih baru.
- XAMPP MariaDB/MySQL aktif.
- Database `db_jadwal_kuliah` lama tersedia dan memiliki tabel aplikasi.

## Menjalankan di Windows

1. Pastikan MySQL XAMPP aktif.
2. Konfigurasi lokal `backend\.env` sudah disiapkan untuk koneksi database aplikasi lama. Sesuaikan jika kredensial MySQL berbeda. Jangan bagikan file ini.
3. Buka terminal baru pada folder `backend` dan jalankan:

   ```powershell
   npm.cmd install
   npm.cmd start
   ```

4. Buka `http://127.0.0.1:3100` untuk landing page. Pilih **Masuk** untuk membuka `/login`; setelah autentikasi berhasil, portal terbuka di `/portal`.

Node.js dipasang untuk pengguna Windows saat penyiapan. Jika `node` atau `npm` belum dikenali di terminal, mulai ulang VS Code agar PATH terbaru termuat.

## Data dan akses

- Backend mengakses tabel mahasiswa, dosen, program studi, mata kuliah, ruangan, semester, kelas, jadwal, KRS, dan akun yang sudah ada.
- Login memakai username/password lama dan memverifikasi hash password PHP yang tersimpan; password tidak dipindahkan atau ditampilkan ke browser.
- Akun admin lama menggunakan username `admin`; password-nya tetap password yang sudah ditetapkan sebelumnya dan tidak dapat diketahui dari hash. Aplikasi baru tidak membuat password admin bawaan.
- Endpoint administrasi dibatasi untuk akun admin. Data mahasiswa dibatasi ke akun yang sedang masuk; pengambilan KRS divalidasi lagi oleh backend.
- Data tetap berada di database MySQL XAMPP (`C:\xampp\mysql\data`); ekspor/cadangkan database sebelum mengelola data produksi.
- Server hanya listen di `127.0.0.1` dan konfigurasi sesi bawaan ditujukan untuk pemakaian lokal, bukan deployment publik.
