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
| `APP_URL` | Canonical HTTPS custom domain (e.g. `https://app.hakeem-ai.com`) | Config |
| `SUPER_ADMIN_EMAIL` | Platform owner email for SaaS console bootstrap | Config |
| `GCS_MEDICAL_BUCKET` | Optional private GCS bucket name for external binary medical objects | Config |
| `GCP_HEALTHCARE_DICOM_STORE` | Optional Cloud Healthcare API DICOMweb store URI | Config |

---

## 3. Build, Containerize & Deploy to Cloud Run

### A. Local / CI Production Verification
```bash
npm ci
npm run lint
npm run build
npx tsx --test src/utils/clinicalLogic.test.ts src/specialties/registry.test.ts src/utils/aiGovernanceLogic.test.ts
```

### B. Deploy Container to Google Cloud Run (`europe-west1`)
```bash
gcloud builds submit --tag europe-west1-docker.pkg.dev/$PROJECT_ID/hakeem/hakeem-ai:2.0.0

gcloud run deploy hakeem-ai-prod \
  --image europe-west1-docker.pkg.dev/$PROJECT_ID/hakeem/hakeem-ai:2.0.0 \
  --region europe-west1 \
  --platform managed \
  --port 3000 \
  --add-cloudsql-instances $PROJECT_ID:europe-west1:$CLOUDSQL_INSTANCE \
  --set-secrets "GEMINI_API_KEY=GEMINI_API_KEY:latest,SQL_PASSWORD=SQL_PASSWORD:latest" \
  --set-env-vars "NODE_ENV=production,APP_URL=https://app.hakeem-ai.com"
```

### C. Health Check & Custom Domain
- Cloud Run startup/liveness probe targets `GET /api/health` (`HTTP 200 {"status":"healthy"}`).
- Map custom domain (`app.hakeem-ai.com`) via Cloud Run Domain Mappings or Global External Application Load Balancer with Google-managed TLS certificates and Cloud Armor rate limiting.
- Portable Deployment: Because `server.ts` runs standard Node.js + Express + `pg`, the exact same `Dockerfile` runs unchanged on any Docker-compatible VPS with managed PostgreSQL 15+.
