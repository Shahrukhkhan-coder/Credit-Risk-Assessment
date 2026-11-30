# model/explain.py
import shap
import numpy as np
import pandas as pd
from model.predict import model, predict_output, prepare_input

# Setup explainer once
base_pipeline = model.calibrated_classifiers_[0].estimator
model1 = base_pipeline.named_steps['classifier']
preprocessor = base_pipeline.named_steps['preprocessor']

explainer = shap.TreeExplainer(model1)
feature_names = preprocessor.get_feature_names_out()

def get_explanation(required_data: dict):
    # Convert to DataFrame
    df = prepare_input(required_data)
    
    # Encode
    result_encoded = preprocessor.transform(df)
    names = list(feature_names)

    # SHAP for 1 row
    shap_values = explainer(result_encoded)
    row_shap = shap_values.values[0]

    # Probabilities
    base_log_odds = float(shap_values.base_values[0])
    base_prob = 1 / (1 + np.exp(-base_log_odds))
    final_prob = float(model.predict_proba(df)[0][1])
    difference = abs(final_prob - base_prob) * 100

    prediction = predict_output(required_data)
    reasons = []

    if prediction:
        sorted_idx = np.argsort(row_shap)[::-1]
        total_positive = row_shap[row_shap > 0].sum()
        message = "For Customer, Chance is HIGHER than average mainly because:"
        
        for idx in sorted_idx[:3]:
            if row_shap[idx] > 0:
                share = (row_shap[idx] / total_positive) * 100 if total_positive != 0 else 0
                prob_points = (share / 100) * difference
                reasons.append(f"{names[idx]} increased the chance by {prob_points:.1f}%")
    else:
        sorted_idx = np.argsort(row_shap)
        total_negative = abs(row_shap[row_shap < 0].sum())
        message = "For Customer, Chance is LOWER than average mainly because:"
        
        for idx in sorted_idx[:3]:
            if row_shap[idx] < 0:
                share = (abs(row_shap[idx]) / total_negative) * 100 if total_negative != 0 else 0
                prob_points = (share / 100) * difference
                reasons.append(f"{names[idx]} decreased the chance by {prob_points:.1f}%")

    return {
        'Credit_Risk': prediction,
        'probability': final_prob,
        'message': message,
        'top_reasons': reasons
    }