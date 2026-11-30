"""Aggregates model/credit_risk_dataset.csv into static/data/dataset-summary.json.
Run from the project root:  python scripts/build_dataset_summary.py
Numbers describe the raw CSV (all 32,581 rows, before the notebook's cleaning)."""
import json
import pandas as pd

df = pd.read_csv("model/credit_risk_dataset.csv")

def grp(series, order=None):
    g = df.groupby(series, observed=True)["loan_status"].agg(n="size", rate="mean")
    if order: g = g.reindex(order)
    return [{"k": str(k), "n": int(r.n), "rate": round(float(r.rate) * 100, 1)} for k, r in g.iterrows()]

amount = pd.cut(df.loan_amnt, [0, 5000, 10000, 15000, 20000, 1e9], right=False,
                labels=["<5k", "5–10k", "10–15k", "15–20k", "20k+"])
lti = pd.cut(df.loan_percent_income, [-1, .1, .2, .3, .4, 10], right=False,
             labels=["<10%", "10–20%", "20–30%", "30–40%", "40%+"])
out = {
    "records": int(len(df)),
    "default_rate": round(float(df.loan_status.mean()) * 100, 1),
    "grade": grp(df.loan_grade, list("ABCDEFG")),
    "intent": sorted(grp(df.loan_intent), key=lambda r: -r["n"]),
    "amount": grp(amount),
    "lti": grp(lti),
}
json.dump(out, open("static/data/dataset-summary.json", "w"), ensure_ascii=False, indent=1)
print(json.dumps(out, ensure_ascii=False)[:500])
