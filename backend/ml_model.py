import json
import math
import os
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd
import sklearn
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import RandomForestRegressor
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
from sklearn.model_selection import train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder

from backend.database import ALLOWED_ACTIVITIES, DATA_DIR, IS_SERVERLESS, save_model_metadata

BASE_DIR = Path(__file__).resolve().parent
BUNDLED_ARTIFACTS_DIR = BASE_DIR / "artifacts"
ARTIFACTS_DIR = (
    Path("/tmp/smartnet_artifacts")
    if IS_SERVERLESS or not os.access(BASE_DIR, os.W_OK)
    else BUNDLED_ARTIFACTS_DIR
)
DATASET_PATH = DATA_DIR / "internet_usage_dataset.csv"
MODEL_PATH = ARTIFACTS_DIR / "smartnet_rf_model.joblib"
METRICS_PATH = ARTIFACTS_DIR / "model_metrics.json"

DATASET_SIZE = 5400

# Realistic base bandwidth rates (GB per hour) for each activity
ACTIVITY_RATE_GB_PER_HR = {
    "YouTube": 1.68,
    "Online Classes": 1.18,
    "Gaming": 0.78,
    "Facebook": 0.68,
    "Others": 0.56,
    "Browsing": 0.34,
}

FEATURE_COLUMNS = [
    "activity",
    "day_of_week",
    "is_weekend",
    "month",
    "hours_online",
    "rolling_7d_avg_gb",
    "rolling_7d_avg_hours",
]

_cached_model: Pipeline | None = None
_cached_metrics: dict[str, Any] | None = None


def generate_synthetic_dataset(n_rows: int = DATASET_SIZE, seed: int = 42) -> pd.DataFrame:
    """
    Generate >= 5,000 realistic internet data usage records across diverse user profiles,
    activities, weekdays/weekends, and seasonal patterns.
    """
    rng = np.random.default_rng(seed)

    activities = list(ALLOWED_ACTIVITIES)
    activity_probs = [0.24, 0.14, 0.15, 0.21, 0.17, 0.09]

    # Simulate 30 distinct household/user profiles over 180 consecutive days (30 * 180 = 5,400 rows)
    n_users = 30
    days_per_user = max(180, math.ceil(n_rows / n_users))
    start_date = date(2025, 6, 1)

    rows: list[dict[str, Any]] = []
    for user_idx in range(n_users):
        # Each simulated user has a baseline daily hours & bandwidth efficiency factor
        base_hours = float(rng.uniform(2.0, 8.2))
        hd_preference = float(rng.uniform(0.82, 1.25))
        user_activity_weights = np.array(activity_probs) * rng.uniform(0.65, 1.45, size=len(activities))
        user_activity_weights = user_activity_weights / user_activity_weights.sum()

        recent_gb_history: list[float] = []
        recent_hr_history: list[float] = []

        for day_offset in range(days_per_user):
            current_date = start_date + timedelta(days=day_offset)
            day_of_week = current_date.weekday()
            is_weekend = 1 if day_of_week >= 5 else 0
            month = current_date.month

            activity = str(rng.choice(activities, p=user_activity_weights))

            # Weekends typically see more YouTube/Gaming and longer online hours
            weekend_hour_boost = 1.24 if is_weekend else 1.0
            if is_weekend and activity in ("YouTube", "Gaming"):
                weekend_hour_boost *= 1.12
            if not is_weekend and activity == "Online Classes":
                weekend_hour_boost *= 1.10

            # Mild seasonal effect (mid-year & winter indoors slightly higher)
            seasonal_factor = 1.0 + 0.08 * math.sin(2.0 * math.pi * (month - 1) / 12.0)

            hours_online = float(
                np.clip(
                    base_hours * weekend_hour_boost * seasonal_factor + rng.normal(0.0, 0.85),
                    0.5,
                    16.0,
                )
            )
            hours_online = round(hours_online, 2)

            rolling_7d_avg_gb = (
                float(np.mean(recent_gb_history[-7:]))
                if recent_gb_history
                else round(hours_online * ACTIVITY_RATE_GB_PER_HR[activity] * hd_preference, 2)
            )
            rolling_7d_avg_hours = (
                float(np.mean(recent_hr_history[-7:]))
                if recent_hr_history
                else hours_online
            )

            rate = ACTIVITY_RATE_GB_PER_HR[activity] * hd_preference
            # Realistic non-linear interaction + momentum from user's recent 7d baseline + measurement noise
            raw_gb = (
                (hours_online * rate)
                + (0.12 * rolling_7d_avg_gb)
                + (0.28 * is_weekend if activity in ("YouTube", "Gaming") else 0.05 * is_weekend)
                + float(rng.normal(0.0, 0.42))
            )
            data_usage_gb = round(float(np.clip(raw_gb, 0.15, 45.0)), 2)

            rows.append(
                {
                    "user_profile_id": user_idx + 1,
                    "date": current_date.isoformat(),
                    "activity": activity,
                    "day_of_week": day_of_week,
                    "is_weekend": is_weekend,
                    "month": month,
                    "hours_online": hours_online,
                    "rolling_7d_avg_gb": round(rolling_7d_avg_gb, 3),
                    "rolling_7d_avg_hours": round(rolling_7d_avg_hours, 3),
                    "data_usage_gb": data_usage_gb,
                }
            )

            recent_gb_history.append(data_usage_gb)
            recent_hr_history.append(hours_online)

            if len(rows) >= n_rows:
                break
        if len(rows) >= n_rows:
            break

    df = pd.DataFrame(rows)
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    df.to_csv(DATASET_PATH, index=False)
    return df


