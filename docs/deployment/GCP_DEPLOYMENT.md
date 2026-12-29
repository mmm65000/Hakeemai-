# HAKEEM AI 2.0 — Google Cloud Platform Deployment Architecture (`GCP_DEPLOYMENT.md`)

## 1. Target Google Cloud Stack
- **Application Runtime**: **Google Cloud Run** (stateless Node.js 22 container serving the compiled Vite SPA + `/api/*` Express backend on `PORT=3000` or `PORT=8080`).
- **Primary Database**: **Google Cloud SQL for PostgreSQL** (provisioned in `europe-west1`, private IP / Cloud SQL Auth Proxy).
- **Medical File & Image Storage**: **Private Google Cloud Storage** bucket (`Uniform bucket-level access`, zero public ACLs, V4 short-lived Signed URLs) + **Google Cloud Healthcare API** (optional DICOMweb store for multi-slice CT/MRI/CBCT PACS workloads).
- **Secrets Management**: **Google Secret Manager** (`GEMINI_API_KEY`, `SQL_PASSWORD`, `FIREBASE_SERVICE_ACCOUNT`, `GCS_SIGNING_CREDENTIALS`).
- **Environment Isolation**: Separate GCP projects or isolated service namespaces for `hakeem-dev`, `hakeem-staging`, and `hakeem-production`.

---

## 2. Environment Configuration Matrix

| Variable | Purpose | Secret Manager Required |
| :--- | :--- | :--- |
| `GEMINI_API_KEY` | Server-side `@google/genai` clinical & operational assistant calls | Yes |
| `SQL_HOST` / `SQL_DB_NAME` / `SQL_USER` | Cloud SQL PostgreSQL connection parameters | Config |
| `SQL_PASSWORD` | Cloud SQL runtime user password (`NOBYPASSRLS` recommended in prod) | Yes |
| `APP_URL` | Canonical HTTPS custom domain (`https://drhakeemai.com`) | Config |
| `SUPER_ADMIN_EMAIL` | Platform owner email for SaaS console bootstrap | Config |
| `GCS_MEDICAL_BUCKET` | Optional private GCS bucket name for external binary medical objects | Config |
| `GCP_HEALTHCARE_DICOM_STORE` | Optional Cloud Healthcare API DICOMweb store URI | Config |

---

## 3. Publishing & Binding Custom Domain (`https://drhakeemai.com`)

### A. Publish via AI Studio / Google Cloud Run
1. Click **Publish** in Google AI Studio to build (`npm run build`) and deploy the full-stack container (`npm start` -> `node server.ts`).
2. In **Google Cloud Run -> Custom Domains** (or AI Studio Custom Domain settings), map:
   - `drhakeemai.com` (apex domain -> `A` and `AAAA` records provided by Cloud Run)
   - `www.drhakeemai.com` (`CNAME` -> `ghs.googlehosted.com.`)
3. Google Cloud automatically provisions and renews the managed TLS/SSL certificate for `https://drhakeemai.com`.

### B. Authorize Domain in Firebase Authentication & Google Search Console
1. Open **Firebase Console -> Authentication -> Settings -> Authorized domains** and add:
   - `drhakeemai.com`
   - `www.drhakeemai.com`
   *(Required for Google Sign-In popup/redirect on the custom domain).*
2. Set environment variable `APP_URL=https://drhakeemai.com` (and verify `GEMINI_API_KEY` is configured in Secrets).
3. Submit `https://drhakeemai.com/sitemap.xml` in **Google Search Console** to index the Arabic & English (`?lang=en`) pages and `FAQPage` / `SoftwareApplication` structured snippets.

### C. Manual CLI Deployment Reference (`europe-west2` / `europe-west1`)
```bash
npm ci
npm run lint
npm run build

gcloud run deploy hakeem-ai-prod \
  --source . \
  --region europe-west2 \
  --platform managed \
  --port 3000 \
  --set-env-vars "NODE_ENV=production,APP_URL=https://drhakeemai.com"
```

### D. Health & SEO Endpoints
- Readiness probe: `GET https://drhakeemai.com/api/health` (`HTTP 200 {"status":"healthy"}`)
- Social share card (`1200x630`): `GET https://drhakeemai.com/og-drhakeemai.jpg`
- Search crawler files: `GET https://drhakeemai.com/robots.txt` & `GET https://drhakeemai.com/sitemap.xml`
