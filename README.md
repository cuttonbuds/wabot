This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

## Pemisahan Dashboard Admin dan User

Aplikasi kini punya dashboard admin (`/admin`) dan dashboard user. Pengaturan WAHA, AI, dan webhook dikelola
admin di `/admin`; nilai di environment (`WAHA_BASE_URL`, `WAHA_API_KEY`, dst.) hanya menjadi cadangan bila
pengaturan di database kosong.

### Environment baru

- `SUPABASE_SERVICE_ROLE_KEY` (hanya server): dipakai untuk mengelola akun pengguna. Jangan pernah diberi
  awalan `NEXT_PUBLIC_` dan jangan diimpor dari komponen client.

### Langkah manual di Supabase

Supabase, Authentication, Sign In / Providers: matikan opsi *Allow new users to sign up*. Akun hanya dibuat
oleh admin.

### Urutan deploy

1. Deploy kode. Sampai tabel `user_profiles` ada, API user mengembalikan 500, jadi lanjutkan langkah 2
   segera setelah deploy.
2. Jalankan migrasi di environment aplikasi yang sudah ter-deploy (mis. console container Easypanel) agar
   env produksi (WAHA, webhook, HMAC) ikut terbaca dan tersalin ke `platform_settings`.
   `npm run db:migrate-admin` untuk melihat rencana (dry-run, tidak menulis apa pun). Periksa daftar akun
   yang akan dinonaktifkan dan sesi dengan `api_url` berbeda (perlu scan QR ulang bila diaktifkan).
3. `npm run db:migrate-admin -- --apply` untuk menerapkan. Script aman dijalankan ulang: hanya kolom
   `platform_settings` yang masih kosong yang diisi, dan profil yang sudah ada tidak diubah.
4. `npm run admin:create -- --email <email> --password <password>` untuk membuat admin pertama (atau menaikkan
   akun yang sudah ada; akun Lampung Cerdas ditolak).
