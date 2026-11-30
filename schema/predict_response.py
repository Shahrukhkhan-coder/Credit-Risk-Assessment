from pydantic import BaseModel, computed_field, Field
from typing import Annotated, Literal

class Prediction_response(BaseModel):

    Credit_Risk : int = Field(..., description='The predicted credit risk')