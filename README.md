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
APP_PUBLIC_URL=https://up.harunstudio.com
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
2. Server memeriksa format dan resolusi, menyesuaikan otomatis foto yang melewati batas aman untuk skala yang dipilih, lalu menyediakan URL input sementara berekstensi asli agar model lama tetap kompatibel tanpa mengubah file besar menjadi base64. Di local, karena Replicate tidak dapat mengakses `localhost`, input memakai data URL sebagai fallback.
3. Browser memeriksa status prediction Replicate secara berkala.
4. Setelah sukses, server menyalin output Replicate ke `MEDIA_STORAGE_DIR`.
5. Library membaca metadata JSON dan thumbnail WebP yang dibuat di server; file asli hanya dikirim saat diunduh.
6. Penghapusan satu foto atau seluruh Library menghapus file asli, thumbnail, dan metadata terkait.

## Batas

- Format: JPG, PNG, WebP, maksimal 30 MB.
- Skala: 2×, 4×, dan 6×.
- Batas resolusi proses: maksimal 25 megapiksel untuk input dan sekitar 250 megapiksel untuk perkiraan output.
- Batas Library default: 10 GB, dapat diubah melalui `MEDIA_STORAGE_LIMIT_GB`.
- Thumbnail Library maksimal 640 px dan disimpan sebagai WebP; media lama dibuatkan thumbnail saat pertama kali dibuka.
- Rate limit bersifat in-memory dan ditujukan untuk satu proses PM2.
- Backup folder `MEDIA_STORAGE_DIR` diperlukan bila hasil harus dapat dipulihkan setelah kerusakan disk.
