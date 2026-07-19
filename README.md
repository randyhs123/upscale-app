# Upscale

Tool private untuk memperbesar foto dan video melalui Topaz di Replicate. Dibuat untuk layar ponsel dan tablet.

## Menjalankan lokal

```bash
npm install
cp .env.example .env.local
npm run dev
```

Isi `REPLICATE_API_TOKEN` di `.env.local`. Jangan pernah menambahkan token ke file yang dikirim ke Git.

Saat development lokal, file dikirim langsung ke Replicate. Cukup isi `REPLICATE_API_TOKEN`; Blob tidak diperlukan. Saat deployment Vercel, app otomatis memakai Vercel Blob agar video dan file besar tidak terkena limit request Function.

## Deploy ke Vercel

1. Buat repository Git lalu import repository itu ke Vercel.
2. Di Vercel, buka **Storage** dan buat **Blob store**. Vercel menambahkan `BLOB_READ_WRITE_TOKEN` ke project.
3. Di **Settings → Environment Variables**, tambahkan:

   ```text
   REPLICATE_API_TOKEN=<token Replicate Anda>
   APP_ACCESS_CODE=<kode yang dipakai istri untuk masuk>
   APP_AUTH_SECRET=<string acak panjang, minimal 32 karakter>
   ```

4. Terapkan tiga environment variable itu pada Production dan Preview, lalu deploy.
5. Buka URL deployment dari HP/tablet dan masukkan `APP_ACCESS_CODE`.

`APP_ACCESS_CODE` dan `APP_AUTH_SECRET` membuat app private. Jangan gunakan token Replicate sebagai kode akses.

## Cara kerja file

1. Browser mengunggah file langsung ke Vercel Blob agar video tidak terkena limit body 4,5 MB Vercel Function.
2. Server membuat prediction Topaz melalui Replicate. Token hanya hidup di server.
3. Browser mengecek status sampai output siap.
4. Input di Blob dibersihkan ketika proses selesai. Hasil diunduh dari tautan output Replicate.

## Batas MVP

- Foto: JPG, PNG, WebP, maksimum 30 MB.
- Video: MP4, MOV, WebM, maksimum 250 MB.
- Video Topaz dapat membutuhkan waktu beberapa menit. Biarkan halaman tetap terbuka sampai hasil siap.
- Trial Topaz di Replicate terbatas. Jika kuota habis, Replicate meminta kredit.
