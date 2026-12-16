import os
import re
import threading
from contextlib import asynccontextmanager
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Literal, Optional

from fastapi import Depends, FastAPI, Header, HTTPException, Query, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field, field_validator

from backend.database import (
    ALLOWED_ACTIVITIES,
    IS_SERVERLESS,
    create_session,
    delete_session,
    get_connection,
    get_user_by_token,
    hash_password,
    init_db,
    verify_password,
)
from backend.ml_model import load_model_and_metrics, predict_usage_horizon

EMAIL_REGEX = re.compile(r"^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$")


_bootstrapped = False
_bootstrap_lock = threading.Lock()


def ensure_initialized() -> None:
    global _bootstrapped
    if _bootstrapped:
        return
    with _bootstrap_lock:
        if not _bootstrapped:
            init_db()
            load_model_and_metrics()
            _bootstrapped = True


@asynccontextmanager
async def lifespan(_: FastAPI):
    ensure_initialized()
    yield


app = FastAPI(
    title="SMARTNET API",
    description="Internet Data Usage Tracker and Random Forest Prediction System",
    version="1.0.0",
    redirect_slashes=False,
    lifespan=lifespan,
)


@app.middleware("http")
async def bootstrap_middleware(request, call_next):
    ensure_initialized()
    return await call_next(request)

def _build_allowed_origins() -> list[str]:
    origins = {
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    }
    for env_key in ("APP_URL", "VERCEL_URL", "VERCEL_PROJECT_PRODUCTION_URL"):
        val = os.environ.get(env_key, "").strip()
        if val and not val.startswith("MY_"):
            if not val.startswith("http://") and not val.startswith("https://"):
                val = f"https://{val}"
            origins.add(val.rstrip("/"))

    extra = os.environ.get("ALLOWED_ORIGINS", "")
    for item in extra.split(","):
        cleaned = item.strip().rstrip("/")
        if cleaned.startswith("http://") or cleaned.startswith("https://"):
            origins.add(cleaned)

    return sorted(origins)


app.add_middleware(
    CORSMiddleware,
    allow_origins=_build_allowed_origins(),
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)


# ---------------------------------------------------------------------------
# Request / Response Schemas with Strict Input Validation
# ---------------------------------------------------------------------------


class RegisterRequest(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=80)
    email: str = Field(..., min_length=5, max_length=120)
    password: str = Field(..., min_length=6, max_length=128)

    @field_validator("full_name")
    @classmethod
    def clean_name(cls, v: str) -> str:
        cleaned = " ".join(v.strip().split())
        if len(cleaned) < 2:
            raise ValueError("Full name must be at least 2 characters.")
        return cleaned

    @field_validator("email")
    @classmethod
    def validate_email(cls, v: str) -> str:
        cleaned = v.strip().lower()
        if not EMAIL_REGEX.match(cleaned):
            raise ValueError("Please enter a valid email address.")
        return cleaned


class LoginRequest(BaseModel):
    email: str = Field(..., min_length=5, max_length=120)
    password: str = Field(..., min_length=1, max_length=128)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, v: str) -> str:
        cleaned = v.strip().lower()
        if not EMAIL_REGEX.match(cleaned):
            raise ValueError("Please enter a valid email address.")
        return cleaned


class UsageRecordPayload(BaseModel):
    date: str = Field(...)
    data_usage_gb: float = Field(..., gt=0, le=1000)
    hours_online: float = Field(..., gt=0, le=24)
    activity: Literal[
        "YouTube",
        "Facebook",
        "Gaming",
        "Browsing",
        "Online Classes",
        "Others",
    ]
    notes: str = Field(default="", max_length=200)

    @field_validator("date")
    @classmethod
    def validate_date(cls, v: str) -> str:
        cleaned = v.strip()
        try:
            datetime.strptime(cleaned, "%Y-%m-%d")
        except ValueError as exc:
            raise ValueError("Date must be in YYYY-MM-DD format.") from exc
        return cleaned

    @field_validator("notes")
    @classmethod
    def clean_notes(cls, v: str) -> str:
        return v.strip()


class SyncRecordsPayload(BaseModel):
    records: list[UsageRecordPayload] = Field(default_factory=list, max_length=1000)


# ---------------------------------------------------------------------------
# Auth Dependency
# ---------------------------------------------------------------------------


def _extract_bearer_token(authorization: Optional[str]) -> str:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required. Please log in.",
        )
    token = authorization[7:].strip()
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid session token.",
        )
    return token


