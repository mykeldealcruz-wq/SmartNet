# SMARTNET — Internet Data Usage Tracker & Prediction System

SMARTNET is a full-stack web application for tracking daily internet consumption, analyzing activity breakdowns, and predicting future 7-day and 30-day data usage using a real Scikit-learn **Random Forest Regressor** trained on 5,400 usage records.

## Technology Stack

- **Frontend**: React 19, TypeScript, Tailwind CSS, Lucide Icons
- **Backend**: Python 3.11+, FastAPI, Uvicorn, Pydantic
- **Machine Learning**: Pandas, NumPy, Scikit-learn (`RandomForestRegressor`), Joblib
- **Database**: SQLite (`backend/data/smartnet.db`)

## Project Structure

- `backend/main.py` — FastAPI REST API (Authentication, Usage CRUD, Dashboard, Weekly/Monthly Forecasts, Model Evaluation)
- `backend/database.py` — SQLite schema, scrypt password hashing, parameterized queries, and session verification
- `backend/ml_model.py` — Generates 5,400 training/testing records (`backend/data/internet_usage_dataset.csv`), splits 80% train / 20% test, trains & evaluates `RandomForestRegressor`, saves `backend/artifacts/smartnet_rf_model.joblib`, and generates predictions
- `src/` — React + TypeScript frontend (`App.tsx`, `api.ts`, `types.ts`, `components/`)
- `server.ts` — Express + Vite dev/prod server bridging `/api/*` to FastAPI on port 8000

## Installation & Running Instructions

### 1. Install Python Dependencies
```bash
pip install -r requirements.txt
```

### 2. Install Node.js Dependencies
```bash
npm install
```

### 3. Run the Application (Integrated Mode)
```bash
npm run dev
```
This starts the FastAPI backend on port `8001` and serves the React application on port `3000`.

### 4. Run Backend & Frontend Separately (Optional)
Terminal 1 (FastAPI Backend):
```bash
uvicorn backend.main:app --host 127.0.0.1 --port 8001 --reload
```
Terminal 2 (React Frontend):
```bash
npx vite --port 3000 --host 0.0.0.0
```

## Demo Credentials
- **Email**: `demo@smartnet.app`
- **Password**: `Smartnet123!`

You can also register a brand-new account directly from the Sign In / Create Account screen.
