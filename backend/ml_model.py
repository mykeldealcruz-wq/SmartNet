import gzip
import json
import math
import os
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from backend.database import ALLOWED_ACTIVITIES, DATA_DIR, IS_SERVERLESS, save_model_metadata

try:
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

    HAS_ML_LIBS = True
except ImportError:
    HAS_ML_LIBS = False

BASE_DIR = Path(__file__).resolve().parent
BUNDLED_ARTIFACTS_DIR = BASE_DIR / "artifacts"
ARTIFACTS_DIR = (
    Path("/tmp/smartnet_artifacts")
    if IS_SERVERLESS or not os.access(BASE_DIR, os.W_OK)
    else BUNDLED_ARTIFACTS_DIR
)
DATASET_PATH = DATA_DIR / "internet_usage_dataset.csv"
MODEL_PATH = ARTIFACTS_DIR / "smartnet_rf_model.joblib"
TREES_PATH = ARTIFACTS_DIR / "smartnet_rf_trees.json.gz"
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

_cached_trees: dict[str, Any] | None = None
_cached_metrics: dict[str, Any] | None = None


def _export_rf_trees(pipeline: Any) -> dict[str, Any]:
    """Serialize trained Scikit-learn RandomForestRegressor trees for lightweight inference."""
    encoder = pipeline.named_steps["preprocessor"].named_transformers_["cat"]
    categories = [str(c) for c in encoder.categories_[0].tolist()]
    rf = pipeline.named_steps["regressor"]

    trees = []
    for est in rf.estimators_:
        t = est.tree_
        trees.append(
            {
                "left": [int(x) for x in t.children_left.tolist()],
                "right": [int(x) for x in t.children_right.tolist()],
                "feature": [int(x) for x in t.feature.tolist()],
                "threshold": [float(x) for x in t.threshold.tolist()],
                "value": [float(v[0][0]) for v in t.value.tolist()],
            }
        )

    return {"categories": categories, "trees": trees}


def _predict_single_with_trees(
    tree_bundle: dict[str, Any],
    activity: str,
    day_of_week: int,
    is_weekend: int,
    month: int,
    hours_online: float,
    rolling_7d_avg_gb: float,
    rolling_7d_avg_hours: float,
) -> float:
    categories: list[str] = tree_bundle["categories"]
    cat_vec = [1.0 if cat == activity else 0.0 for cat in categories]
    x = cat_vec + [
        float(day_of_week),
        float(is_weekend),
        float(month),
        float(hours_online),
        float(rolling_7d_avg_gb),
        float(rolling_7d_avg_hours),
    ]

    trees = tree_bundle["trees"]
    total = 0.0
    for tree in trees:
        node = 0
        left = tree["left"]
        right = tree["right"]
        feat = tree["feature"]
        thresh = tree["threshold"]
        val = tree["value"]
        while left[node] != -1:
            if x[feat[node]] <= thresh[node]:
                node = left[node]
            else:
                node = right[node]
        total += val[node]
    return total / len(trees)


def generate_synthetic_dataset(n_rows: int = DATASET_SIZE, seed: int = 42):
    if not HAS_ML_LIBS:
        raise RuntimeError("Pandas and Scikit-learn are required to generate the training dataset.")

    rng = np.random.default_rng(seed)
    activities = list(ALLOWED_ACTIVITIES)
    activity_probs = [0.24, 0.14, 0.15, 0.21, 0.17, 0.09]

    n_users = 30
    days_per_user = max(180, math.ceil(n_rows / n_users))
    start_date = date(2025, 6, 1)

    rows: list[dict[str, Any]] = []
    for user_idx in range(n_users):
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

            weekend_hour_boost = 1.24 if is_weekend else 1.0
            if is_weekend and activity in ("YouTube", "Gaming"):
                weekend_hour_boost *= 1.12
            if not is_weekend and activity == "Online Classes":
                weekend_hour_boost *= 1.10

            seasonal_factor = 1.0 + 0.08 * math.sin(2.0 * math.pi * (month - 1) / 12.0)

            hours_online = round(
                float(
                    np.clip(
                        base_hours * weekend_hour_boost * seasonal_factor + rng.normal(0.0, 0.85),
                        0.5,
                        16.0,
                    )
                ),
                2,
            )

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


def train_and_save_model(force: bool = False) -> tuple[dict[str, Any], dict[str, Any]]:
    """
    Train RandomForestRegressor on 80% of the >=5,000-row dataset, evaluate on 20% test split,
    save both joblib pipeline and compact compressed tree artifact, and record genuine metrics.
    """
    global _cached_trees, _cached_metrics

    if not force and TREES_PATH.exists() and METRICS_PATH.exists():
        return load_model_and_metrics()

    if not HAS_ML_LIBS:
        raise RuntimeError("Pre-trained model artifacts are missing and ML libraries are unavailable.")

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
                    n_estimators=80,
                    max_depth=12,
                    min_samples_leaf=4,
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

    y_test_arr = y_test.to_numpy()
    sample_indices = np.linspace(0, len(y_test_arr) - 1, min(60, len(y_test_arr)), dtype=int)
    test_samples = [
        {
            "actual": round(float(y_test_arr[idx]), 2),
            "predicted": round(float(y_pred[idx]), 2),
        }
        for idx in sample_indices
    ]

    tree_bundle = _export_rf_trees(pipeline)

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

    joblib.dump(pipeline, MODEL_PATH, compress=3)
    with gzip.open(TREES_PATH, "wt", encoding="utf-8") as gz_out:
        json.dump(tree_bundle, gz_out, separators=(",", ":"))
    METRICS_PATH.write_text(json.dumps(metrics, indent=2), encoding="utf-8")
    save_model_metadata(metrics)

    _cached_trees = tree_bundle
    _cached_metrics = metrics
    return tree_bundle, metrics