def get_current_user(
    authorization: Optional[str] = Header(default=None),
) -> dict:
    token = _extract_bearer_token(authorization)
    user = get_user_by_token(token)
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session expired or invalid. Please log in again.",
        )
    return {"user": user, "token": token}


def _fetch_user_records(user_id: int) -> list[dict]:
    conn = get_connection()
    try:
        rows = conn.execute(
            """
            SELECT id, user_id, date, data_usage_gb, hours_online, activity, notes, created_at, updated_at
            FROM usage_records
            WHERE user_id = ?
            ORDER BY date DESC, id DESC
            """,
            (user_id,),
        ).fetchall()
        return [dict(row) for row in rows]
    finally:
        conn.close()


# ---------------------------------------------------------------------------
# Health Check
# ---------------------------------------------------------------------------


@app.get("/api/health")
def health_check():
    return {"status": "ok", "service": "SMARTNET FastAPI", "serverless": IS_SERVERLESS}


# ---------------------------------------------------------------------------
# Authentication Endpoints
# ---------------------------------------------------------------------------


@app.post("/api/auth/register", status_code=status.HTTP_201_CREATED)
def register(payload: RegisterRequest):
    conn = get_connection()
    try:
        existing = conn.execute(
            "SELECT id FROM users WHERE email = ?", (payload.email,)
        ).fetchone()
        if existing is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="An account with this email already exists.",
            )

        now_iso = datetime.now(timezone.utc).isoformat()
        password_hash = hash_password(payload.password)
        cursor = conn.execute(
            """
            INSERT INTO users (full_name, email, password_hash, created_at)
            VALUES (?, ?, ?, ?)
            """,
            (payload.full_name, payload.email, password_hash, now_iso),
        )
        conn.commit()
        user_id = int(cursor.lastrowid)
        user_obj = {
            "id": user_id,
            "full_name": payload.full_name,
            "email": payload.email,
            "created_at": now_iso,
        }
        token = create_session(user_id, user_obj)
        return {
            "token": token,
            "user": user_obj,
        }
    finally:
        conn.close()


@app.post("/api/auth/login")
def login(payload: LoginRequest):
    conn = get_connection()
    try:
        row = conn.execute(
            """
            SELECT id, full_name, email, password_hash, created_at
            FROM users
            WHERE email = ?
            """,
            (payload.email,),
        ).fetchone()
        if row is None or not verify_password(payload.password, row["password_hash"]):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid email or password.",
            )

        user_obj = {
            "id": row["id"],
            "full_name": row["full_name"],
            "email": row["email"],
            "created_at": row["created_at"],
        }
        token = create_session(int(row["id"]), user_obj)
        return {
            "token": token,
            "user": user_obj,
        }
    finally:
        conn.close()


@app.post("/api/auth/logout")
def logout(auth=Depends(get_current_user)):
    delete_session(auth["token"])
    return {"message": "Logged out securely."}


@app.get("/api/auth/me")
def get_me(auth=Depends(get_current_user)):
    return {"user": auth["user"]}


# ---------------------------------------------------------------------------
# Usage Records CRUD & Search Endpoints
# ---------------------------------------------------------------------------


@app.get("/api/records")
def list_records(
    search: str = Query(default="", max_length=100),
    activity: str = Query(default="All", max_length=40),
    auth=Depends(get_current_user),
):
    user_id = int(auth["user"]["id"])
    conn = get_connection()
    try:
        sql = """
            SELECT id, user_id, date, data_usage_gb, hours_online, activity, notes, created_at, updated_at
            FROM usage_records
            WHERE user_id = ?
        """
        params: list = [user_id]

        if activity and activity != "All":
            if activity not in ALLOWED_ACTIVITIES:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Invalid activity filter.",
                )
            sql += " AND activity = ?"
            params.append(activity)

        cleaned_search = search.strip()
        if cleaned_search:
            like_pattern = f"%{cleaned_search}%"
            sql += " AND (date LIKE ? OR activity LIKE ? OR notes LIKE ?)"
            params.extend([like_pattern, like_pattern, like_pattern])

        sql += " ORDER BY date DESC, id DESC"
        rows = conn.execute(sql, tuple(params)).fetchall()
        return {"records": [dict(row) for row in rows]}
    finally:
        conn.close()