def train_and_save_model(force: bool = False) -> tuple[Pipeline, dict[str, Any]]:
    """
    Train RandomForestRegressor on 80% of the >=5,000-row dataset, evaluate on 20% test split,
    and persist the model and genuine evaluation metrics to disk and SQLite.
    """
    global _cached_model, _cached_metrics

    if not force and MODEL_PATH.exists() and METRICS_PATH.exists():
        return load_model_and_metrics()

    ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)

    df = generate_synthetic_dataset(n_rows=DATASET_SIZE, seed=42)
    X = df[FEATURE_COLUMNS]
    y = df["data_usage_gb"]

    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=0.20, random_state=42
    )

    preprocessor = ColumnTransformer(
        transformers=[
            (
                "cat",
                OneHotEncoder(handle_unknown="ignore", sparse_output=False),
                ["activity"],
            ),
            (
                "num",
                "passthrough",
                [
                    "day_of_week",
                    "is_weekend",
                    "month",
                    "hours_online",
                    "rolling_7d_avg_gb",
                    "rolling_7d_avg_hours",
                ],
            ),
        ]
    )

    pipeline = Pipeline(
        steps=[
            ("preprocessor", preprocessor),
            (
                "regressor",
                RandomForestRegressor(
                    n_estimators=120,
                    max_depth=14,
                    min_samples_leaf=3,
                    random_state=42,
                    n_jobs=1,
                ),
            ),
        ]
    )

    pipeline.fit(X_train, y_train)
    y_pred = pipeline.predict(X_test)

    mae = float(mean_absolute_error(y_test, y_pred))
    rmse = float(math.sqrt(mean_squared_error(y_test, y_pred)))
    r2 = float(r2_score(y_test, y_pred))

    # Aggregate feature importances cleanly for display
    feature_names = pipeline.named_steps["preprocessor"].get_feature_names_out()
    raw_importances = pipeline.named_steps["regressor"].feature_importances_

    grouped_importances: dict[str, float] = {
        "Hours Online": 0.0,
        "Activity Type": 0.0,
        "7-Day Avg Usage (GB)": 0.0,
        "7-Day Avg Hours": 0.0,
        "Day of Week": 0.0,
        "Weekend Flag": 0.0,
        "Month": 0.0,
    }
    for name, importance in zip(feature_names, raw_importances):
        val = float(importance)
        if name.startswith("cat__activity"):
            grouped_importances["Activity Type"] += val
        elif name == "num__hours_online":
            grouped_importances["Hours Online"] += val
        elif name == "num__rolling_7d_avg_gb":
            grouped_importances["7-Day Avg Usage (GB)"] += val
        elif name == "num__rolling_7d_avg_hours":
            grouped_importances["7-Day Avg Hours"] += val
        elif name == "num__day_of_week":
            grouped_importances["Day of Week"] += val
        elif name == "num__is_weekend":
            grouped_importances["Weekend Flag"] += val
        elif name == "num__month":
            grouped_importances["Month"] += val

    feature_importance_list = [
        {"feature": k, "importance": round(v * 100.0, 2)}
        for k, v in sorted(grouped_importances.items(), key=lambda x: x[1], reverse=True)
    ]

    # Sample 60 deterministic points from the real 20% test split for scatter visualization
    y_test_arr = y_test.to_numpy()
    sample_indices = np.linspace(0, len(y_test_arr) - 1, min(60, len(y_test_arr)), dtype=int)
    test_samples = [
        {
            "actual": round(float(y_test_arr[idx]), 2),
            "predicted": round(float(y_pred[idx]), 2),
        }
        for idx in sample_indices
    ]

    metrics = {
        "model_name": "RandomForestRegressor",
        "sklearn_version": sklearn.__version__,
        "trained_at": datetime.now(timezone.utc).isoformat(),
        "dataset_size": int(len(df)),
        "train_size": int(len(X_train)),
        "test_size": int(len(X_test)),
        "train_split_pct": 80,
        "test_split_pct": 20,
        "mae": round(mae, 4),
        "rmse": round(rmse, 4),
        "r2_score": round(r2, 4),
        "feature_importances": feature_importance_list,
        "test_samples": test_samples,
        "model_path": "backend/artifacts/smartnet_rf_model.joblib",
        "dataset_path": "backend/data/internet_usage_dataset.csv",
    }

    joblib.dump(pipeline, MODEL_PATH)
    METRICS_PATH.write_text(json.dumps(metrics, indent=2), encoding="utf-8")
    save_model_metadata(metrics)

    _cached_model = pipeline
    _cached_metrics = metrics
    return pipeline, metrics


