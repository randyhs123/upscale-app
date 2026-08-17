# Upscale by Harun Studio

Tool private untuk memperbesar foto menggunakan Real-ESRGAN di Replicate. Hasil upscale disimpan permanen pada disk VPS dan hanya dapat diakses setelah login.

## Menjalankan lokal

```bash
npm ci
cp .env.example .env.local
npm run dev
```

Environment variable wajib:

```text
REPLICATE_API_TOKEN=<token Replicate>
REPLICATE_IMAGE_VERSION=1b976a4d456ed9e4d1a846597b7614e79eadad3032e9124fa63859db0fd59b56
APP_ACCESS_CODE=<kode akses pribadi>
APP_AUTH_SECRET=<string acak minimal 32 karakter>
MEDIA_STORAGE_DIR=/var/lib/upscale-app/media
MEDIA_STORAGE_LIMIT_GB=10
```

Untuk development, `MEDIA_STORAGE_DIR` dapat diarahkan ke folder lokal atau dibiarkan kosong agar memakai `data/media`.

## Deploy VPS

Aplikasi production berjalan sebagai satu proses Next.js di `127.0.0.1:3003`, dikelola PM2 dan diteruskan oleh Nginx.

```bash
npm ci
npm run build
pm2 start ecosystem.config.cjs
pm2 save
```

Gunakan HTTPS di reverse proxy dan jangan membuka port 3003 melalui firewall publik.

## Alur file

1. Browser mengirim foto ke server setelah login.
2. Server meneruskan foto ke Real-ESRGAN sebagai data URI.
3. Browser memeriksa status prediction Replicate secara berkala.
4. Setelah sukses, server menyalin output Replicate ke `MEDIA_STORAGE_DIR`.
5. Library membaca metadata JSON dan file gambar dari disk VPS.
6. Penghapusan satu foto atau seluruh Library menghapus file dan metadata terkait.

## Batas

- Format: JPG, PNG, WebP, maksimal 30 MB.
- Skala: 2×, 4×, dan 6×.
- Batas Library default: 10 GB, dapat diubah melalui `MEDIA_STORAGE_LIMIT_GB`.
- Rate limit bersifat in-memory dan ditujukan untuk satu proses PM2.
- Backup folder `MEDIA_STORAGE_DIR` diperlukan bila hasil harus dapat dipulihkan setelah kerusakan disk.