@app.post("/api/records", status_code=status.HTTP_201_CREATED)
def create_record(
    payload: UsageRecordPayload,
    auth=Depends(get_current_user),
):
    user_id = int(auth["user"]["id"])
    now_iso = datetime.now(timezone.utc).isoformat()
    conn = get_connection()
    try:
        cursor = conn.execute(
            """
            INSERT INTO usage_records
                (user_id, date, data_usage_gb, hours_online, activity, notes, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                user_id,
                payload.date,
                round(payload.data_usage_gb, 2),
                round(payload.hours_online, 2),
                payload.activity,
                payload.notes,
                now_iso,
                now_iso,
            ),
        )
        conn.commit()
        new_id = int(cursor.lastrowid)
        created = conn.execute(
            "SELECT * FROM usage_records WHERE id = ? AND user_id = ?",
            (new_id, user_id),
        ).fetchone()
        return {"record": dict(created)}
    finally:
        conn.close()


@app.put("/api/records/{record_id}")
def update_record(
    record_id: int,
    payload: UsageRecordPayload,
    auth=Depends(get_current_user),
):
    user_id = int(auth["user"]["id"])
    now_iso = datetime.now(timezone.utc).isoformat()
    conn = get_connection()
    try:
        existing = conn.execute(
            "SELECT id FROM usage_records WHERE id = ? AND user_id = ?",
            (record_id, user_id),
        ).fetchone()
        if existing is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Usage record not found.",
            )

        conn.execute(
            """
            UPDATE usage_records
            SET date = ?, data_usage_gb = ?, hours_online = ?, activity = ?, notes = ?, updated_at = ?
            WHERE id = ? AND user_id = ?
            """,
            (
                payload.date,
                round(payload.data_usage_gb, 2),
                round(payload.hours_online, 2),
                payload.activity,
                payload.notes,
                now_iso,
                record_id,
                user_id,
            ),
        )
        conn.commit()
        updated = conn.execute(
            "SELECT * FROM usage_records WHERE id = ? AND user_id = ?",
            (record_id, user_id),
        ).fetchone()
        return {"record": dict(updated)}
    finally:
        conn.close()


@app.delete("/api/records/{record_id}")
def delete_record(record_id: int, auth=Depends(get_current_user)):
    user_id = int(auth["user"]["id"])
    conn = get_connection()
    try:
        cursor = conn.execute(
            "DELETE FROM usage_records WHERE id = ? AND user_id = ?",
            (record_id, user_id),
        )
        conn.commit()
        if cursor.rowcount == 0:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Usage record not found.",
            )
        return {"deleted_id": record_id}
    finally:
        conn.close()


@app.post("/api/records/sync")
def sync_records(
    payload: SyncRecordsPayload,
    auth=Depends(get_current_user),
):
    user_id = int(auth["user"]["id"])
    conn = get_connection()
    try:
        existing_count = conn.execute(
            "SELECT COUNT(*) FROM usage_records WHERE user_id = ?",
            (user_id,),
        ).fetchone()[0]
        if existing_count > 0 or not payload.records:
            return {"synced": 0, "total_records": int(existing_count)}

        now_iso = datetime.now(timezone.utc).isoformat()
        for rec in payload.records:
            conn.execute(
                """
                INSERT INTO usage_records
                    (user_id, date, data_usage_gb, hours_online, activity, notes, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    user_id,
                    rec.date,
                    round(rec.data_usage_gb, 2),
                    round(rec.hours_online, 2),
                    rec.activity,
                    rec.notes,
                    now_iso,
                    now_iso,
                ),
            )
        conn.commit()
        return {"synced": len(payload.records), "total_records": len(payload.records)}
    finally:
        conn.close()


# ---------------------------------------------------------------------------
# Dashboard & Random Forest Prediction Endpoints
# ---------------------------------------------------------------------------