def load_model_and_metrics() -> tuple[dict[str, Any], dict[str, Any]]:
    global _cached_trees, _cached_metrics

    if _cached_trees is not None and _cached_metrics is not None:
        return _cached_trees, _cached_metrics

    candidate_pairs = [
        (TREES_PATH, METRICS_PATH),
        (
            BUNDLED_ARTIFACTS_DIR / "smartnet_rf_trees.json.gz",
            BUNDLED_ARTIFACTS_DIR / "model_metrics.json",
        ),
    ]

    for t_path, met_path in candidate_pairs:
        if t_path.exists() and met_path.exists():
            try:
                loaded_metrics = json.loads(met_path.read_text(encoding="utf-8"))
                with gzip.open(t_path, "rt", encoding="utf-8") as gz_in:
                    loaded_trees = json.load(gz_in)
                _cached_trees = loaded_trees
                _cached_metrics = loaded_metrics
                save_model_metadata(_cached_metrics)
                return _cached_trees, _cached_metrics
            except Exception:
                continue

    return train_and_save_model(force=True)


def predict_usage_horizon(records: list[dict[str, Any]], horizon_days: int) -> dict[str, Any]:
    """
    Forecast daily internet usage (GB) over the next `horizon_days` (7 for weekly, 30 for monthly)
    by running the saved trained RandomForestRegressor tree ensemble on the user's real history.
    """
    if not records:
        return {
            "has_sufficient_data": False,
            "horizon_days": horizon_days,
            "total_predicted_gb": 0.0,
            "average_daily_gb": 0.0,
            "daily_predictions": [],
        }

    tree_bundle, _ = load_model_and_metrics()

    daily_totals: dict[str, dict[str, float]] = defaultdict(lambda: {"gb": 0.0, "hours": 0.0})
    activity_hours: dict[str, float] = defaultdict(float)

    for rec in records:
        d_str = str(rec["date"])
        gb = float(rec["data_usage_gb"])
        hrs = float(rec["hours_online"])
        act = str(rec["activity"])
        daily_totals[d_str]["gb"] += gb
        daily_totals[d_str]["hours"] += hrs
        activity_hours[act] += hrs

    sorted_days = sorted(daily_totals.items(), key=lambda kv: kv[0])
    daily_list = []
    for d_str, vals in sorted_days:
        dt = datetime.strptime(d_str, "%Y-%m-%d").date()
        dow = dt.weekday()
        daily_list.append(
            {
                "date": d_str,
                "dow": dow,
                "is_weekend": dow >= 5,
                "gb": vals["gb"],
                "hours": vals["hours"],
            }
        )

    total_hours = sum(activity_hours.values())
    if total_hours <= 0:
        activity_weights = {"Browsing": 1.0}
    else:
        activity_weights = {
            act: hrs / total_hours for act, hrs in activity_hours.items() if hrs > 0
        }

    def clamp_hours(h: float) -> float:
        return max(0.5, min(16.0, h))

    overall_avg_hours = clamp_hours(
        sum(d["hours"] for d in daily_list) / len(daily_list)
    )
    weekday_hours = [d["hours"] for d in daily_list if not d["is_weekend"]]
    weekend_hours = [d["hours"] for d in daily_list if d["is_weekend"]]

    weekday_avg_hours = (
        clamp_hours(sum(weekday_hours) / len(weekday_hours))
        if weekday_hours
        else overall_avg_hours
    )
    weekend_avg_hours = (
        clamp_hours(sum(weekend_hours) / len(weekend_hours))
        if weekend_hours
        else clamp_hours(overall_avg_hours * 1.12)
    )

    dow_hours: dict[int, list[float]] = defaultdict(list)
    for d in daily_list:
        dow_hours[d["dow"]].append(d["hours"])

    rolling_gb_window = [d["gb"] for d in daily_list[-7:]]
    rolling_hr_window = [d["hours"] for d in daily_list[-7:]]
    dominant_activity = max(activity_weights.items(), key=lambda kv: kv[1])[0]

    today = date.today()
    daily_predictions: list[dict[str, Any]] = []

    for step in range(1, horizon_days + 1):
        target_date = today + timedelta(days=step)
        dow = target_date.weekday()
        is_wknd = 1 if dow >= 5 else 0
        month = target_date.month

        if dow_hours[dow]:
            est_hours = clamp_hours(sum(dow_hours[dow]) / len(dow_hours[dow]))
        else:
            est_hours = weekend_avg_hours if is_wknd else weekday_avg_hours

        rolling_7d_avg_gb = sum(rolling_gb_window[-7:]) / len(rolling_gb_window[-7:])
        rolling_7d_avg_hours = sum(rolling_hr_window[-7:]) / len(rolling_hr_window[-7:])

        predicted_gb = 0.0
        for act, weight in activity_weights.items():
            pred_val = _predict_single_with_trees(
                tree_bundle=tree_bundle,
                activity=act,
                day_of_week=dow,
                is_weekend=is_wknd,
                month=month,
                hours_online=round(est_hours, 2),
                rolling_7d_avg_gb=round(rolling_7d_avg_gb, 3),
                rolling_7d_avg_hours=round(rolling_7d_avg_hours, 3),
            )
            predicted_gb += weight * pred_val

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


if __name__ == "__main__":
    _, trained_metrics = train_and_save_model(force=True)
    print(json.dumps({k: trained_metrics[k] for k in ["dataset_size", "train_size", "test_size", "mae", "rmse", "r2_score"]}, indent=2))
