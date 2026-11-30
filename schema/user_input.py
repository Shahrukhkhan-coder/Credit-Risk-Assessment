from pydantic import BaseModel, computed_field, Field, model_validator
from typing import Annotated, Literal
from fastapi import HTTPException


class User_data(BaseModel):

    person_age                     : Annotated[int, Field(..., gt=0, le=150, description='Age of  the user')]
    person_income	                  : Annotated[int, Field(..., gt=0, description='Annual income of the user')]
    person_home_ownership           : Literal['RENT', 'OWN', 'MORTGAGE', 'OTHER']
    person_emp_length         : Annotated[int, Field(..., gt=0, le=30, description='Employment time of the user')]
    loan_intent	             : Literal['PERSONAL', 'EDUCATION', 'MEDICAL', 'VENTURE', 'HOMEIMPROVEMENT','DEBTCONSOLIDATION']
    loan_grade              : Literal['D', 'B', 'C', 'A', 'E', 'F', 'G']
    loan_amnt             : Annotated[int, Field(..., gt=0, le=100000, description='Loan amount requested by the user')]
    loan_int_rate           : Annotated[int, Field(..., gt=0, le=500, description='Interest rate for the loan in percentage')]
    loan_percent_income        : Annotated[int, Field(..., gt=0, le=100, description='Income generated from the loan in percentage')]
    cb_person_default_on_file	: Literal['Y', 'N']
    cb_person_cred_hist_length : Annotated[int, Field(..., gt=0, le=30, description='Credit history length of the user')]
    

  	