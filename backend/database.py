import base64
import hashlib
import hmac
import json
import os
import secrets
import sqlite3
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Optional

BASE_DIR = Path(__file__).resolve().parent
BUNDLED_DATA_DIR = BASE_DIR / "data"
IS_SERVERLESS = bool(os.environ.get("VERCEL") or os.environ.get("AWS_LAMBDA_FUNCTION_NAME"))
DATA_DIR = (
    Path("/tmp/smartnet_data")
    if IS_SERVERLESS or not os.access(BASE_DIR, os.W_OK)
    else BUNDLED_DATA_DIR
)
DB_PATH = DATA_DIR / "smartnet.db"


def _get_signing_key() -> bytes:
    configured = os.environ.get("SMARTNET_SECRET_KEY", "").strip()
    if configured:
        return configured.encode("utf-8")
    seed = "|".join(
        [
            os.environ.get("VERCEL_PROJECT_ID", ""),
            os.environ.get("VERCEL_ORG_ID", ""),
            os.environ.get("APP_URL", ""),
            "smartnet-session-key-v1",
        ]
    )
    return hashlib.sha256(seed.encode("utf-8")).digest()

ALLOWED_ACTIVITIES = (
    "YouTube",
    "Facebook",
    "Gaming",
    "Browsing",
    "Online Classes",
    "Others",
)


def get_connection() -> sqlite3.Connection:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(DB_PATH), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    derived = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt,
        n=16384,
        r=8,
        p=1,
        dklen=32,
    )
    return f"{salt.hex()}:{derived.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        salt_hex, key_hex = stored_hash.split(":", 1)
        salt = bytes.fromhex(salt_hex)
        expected = bytes.fromhex(key_hex)
    except (ValueError, TypeError):
        return False

    derived = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt,
        n=16384,
        r=8,
        p=1,
        dklen=32,
    )
    return hmac.compare_digest(derived, expected)


