# Peaceful Place — Traditional-Modernised Restaurant Website

A privacy-first full-stack restaurant web application showcasing **traditional heritage architecture mingled with modernised glass engineering**, a **top-right three-line menu (`☰`)** for **Prebooking (Seat Availability & Booking)**, **Account**, **Basic Customer Profile**, **History (visit dates, timings, total visit count)**, and **Sign Out**, plus a **Direct Guest Concierge** communication interface backed by **AES-256-GCM Encrypted Cloud Storage**.

## Quick Start

```powershell
cd C:\Users\lodhi\.gemini\antigravity\scratch\aangan-atelier-restaurant
npm start
```

Open `http://127.0.0.1:3456` in your browser.

### Demo Guest Credentials
You can register a brand new private account or click **1-Click Demo Guest** inside **Account**:
- **Email:** `aria.mehta@aangan-guest.com`
- **Password:** `SanctumGuest#2026`

## Privacy, Security & Cloud Storage

- **At-Rest Encryption (`src/security.mjs`, `src/cloudStorage.mjs`)**: Client profiles, visit dates, dining timings, total visit counts, bookings, and concierge messages are sealed in **AES-256-GCM** authenticated envelopes with SHA-256 integrity checksums before persistence.
- **Zero-Config Cloud Vault + S3/R2 Cloud Sync**: Works out of the box using `data/cloud-vault/*.enc.json`, and supports syncing directly to any S3-compatible Cloud Object Storage bucket (AWS S3, Cloudflare R2, MinIO) via AWS SigV4 when `.env` credentials (`CLOUD_STORAGE_ENDPOINT`, `CLOUD_STORAGE_BUCKET`, `CLOUD_STORAGE_ACCESS_KEY`, `CLOUD_STORAGE_SECRET_KEY`) are provided.
- **Session & Transport Hardening**: `scrypt` salted password hashing, HMAC-SHA256 `HttpOnly; SameSite=Strict` session cookies, same-origin mutation checks, per-IP rate limiting, masked contact display by default, Discretion Mode tokens, and strict Content-Security-Policy headers.

## Running Tests

```powershell
npm test
```
