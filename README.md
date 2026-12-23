# ReleaseTrack — UAT · Preprod · Prod Release Tracker (PWA)

A mobile-first, offline-ready Progressive Web App for tracking release progress across **UAT**, **Preprod**, and **Prod** on **Android**, **iPhone**, and desktop.

## Features

- **Environments:** Live readiness cards & filters for **UAT**, **Preprod**, and **Prod**
- **Tracked Items:** **Blockers**, **Bugs**, **Feature Releases**, and **Change Requests (CRs)** with Ticket/Ref ID, Owner, Status, Priority, Checklist, and Notes
- **Versions & Timelines:** Release versions with UAT, Preprod, and Prod Go-Live milestone tracks and animated schedule bars with a glowing **Today** line
- **Offline Excel / CSV Upload:** Upload `.xlsx`, `.csv`, or `.tsv` sheets right on your phone or desktop with auto-detected column mapping and Excel serial date conversion
- **In-Place Updates (No Reinstall):** Bump `CACHE_NAME` in `sw.js` and `?v=` query strings in `index.html`, deploy to the same HTTPS URL, and the app displays a **"New update available · Refresh"** banner while keeping all `localStorage` data intact
- **Optional Cloud Sync (Supabase):** Sync Android, iPhone, and desktop automatically via **Settings → Cloud Sync (Supabase)** using `supabase-schema.sql`

## Setting Up Optional Cloud Sync (2 Minutes)

1. Create a free project at [supabase.com](https://supabase.com).
2. Open **SQL Editor** and run `supabase-schema.sql` (or tap **Copy SQL** inside **Settings**).
3. Copy your **Project URL** and **Anon public key** from **Project Settings → API**.
4. In ReleaseTrack **Settings → Cloud Sync**, paste them, choose a hard-to-guess **Workspace Sync ID**, and tap **Connect & Sync**. Repeat with the same values on your phone!

## Pushing Fixes Without Losing Data

1. Bump `CACHE_NAME` in `sw.js` (e.g. `v4 → v5`) and `?v=` in `index.html`.
2. Deploy to the **same HTTPS URL** (GitHub Pages, Cloudflare Pages, or Netlify's existing site).
3. Open the app — tap **Refresh** on the update banner. All local and cloud data remains intact.
