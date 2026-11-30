import joblib
import pandas as pd

model = joblib.load('model/model.pkl')


def prepare_input(required_data: dict) -> pd.DataFrame:
    """API contract: loan_percent_income arrives as a whole-number percent (schema: 1-100).
    The model was trained on the dataset's fraction scale (0.00-0.83), so it is converted
    exactly once, here, for both /Predict and /Explain."""
    row = dict(required_data)
    row['loan_percent_income'] = row['loan_percent_income'] / 100
    return pd.DataFrame([row])


def predict_output(require_data: dict):
    prediction_output = model.predict(prepare_input(require_data))[0]
    return round(float(prediction_output), 2)
