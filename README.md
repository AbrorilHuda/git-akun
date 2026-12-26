<p align="center">
  <img src="images/icon.png" alt="Git Akun Icon" width="112" height="112" />
</p>

<h1 align="center">Git Akun</h1>

<p align="center">
  Extension VS Code &amp; Antigravity untuk mengatur <strong>akun push</strong> dan <strong>akun commit</strong> GitHub per repo langsung dari status bar — tanpa mengetik perintah Git manual.
</p>

---

## Kenapa Git Akun?

Di Windows, bekerja dengan banyak akun GitHub (pribadi, kantor, atau repo kolaborasi) sering menimbulkan:
- Push ditolak (`403`) karena memakai sesi login yang salah.
- Pop-up pilih akun muncul terus-menerus.
- Author commit tidak sesuai (misalnya memblokir deploy **Vercel Hobby** pada repo private).

**Git Akun** memisahkan konfigurasi **push** dan **commit** secara **lokal per repo**, sehingga pengaturan `--global` di komputer Anda tetap aman.

| Jenis Akun | Setting Git (`--local`) | Fungsi |
| --- | --- | --- |
| **Akun push** | `credential.https://github.com.username` | Login untuk `push`, `pull`, dan `fetch` |
| **Akun commit** | `user.name`, `user.email` | Author dan committer pada commit baru |

---

## Fitur Utama

- **Kelola akun (F1–F3):** tambah, ubah, dan hapus akun (label, username GitHub, nama commit, email commit) langsung dari editor. Bisa diakses lewat menu status bar (`Kelola akun (ubah / hapus)`) atau Command Palette.
- **Pisah akun push & commit (F4):** pilih akun push dan akun commit secara terpisah (bawaan: sama). Bagian `username@` pada URL remote HTTPS (`origin` & `pushurl`) dibersihkan otomatis saat menerapkan akun.
- **Status bar informatif (F5):** menampilkan label akun aktif, atau `Push: A / Commit: B` jika sengaja berbeda. Klik status bar untuk membuka menu cepat.
- **Info repo (F6):** lihat pemilik, nama repo, akun aktif, serta daftar author dan jumlah commit (`git shortlog -sne --all`).
- **Saran akun otomatis (F7):** muncul sekali per repo saat pemilik `origin` cocok dengan salah satu akun tersimpan. Tidak pernah diterapkan tanpa konfirmasi.
- **Peringatan drift (F8):** menandai status bar dengan `⚠️` saat konfigurasi lokal berbeda dari akun pilihan (atau setelah akun diubah), lengkap dengan tombol **Terapkan ulang**.
- **Reset repo (F9):** mengembalikan `user.name`, `user.email`, credential username, dan URL remote persis seperti sebelum diatur extension.
- **Perbaiki login (F10):** logout akun push dari Git Credential Manager (GCM) lalu login ulang setelah konfirmasi.

---

## Mulai Cepat

1. Klik status bar **Git Akun** (kiri bawah) atau tekan `Ctrl+Shift+P` → **`Git Akun: Tambah Akun`**.
2. Isi 4 data: **Label**, **Username GitHub**, **Nama commit**, dan **Email commit**.
3. Buka repo GitHub Anda → klik status bar → pilih **Akun Push** → pilih **Akun Commit**.
4. Pada push pertama per akun, login lewat pop-up **Git Credential Manager**. Push berikutnya tidak akan meminta pilih akun lagi.

> **Catatan:** Daftar akun disimpan di `globalState` milik masing-masing editor, jadi VS Code dan Antigravity diisi sendiri-sendiri.

---

## Daftar Perintah

| Command ID | Judul |
| --- | --- |
| `gitAkun.addAccount` | Git Akun: Tambah Akun |
| `gitAkun.manageAccounts` | Git Akun: Kelola Akun |
| `gitAkun.switch` | Git Akun: Pilih Akun Repo Ini |
| `gitAkun.repoInfo` | Git Akun: Info Repo |
| `gitAkun.fixLogin` | Git Akun: Perbaiki Login |
| `gitAkun.reset` | Git Akun: Reset Repo Ini |

---

## Persyaratan

- **Windows** dengan **Git** dan **Git Credential Manager (GCM)** terpasang.
- **VS Code** atau **Antigravity** (basis VS Code `>= 1.85.0`).
- Remote `origin` HTTPS di `github.com`. Jika memakai SSH, extension akan menawarkan untuk mengubahnya ke HTTPS setelah konfirmasi.

---

## Pemasangan dari `.vsix`

1. Buka halaman **Releases** di repository GitHub ini dan unduh file `.vsix` versi terbaru (misalnya `git-akun-0.1.0.vsix`).
2. Buka panel **Extensions** (`Ctrl+Shift+X`) di VS Code atau Antigravity.
3. Klik ikon **`...`** (More Actions) di kanan atas → **`Install from VSIX...`**.
4. Pilih file `.vsix` yang sudah diunduh.

Atau lewat terminal (untuk VS Code):
```powershell
code --install-extension git-akun-0.1.0.vsix
```

---

## Pengembangan & Pengujian

Di Windows PowerShell (jika `npm.ps1` diblokir ExecutionPolicy), gunakan `npm.cmd`:

```powershell
npm.cmd install
npm.cmd run compile
npm.cmd test
```

### Debug (`F5`)
Buka folder project ini di VS Code lalu tekan **`F5`** untuk menjalankan **Extension Development Host**. Tekan **`Ctrl+Shift+F5`** untuk memuat ulang setelah mengubah kode.

### Membuat Paket `.vsix`

Sebelum memaketkan, pastikan nilai `engines.vscode` di `package.json` tidak lebih baru dari basis versi VS Code di Antigravity (*Help → About*).

```powershell
npm.cmd run compile
npx.cmd @vscode/vsce package --no-dependencies --allow-missing-repository
```

---

## Batasan & Pemecahan Masalah

- **`git config --global user.name` masih menampilkan akun lama?**
  Itu normal. Git Akun hanya mengubah config **`--local`** per repo (yang selalu mengalahkan `--global`). Periksa dengan `git config --local user.name` atau `git config user.name` di dalam folder repo.
- **Login lewat browser memakai akun yang salah?**
  Pastikan akun yang aktif di browser sesuai dengan akun yang dipilih, atau jalankan **`Git Akun: Perbaiki Login`**.
- **Keamanan & privasi:** tidak menyimpan/membaca/mencatat password maupun token, tidak ada telemetri, tidak ada koneksi jaringan dari kode extension, dan tidak menjalankan Git pada workspace yang belum dipercaya (Workspace Trust).
- **Cakupan host:** hanya mendukung `github.com` (belum mendukung GitLab, Bitbucket, GitHub Enterprise, atau autentikasi SSH).
- **Daftar author:** hanya mencakup riwayat commit yang sudah di-fetch secara lokal.
- **Vercel Hobby (repo private):** pastikan email author commit milik akun pemilik project; paket Hobby hanya untuk pemakaian non-komersial.