def load_model_and_metrics() -> tuple[Pipeline, dict[str, Any]]:
    global _cached_model, _cached_metrics

    if _cached_model is not None and _cached_metrics is not None:
        return _cached_model, _cached_metrics

    candidate_pairs = [
        (MODEL_PATH, METRICS_PATH),
        (
            BUNDLED_ARTIFACTS_DIR / "smartnet_rf_model.joblib",
            BUNDLED_ARTIFACTS_DIR / "model_metrics.json",
        ),
    ]

    for m_path, met_path in candidate_pairs:
        if m_path.exists() and met_path.exists():
            try:
                loaded_metrics = json.loads(met_path.read_text(encoding="utf-8"))
                if loaded_metrics.get("sklearn_version") == sklearn.__version__:
                    _cached_model = joblib.load(m_path)
                    _cached_metrics = loaded_metrics
                    save_model_metadata(_cached_metrics)
                    return _cached_model, _cached_metrics
            except Exception:
                continue

    return train_and_save_model(force=True)


def predict_usage_horizon(records: list[dict[str, Any]], horizon_days: int) -> dict[str, Any]:
    """
    Use the saved trained RandomForestRegressor to forecast daily internet usage (GB)
    over the next `horizon_days` (7 for weekly, 30 for monthly) based on the user's
    real saved usage history.
    """
    if not records:
        return {
            "has_sufficient_data": False,
            "horizon_days": horizon_days,
            "total_predicted_gb": 0.0,
            "average_daily_gb": 0.0,
            "daily_predictions": [],
        }

    model, _ = load_model_and_metrics()

    df_rec = pd.DataFrame(records)
    df_rec["date_dt"] = pd.to_datetime(df_rec["date"])

    # Aggregate multi-session logs into daily usage totals
    daily = (
        df_rec.groupby("date", as_index=False)
        .agg(
            data_usage_gb=("data_usage_gb", "sum"),
            hours_online=("hours_online", "sum"),
        )
        .sort_values("date")
    )
    daily["date_dt"] = pd.to_datetime(daily["date"])
    daily["is_weekend"] = (daily["date_dt"].dt.weekday >= 5).astype(int)

    # Compute user's activity shares weighted by hours online
    activity_hours = df_rec.groupby("activity")["hours_online"].sum()
    total_hours = float(activity_hours.sum())
    if total_hours <= 0:
        activity_weights = {"Browsing": 1.0}
    else:
        activity_weights = {
            str(act): float(hrs / total_hours)
            for act, hrs in activity_hours.items()
            if hrs > 0
        }

    # Weekday vs Weekend average daily hours & activity profile
    overall_avg_hours = float(np.clip(daily["hours_online"].mean(), 0.5, 16.0))
    weekday_rows = daily[daily["is_weekend"] == 0]
    weekend_rows = daily[daily["is_weekend"] == 1]

    weekday_avg_hours = (
        float(np.clip(weekday_rows["hours_online"].mean(), 0.5, 16.0))
        if not weekday_rows.empty
        else overall_avg_hours
    )
    weekend_avg_hours = (
        float(np.clip(weekend_rows["hours_online"].mean(), 0.5, 16.0))
        if not weekend_rows.empty
        else float(np.clip(overall_avg_hours * 1.12, 0.5, 16.0))
    )

    # Seed the rolling 7-day window with the user's most recent active days
    rolling_gb_window = [float(v) for v in daily["data_usage_gb"].tail(7).tolist()]
    rolling_hr_window = [float(v) for v in daily["hours_online"].tail(7).tolist()]

    dominant_activity = max(activity_weights.items(), key=lambda kv: kv[1])[0]

    today = date.today()
    daily_predictions: list[dict[str, Any]] = []

    for step in range(1, horizon_days + 1):
        target_date = today + timedelta(days=step)
        dow = target_date.weekday()
        is_wknd = 1 if dow >= 5 else 0
        month = target_date.month

        # Check if user has historical observations on this exact day of week
        same_dow = daily[daily["date_dt"].dt.weekday == dow]
        if not same_dow.empty:
            est_hours = float(np.clip(same_dow["hours_online"].mean(), 0.5, 16.0))
        else:
            est_hours = weekend_avg_hours if is_wknd else weekday_avg_hours

        rolling_7d_avg_gb = float(np.mean(rolling_gb_window[-7:]))
        rolling_7d_avg_hours = float(np.mean(rolling_hr_window[-7:]))

        # Build feature rows for each activity in the user's observed mix and run Random Forest predict()
        feature_rows = []
        weights = []
        for act, weight in activity_weights.items():
            feature_rows.append(
                {
                    "activity": act,
                    "day_of_week": dow,
                    "is_weekend": is_wknd,
                    "month": month,
                    "hours_online": round(est_hours, 2),
                    "rolling_7d_avg_gb": round(rolling_7d_avg_gb, 3),
                    "rolling_7d_avg_hours": round(rolling_7d_avg_hours, 3),
                }
            )
            weights.append(weight)

        pred_df = pd.DataFrame(feature_rows, columns=FEATURE_COLUMNS)
        act_preds = model.predict(pred_df)
        predicted_gb = float(np.dot(act_preds, np.array(weights)))
        predicted_gb = round(max(0.1, predicted_gb), 2)

        daily_predictions.append(
            {
                "date": target_date.isoformat(),
                "day_name": target_date.strftime("%a"),
                "full_day_name": target_date.strftime("%A"),
                "is_weekend": bool(is_wknd),
                "estimated_hours": round(est_hours, 2),
                "primary_activity": dominant_activity,
                "predicted_gb": predicted_gb,
            }
        )

        # Advance the autoregressive rolling window with the Random Forest prediction
        rolling_gb_window.append(predicted_gb)
        rolling_hr_window.append(est_hours)

    total_predicted_gb = round(sum(item["predicted_gb"] for item in daily_predictions), 2)
    average_daily_gb = round(total_predicted_gb / horizon_days, 2)

    return {
        "has_sufficient_data": True,
        "horizon_days": horizon_days,
        "total_predicted_gb": total_predicted_gb,
        "average_daily_gb": average_daily_gb,
        "daily_predictions": daily_predictions,
    }