@app.get("/api/dashboard")
def get_dashboard(auth=Depends(get_current_user)):
    user_id = int(auth["user"]["id"])
    records = _fetch_user_records(user_id)
    today_str = date.today().isoformat()

    total_usage_gb = round(sum(float(r["data_usage_gb"]) for r in records), 2)
    total_hours_online = round(sum(float(r["hours_online"]) for r in records), 2)
    todays_usage_gb = round(
        sum(float(r["data_usage_gb"]) for r in records if r["date"] == today_str),
        2,
    )

    # Daily aggregation for average daily usage and trend chart
    daily_map: dict[str, dict[str, float]] = {}
    activity_map: dict[str, dict[str, float]] = {
        act: {"gb": 0.0, "hours": 0.0, "count": 0} for act in ALLOWED_ACTIVITIES
    }

    for rec in records:
        d = rec["date"]
        gb = float(rec["data_usage_gb"])
        hrs = float(rec["hours_online"])
        act = rec["activity"]

        if d not in daily_map:
            daily_map[d] = {"gb": 0.0, "hours": 0.0}
        daily_map[d]["gb"] += gb
        daily_map[d]["hours"] += hrs

        if act in activity_map:
            activity_map[act]["gb"] += gb
            activity_map[act]["hours"] += hrs
            activity_map[act]["count"] += 1

    active_days_count = len(daily_map)
    average_daily_usage_gb = (
        round(total_usage_gb / active_days_count, 2) if active_days_count > 0 else 0.0
    )

    daily_trend = [
        {
            "date": d,
            "data_usage_gb": round(vals["gb"], 2),
            "hours_online": round(vals["hours"], 2),
        }
        for d, vals in sorted(daily_map.items())
    ][-14:]

    activity_breakdown = [
        {
            "activity": act,
            "data_usage_gb": round(vals["gb"], 2),
            "hours_online": round(vals["hours"], 2),
            "count": int(vals["count"]),
            "share_pct": round((vals["gb"] / total_usage_gb) * 100.0, 1)
            if total_usage_gb > 0
            else 0.0,
        }
        for act, vals in activity_map.items()
    ]
    activity_breakdown.sort(key=lambda item: item["data_usage_gb"], reverse=True)

    weekly_forecast = predict_usage_horizon(records, 7)
    monthly_forecast = predict_usage_horizon(records, 30)

    return {
        "summary": {
            "total_usage_gb": total_usage_gb,
            "todays_usage_gb": todays_usage_gb,
            "average_daily_usage_gb": average_daily_usage_gb,
            "weekly_predicted_gb": weekly_forecast["total_predicted_gb"],
            "monthly_predicted_gb": monthly_forecast["total_predicted_gb"],
            "total_hours_online": total_hours_online,
            "total_records": len(records),
            "active_days": active_days_count,
            "has_sufficient_data": weekly_forecast["has_sufficient_data"],
        },
        "daily_trend": daily_trend,
        "weekly_preview": weekly_forecast["daily_predictions"],
        "activity_breakdown": activity_breakdown,
        "recent_records": records[:5],
    }


@app.get("/api/predictions/weekly")
def get_weekly_prediction(auth=Depends(get_current_user)):
    user_id = int(auth["user"]["id"])
    records = _fetch_user_records(user_id)
    return predict_usage_horizon(records, 7)


@app.get("/api/predictions/monthly")
def get_monthly_prediction(auth=Depends(get_current_user)):
    user_id = int(auth["user"]["id"])
    records = _fetch_user_records(user_id)
    forecast = predict_usage_horizon(records, 30)

    # Also group into 4 weekly summary blocks (Days 1-7, 8-14, 15-21, 22-30)
    daily = forecast["daily_predictions"]
    weekly_blocks = []
    if daily:
        ranges = [(0, 7, "Days 1-7"), (7, 14, "Days 8-14"), (14, 21, "Days 15-21"), (21, 30, "Days 22-30")]
        for start_idx, end_idx, label in ranges:
            chunk = daily[start_idx:end_idx]
            if chunk:
                total = round(sum(d["predicted_gb"] for d in chunk), 2)
                weekly_blocks.append(
                    {
                        "label": label,
                        "days": len(chunk),
                        "total_gb": total,
                        "avg_gb": round(total / len(chunk), 2),
                    }
                )

    forecast["weekly_blocks"] = weekly_blocks
    return forecast


@app.get("/api/model/evaluation")
def get_model_evaluation():
    _, metrics = load_model_and_metrics()
    return metrics


# ---------------------------------------------------------------------------
# Standalone SPA Static Serving (for Python-only hosts like Render/Railway)
# ---------------------------------------------------------------------------

DIST_DIR = (Path(__file__).resolve().parent.parent / "dist").resolve()


@app.get("/{full_path:path}")
def serve_spa_or_static(full_path: str):
    if full_path.startswith("api/") or full_path == "api":
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not Found")

    if not DIST_DIR.exists():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Frontend build not found")

    if full_path:
        candidate = (DIST_DIR / full_path).resolve()
        if str(candidate).startswith(str(DIST_DIR) + os.sep) and candidate.is_file():
            return FileResponse(candidate)

    index_file = DIST_DIR / "index.html"
    if index_file.is_file():
        return FileResponse(index_file)
    raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Frontend index not found")

