# Git Akun

Extension VS Code (dan editor turunan seperti Antigravity) untuk mengatur **akun push** dan **akun commit** GitHub per repo langsung dari status bar, tanpa mengetik perintah Git manual.

## Fitur

- **Kelola akun (F1–F3):** tambah, ubah, dan hapus akun (label, username GitHub, nama commit, email commit) di `globalState` editor (terpisah antara VS Code dan Antigravity).
- **Pisah akun push & commit (F4):**
  - Akun push → `credential.https://github.com.username` (`gitakun.pushid`)
  - Akun commit → `user.name` dan `user.email` (`gitakun.commitid`)
  - Keduanya boleh berbeda secara sengaja (misalnya repo kolaborasi).
  - Bagian `username@` pada URL remote HTTPS (`origin` dan `pushurl`) dibersihkan otomatis saat menerapkan akun.
- **Status bar (F5):** menampilkan label akun aktif (atau `Push: A / Commit: B` jika berbeda). Klik untuk membuka menu pilih akun.
- **Info repo (F6):** menampilkan pemilik, nama repo, akun aktif, serta daftar author dan jumlah commit (`git shortlog -sne --all`).
- **Saran akun (F7):** muncul sekali per repo ketika pemilik `origin` cocok satu akun tersimpan. Tidak pernah diterapkan tanpa konfirmasi.
- **Peringatan (F8):** menandai `⚠️` jika konfigurasi lokal repo berubah atau akun diperbarui, dengan tombol **Terapkan ulang**.
- **Reset repo (F9):** mengembalikan konfigurasi Git dan URL remote ke kondisi sebelum diatur extension.
- **Perbaiki login (F10):** logout akun push dari Git Credential Manager (GCM) lalu login ulang setelah konfirmasi.

## Perintah

| Command | Judul |
| --- | --- |
| `gitAkun.addAccount` | Git Akun: Tambah Akun |
| `gitAkun.manageAccounts` | Git Akun: Kelola Akun |
| `gitAkun.switch` | Git Akun: Pilih Akun Repo Ini |
| `gitAkun.repoInfo` | Git Akun: Info Repo |
| `gitAkun.fixLogin` | Git Akun: Perbaiki Login |
| `gitAkun.reset` | Git Akun: Reset Repo Ini |

## Persyaratan

- Windows dengan **Git** dan **Git Credential Manager (GCM)** terpasang.
- VS Code (atau Antigravity dengan basis versi VS Code ≥ `1.85.0`).
- Remote `origin` HTTPS di `github.com`. Remote SSH akan ditawarkan untuk diubah ke HTTPS setelah konfirmasi.

## Pengembangan & Pengujian

Di Windows PowerShell (jika `npm.ps1` diblokir ExecutionPolicy), gunakan `npm.cmd`:

```powershell
npm.cmd install
npm.cmd run compile
npm.cmd test
```

Untuk mencoba langsung di **Extension Development Host**:
1. Buka folder project ini di VS Code.
2. Tekan `F5` untuk membuka jendela Extension Development Host.
3. Jalankan **Git Akun: Tambah Akun** dan uji pada repo GitHub Anda.

## Membuat Paket `.vsix` (nanti)

Sebelum memaketkan, pastikan nilai `engines.vscode` di `package.json` tidak lebih baru dari basis versi VS Code di Antigravity (*Help → About*).

```powershell
npx.cmd @vscode/vsce package
```

File `.vsix` dapat dipasang lewat **Extensions → `...` → Install from VSIX...** di VS Code dan Antigravity.

## Batasan & Catatan

- Tidak menyimpan, membaca, atau mencatat password maupun token.
- Tidak menjalankan perintah Git jika workspace belum dipercaya (Workspace Trust).
- Hanya mendukung `github.com` (belum mendukung GitLab, Bitbucket, GitHub Enterprise, atau autentikasi SSH).
- Tidak ada telemetri dan tidak ada koneksi jaringan dari kode extension.
- Saat login melalui browser, pastikan akun yang aktif di browser sesuai dengan akun yang dipilih.
- Daftar author hanya mencakup riwayat commit yang sudah di-fetch secara lokal.
- Pada Vercel Hobby (repo private), author commit harus milik akun pemilik project dan hanya untuk pemakaian non-komersial.
