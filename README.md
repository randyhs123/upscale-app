# Upscale

Tool private untuk memperbesar foto melalui Topaz di Replicate. Dibuat untuk layar ponsel dan tablet.

## Menjalankan lokal

```bash
npm ci
cp .env.example .env.local
npm run dev
```

Isi variable berikut di `.env.local`:

```text
REPLICATE_API_TOKEN=<token Replicate>
REPLICATE_IMAGE_MODEL=topazlabs/image-upscale
APP_ACCESS_CODE=<kode akses pribadi>
APP_AUTH_SECRET=<string acak minimal 32 karakter>
```

Saat development lokal, foto dikirim langsung ke Replicate dan Vercel Blob tidak diperlukan. Jalur direct upload hanya aktif ketika `NODE_ENV` bukan production.

## Deploy ke Vercel

1. Import repository ke Vercel.
2. Buat Vercel Blob store dan pastikan `BLOB_READ_WRITE_TOKEN` tersedia.
3. Tambahkan semua environment variable berikut pada Production dan Preview:

   ```text
   REPLICATE_API_TOKEN=<token Replicate>
   REPLICATE_IMAGE_MODEL=topazlabs/image-upscale
   BLOB_READ_WRITE_TOKEN=<token dari Vercel Blob>
   APP_ACCESS_CODE=<kode akses pribadi>
   APP_AUTH_SECRET=<string acak minimal 32 karakter>
   CRON_SECRET=<secret untuk cleanup terjadwal>
   ```

4. Deploy, lalu uji login, upload foto, cancel, dan refresh saat job berjalan.

Production menolak konfigurasi auth yang tidak lengkap. Jangan gunakan token Replicate sebagai kode akses atau sebagai `APP_AUTH_SECRET`.

## Cara kerja file

1. Browser meminta client upload token yang dibatasi MIME type dan ukuran foto.
2. Browser mengunggah foto langsung ke Vercel Blob.
3. Server membuat prediction Replicate secara asynchronous.
4. Browser mengecek status secara berkala dan dapat membatalkan job.
5. Input Blob dihapus ketika job selesai atau dibatalkan.
6. Untuk kasus browser tertutup, jaringan terputus, atau request gagal, jalankan scheduled orphan cleanup berdasarkan umur file di Blob. Jangan mengandalkan browser sebagai satu-satunya mekanisme cleanup.
7. Cleanup source Blob terjadwal berjalan melalui `vercel.json` setiap hari. Set `CRON_SECRET` pada Vercel agar endpoint cleanup dapat dipanggil oleh Cron.
8. URL output Replicate dapat kedaluwarsa; unduh hasil segera atau tambahkan storage permanen bila arsip diperlukan.

## Batas MVP

- Foto: JPG, PNG, WebP, maksimum 30 MB.
- Pilihan upscale: 2×, 4×, dan 6×.
- Rate limit aplikasi saat ini bersifat best-effort per runtime. Untuk deployment multi-instance, tambahkan rate limiter berbasis Redis/edge/WAF.
- Trial Topaz di Replicate terbatas. Jika kuota habis, Replicate meminta kredit.