def init_db() -> None:
    conn = get_connection()
    try:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                full_name TEXT NOT NULL,
                email TEXT NOT NULL UNIQUE,
                password_hash TEXT NOT NULL,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS sessions (
                token TEXT PRIMARY KEY,
                user_id INTEGER NOT NULL,
                created_at TEXT NOT NULL,
                expires_at TEXT NOT NULL,
                FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS revoked_tokens (
                token_hash TEXT PRIMARY KEY,
                revoked_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS usage_records (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                date TEXT NOT NULL,
                data_usage_gb REAL NOT NULL,
                hours_online REAL NOT NULL,
                activity TEXT NOT NULL,
                notes TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
            );

            CREATE INDEX IF NOT EXISTS idx_usage_user_date
                ON usage_records (user_id, date DESC, id DESC);

            CREATE TABLE IF NOT EXISTS model_metadata (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                trained_at TEXT NOT NULL,
                dataset_size INTEGER NOT NULL,
                train_size INTEGER NOT NULL,
                test_size INTEGER NOT NULL,
                mae REAL NOT NULL,
                rmse REAL NOT NULL,
                r2_score REAL NOT NULL,
                feature_importances_json TEXT NOT NULL,
                model_path TEXT NOT NULL
            );
            """
        )
        conn.commit()
        _seed_demo_account(conn)
    finally:
        conn.close()


def _seed_demo_account(conn: sqlite3.Connection) -> None:
    demo_email = "demo@smartnet.app"
    existing = conn.execute(
        "SELECT id FROM users WHERE email = ?", (demo_email,)
    ).fetchone()
    if existing is not None:
        return

    now_iso = datetime.now(timezone.utc).isoformat()
    cursor = conn.execute(
        """
        INSERT INTO users (full_name, email, password_hash, created_at)
        VALUES (?, ?, ?, ?)
        """,
        ("Alex Rivera", demo_email, hash_password("Smartnet123!"), now_iso),
    )
    user_id = cursor.lastrowid

    today = date.today()
    sample_pattern = [
        (13, "Online Classes", 3.5, 4.10, "Morning lectures and lab stream"),
        (12, "YouTube", 2.5, 4.25, "Documentary and tutorials"),
        (11, "Browsing", 2.0, 0.78, "Research and email"),
        (10, "Online Classes", 4.0, 4.65, "Live workshop session"),
        (9, "Gaming", 3.0, 2.30, "Co-op match night"),
        (8, "YouTube", 3.2, 5.40, "Weekend 1080p playlist"),
        (7, "Facebook", 1.8, 1.22, "Community groups and reels"),
        (6, "Online Classes", 3.5, 3.95, "Weekly seminar"),
        (5, "Browsing", 2.5, 0.92, "Documentation reading"),
        (4, "YouTube", 2.0, 3.35, "Tech reviews"),
        (3, "Gaming", 2.5, 1.95, "Ranked matches"),
        (2, "Others", 1.5, 1.45, "OS & cloud backup sync"),
        (1, "YouTube", 3.0, 5.10, "Weekend streaming"),
        (0, "Online Classes", 2.5, 2.90, "Study session"),
        (0, "Browsing", 1.5, 0.58, "Afternoon reading"),
    ]

    for days_ago, activity, hours_online, data_gb, notes in sample_pattern:
        record_date = (today - timedelta(days=days_ago)).isoformat()
        conn.execute(
            """
            INSERT INTO usage_records
                (user_id, date, data_usage_gb, hours_online, activity, notes, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (user_id, record_date, data_gb, hours_online, activity, notes, now_iso, now_iso),
        )
    conn.commit()


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(text: str) -> bytes:
    padding = "=" * (-len(text) % 4)
    return base64.urlsafe_b64decode(text + padding)


def _sign_token_payload(payload: dict[str, Any]) -> str:
    raw = json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
    encoded = _b64url_encode(raw)
    sig = hmac.new(_get_signing_key(), encoded.encode("ascii"), hashlib.sha256).digest()
    return f"sn1.{encoded}.{_b64url_encode(sig)}"


def _verify_signed_token(token: str) -> Optional[dict[str, Any]]:
    if not token.startswith("sn1."):
        return None
    parts = token.split(".")
    if len(parts) != 3:
        return None
    _, encoded, sig_b64 = parts
    try:
        expected_sig = hmac.new(
            _get_signing_key(), encoded.encode("ascii"), hashlib.sha256
        ).digest()
        provided_sig = _b64url_decode(sig_b64)
        if not hmac.compare_digest(expected_sig, provided_sig):
            return None
        payload = json.loads(_b64url_decode(encoded).decode("utf-8"))
        if int(payload.get("exp", 0)) < int(datetime.now(timezone.utc).timestamp()):
            return None
        if not payload.get("email"):
            return None
        return payload
    except Exception:
        return None


def create_session(user_id: int, user_info: Optional[dict[str, Any]] = None) -> str:
    now = datetime.now(timezone.utc)
    expires = now + timedelta(days=7)
    conn = get_connection()
    try:
        if user_info is None:
            row = conn.execute(
                "SELECT id, full_name, email, created_at FROM users WHERE id = ?",
                (user_id,),
            ).fetchone()
            if row is not None:
                user_info = dict(row)

        if user_info is not None:
            token = _sign_token_payload(
                {
                    "uid": int(user_info["id"]),
                    "full_name": str(user_info["full_name"]),
                    "email": str(user_info["email"]),
                    "created_at": str(user_info["created_at"]),
                    "exp": int(expires.timestamp()),
                    "jti": secrets.token_hex(12),
                }
            )
        else:
            token = secrets.token_urlsafe(32)

        conn.execute(
            """
            INSERT OR REPLACE INTO sessions (token, user_id, created_at, expires_at)
            VALUES (?, ?, ?, ?)
            """,
            (token, user_id, now.isoformat(), expires.isoformat()),
        )
        conn.commit()
        return token
    finally:
        conn.close()


def get_user_by_token(token: str) -> Optional[dict[str, Any]]:
    if not token:
        return None
    conn = get_connection()
    try:
        token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
        revoked = conn.execute(
            "SELECT 1 FROM revoked_tokens WHERE token_hash = ?",
            (token_hash,),
        ).fetchone()
        if revoked is not None:
            return None

        signed_payload = _verify_signed_token(token)
        if signed_payload is not None:
            email = str(signed_payload["email"]).strip().lower()
            row = conn.execute(
                "SELECT id, full_name, email, created_at FROM users WHERE email = ?",
                (email,),
            ).fetchone()
            if row is not None:
                return dict(row)

            # On serverless cold starts (/tmp reset), restore user record from verified token
            created_at = str(
                signed_payload.get("created_at")
                or datetime.now(timezone.utc).isoformat()
            )
            full_name = str(signed_payload.get("full_name") or email.split("@")[0])
            cursor = conn.execute(
                """
                INSERT INTO users (full_name, email, password_hash, created_at)
                VALUES (?, ?, ?, ?)
                """,
                (full_name, email, hash_password(secrets.token_hex(24)), created_at),
            )
            conn.commit()
            restored_id = int(cursor.lastrowid)
            return {
                "id": restored_id,
                "full_name": full_name,
                "email": email,
                "created_at": created_at,
            }

        row = conn.execute(
            """
            SELECT u.id, u.full_name, u.email, u.created_at, s.expires_at
            FROM sessions s
            JOIN users u ON u.id = s.user_id
            WHERE s.token = ?
            """,
            (token,),
        ).fetchone()
        if row is None:
            return None

        expires_at = datetime.fromisoformat(row["expires_at"])
        if expires_at < datetime.now(timezone.utc):
            conn.execute("DELETE FROM sessions WHERE token = ?", (token,))
            conn.commit()
            return None

        return {
            "id": row["id"],
            "full_name": row["full_name"],
            "email": row["email"],
            "created_at": row["created_at"],
        }
    finally:
        conn.close()


def delete_session(token: str) -> None:
    if not token:
        return
    conn = get_connection()
    try:
        token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
        conn.execute(
            "INSERT OR REPLACE INTO revoked_tokens (token_hash, revoked_at) VALUES (?, ?)",
            (token_hash, datetime.now(timezone.utc).isoformat()),
        )
        conn.execute("DELETE FROM sessions WHERE token = ?", (token,))
        conn.commit()
    finally:
        conn.close()


def save_model_metadata(metrics: dict[str, Any]) -> None:
    conn = get_connection()
    try:
        conn.execute(
            """
            INSERT INTO model_metadata (
                id, trained_at, dataset_size, train_size, test_size,
                mae, rmse, r2_score, feature_importances_json, model_path
            )
            VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                trained_at = excluded.trained_at,
                dataset_size = excluded.dataset_size,
                train_size = excluded.train_size,
                test_size = excluded.test_size,
                mae = excluded.mae,
                rmse = excluded.rmse,
                r2_score = excluded.r2_score,
                feature_importances_json = excluded.feature_importances_json,
                model_path = excluded.model_path
            """,
            (
                metrics["trained_at"],
                metrics["dataset_size"],
                metrics["train_size"],
                metrics["test_size"],
                metrics["mae"],
                metrics["rmse"],
                metrics["r2_score"],
                json.dumps(metrics["feature_importances"]),
                metrics["model_path"],
            ),
        )
        conn.commit()
    finally:
        conn.close()
