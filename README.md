# SMARTNET — Internet Data Usage Tracker & Prediction System

SMARTNET is a full-stack web application for tracking daily internet consumption, analyzing activity breakdowns, and predicting future 7-day and 30-day data usage using a real Scikit-learn **Random Forest Regressor** trained on 5,400 usage records.

## Technology Stack

- **Frontend**: React 19, TypeScript, Tailwind CSS, Lucide Icons
- **Backend**: Python 3.11+, FastAPI, Uvicorn, Pydantic
- **Machine Learning**: Pandas, NumPy, Scikit-learn (`RandomForestRegressor`), Joblib
- **Database**: SQLite (`backend/data/smartnet.db`)

## Local Installation & Running

### 1. Install Python Dependencies
```bash
pip install -r requirements.txt -r requirements-ml.txt
```
*(Vercel deployments automatically use the lightweight `requirements.txt` + pre-trained Random Forest tree artifact `backend/artifacts/smartnet_rf_trees.json.gz` so the serverless function stays well under 250 MB.)*

### 2. Install Node.js Dependencies
```bash
npm install
```

### 3. Run the Application (Integrated Mode)
```bash
npm run dev
```
This starts the FastAPI backend on port `8001` and serves the React application on port `3000`.

## Deploying Anywhere (All Web Hosting Platforms)

1. **Vercel**: Configured via `vercel.json` + `api/index.py` (routes `/api/*` to FastAPI and all frontend routes to Vite `dist/`).
2. **Render / Railway / Fly.io / VPS (Python + Built Frontend)**:
   ```bash
   pip install -r requirements.txt
   npm install && npm run build
   uvicorn backend.main:app --host 0.0.0.0 --port $PORT
   ```
   FastAPI automatically serves the compiled `dist/` frontend and `/api/*` endpoints from a single server.
3. **Docker / Cloud Run**: Use the included `Dockerfile` (`docker build -t smartnet . && docker run -p 3000:3000 smartnet`).
4. **Split Frontend + Backend Hosting** (e.g., Netlify/GitHub Pages frontend + Render backend):
   Set `VITE_API_BASE_URL` on the frontend build and `ALLOWED_ORIGINS` on the backend.

## Demo Credentials
- **Email**: `demo@smartnet.app`
- **Password**: `Smartnet123!`

You can also register a brand-new account directly from the Sign In / Create Account screen.
