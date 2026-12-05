# QUIZ ARENA

QUIZ ARENA adalah proyek permainan kuis langsung berbahasa Indonesia untuk dimainkan bersama teman. Versi awal ini menggunakan arsitektur peer-to-peer dari proyek open-source QuizParty sebagai fondasi.

## Status saat ini

- Halaman awal, pustaka kuis, editor pertanyaan, host, dan pemain sudah diimpor sebagai fondasi.
- Contoh kuis awal menggunakan bahasa Indonesia.
- Kuis tersimpan di penyimpanan lokal browser.
- Skor dan podium hanya berlaku selama satu sesi permainan; belum ada leaderboard global/permanen.
- Belum ada akun, database, atau sistem iklan.
- Belum siap diluncurkan untuk penggunaan anak-anak secara publik. Perlu pengujian, audit keamanan, privasi, aksesibilitas, dan kepatuhan kebijakan iklan terlebih dahulu.

## Cara kerja dan batasan

Pembuat permainan membuka ruang dari browser; perangkat pemain terhubung langsung menggunakan WebRTC melalui PeerJS. Tab pembuat permainan harus tetap terbuka selama sesi berlangsung. Koneksi membutuhkan internet dan dapat gagal pada jaringan yang memblokir WebRTC. Fondasi sumber menyebut pengujian pada kelompok berukuran kelas (puluhan pemain), bukan ribuan pemain.

Jangan gunakan nama lengkap, nomor telepon, alamat, atau data pribadi siswa. Gunakan nama panggilan. Jangan menambahkan iklan atau mengumpulkan data anak sebelum kebijakan privasi, persetujuan yang diperlukan, dan kebijakan platform ditinjau.

## Menjalankan secara lokal

Tidak memerlukan proses build. Sajikan folder ini melalui server web lokal, lalu buka alamat lokal di browser. Untuk menguji dari perangkat lain, situs perlu dapat diakses melalui HTTPS atau jaringan lokal yang sesuai.

## Atribusi dan lisensi

Fondasi kode diadaptasi dari **QuizParty** oleh Arvind Froiland dan kontributor, https://github.com/arvindfroi/quizparty. Kode sumber tersebut dilisensikan di bawah MIT. Berkas `LICENSE` asli dipertahankan; pemberitahuan hak cipta dan teks lisensi wajib disertakan pada salinan atau bagian substansial perangkat lunak.

QUIZ ARENA adalah proyek independen dan tidak berafiliasi dengan Kahoot! maupun QuizParty.
