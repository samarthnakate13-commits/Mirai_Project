# pyrefly: ignore [missing-import]
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session
from sqlalchemy import func
from typing import List, Optional
from datetime import date, datetime
import calendar

from database import get_db
from models.schemas import (
    ExpenseModel,
    FinanceModel,
    ExpenseCreate,
    ExpenseResponse,
    ExpenseSummaryResponse,
    ExpenseMonthlyItem,
)

router = APIRouter(prefix="/expenses", tags=["Expenses"])


def _parse_month_range(month_str: str):
    """Validate YYYY-MM and return (start_date, end_date)."""
    try:
        parts = month_str.strip().split("-")
        if len(parts) != 2:
            raise ValueError("Invalid format")
        year = int(parts[0])
        month_num = int(parts[1])
        if month_num < 1 or month_num > 12:
            raise ValueError("Month out of range")
        last_day = calendar.monthrange(year, month_num)[1]
        return date(year, month_num, 1), date(year, month_num, last_day)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid month format. Expected YYYY-MM.")


def _get_latest_recorded_month(db: Session) -> str:
    """Return latest recorded YYYY-MM from finance table (same logic as dashboard)."""
    latest = (
        db.query(FinanceModel)
        .order_by(FinanceModel.order_year.desc(), FinanceModel.order_month.desc())
        .first()
    )
    if latest and latest.order_year and latest.order_month:
        return f"{int(latest.order_year):04d}-{int(latest.order_month):02d}"
    return datetime.now().strftime("%Y-%m")


@router.post("/", response_model=ExpenseResponse)
def create_expense(payload: ExpenseCreate, db: Session = Depends(get_db)):
    db_expense = ExpenseModel(
        expense_date=payload.expense_date,
        category=payload.category,
        amount=payload.amount,
        note=payload.note.strip() if payload.note else None,
    )
    db.add(db_expense)
    db.commit()
    db.refresh(db_expense)
    return db_expense


@router.get("/", response_model=List[ExpenseResponse])
def list_expenses(
    month: Optional[str] = Query(None, description="Optional month filter YYYY-MM"),
    db: Session = Depends(get_db),
):
    query = db.query(ExpenseModel)
    if month:
        start_d, end_d = _parse_month_range(month)
        query = query.filter(
            ExpenseModel.expense_date >= start_d,
            ExpenseModel.expense_date <= end_d,
        )
    return query.order_by(ExpenseModel.expense_date.desc(), ExpenseModel.id.desc()).all()


@router.get("/summary", response_model=ExpenseSummaryResponse)
def get_expenses_summary(
    month: Optional[str] = Query(None, description="Optional month YYYY-MM"),
    db: Session = Depends(get_db),
):
    target_month = month.strip() if month else _get_latest_recorded_month(db)
    start_d, end_d = _parse_month_range(target_month)

    rows = (
        db.query(ExpenseModel)
        .filter(
            ExpenseModel.expense_date >= start_d,
            ExpenseModel.expense_date <= end_d,
        )
        .all()
    )

    totals_by_cat = {"Electricity": 0.0, "Maintenance": 0.0}
    total = 0.0
    for row in rows:
        amt = float(row.amount or 0)
        total += amt
        if row.category in totals_by_cat:
            totals_by_cat[row.category] += amt
        else:
            totals_by_cat[row.category] = totals_by_cat.get(row.category, 0.0) + amt

    by_category = [
        {"category": cat, "total": round(val, 2)}
        for cat, val in totals_by_cat.items()
    ]

    return {
        "month": target_month,
        "total": round(total, 2),
        "count": len(rows),
        "by_category": by_category,
    }


@router.get("/monthly", response_model=List[ExpenseMonthlyItem])
def get_monthly_expenses(db: Session = Depends(get_db)):
    month_expr = func.strftime("%Y-%m", ExpenseModel.expense_date)
    rows = (
        db.query(
            month_expr.label("month"),
            func.sum(ExpenseModel.amount).label("total"),
        )
        .group_by(month_expr)
        .order_by(month_expr.asc())
        .all()
    )
    return [
        {"month": row.month, "total": round(float(row.total or 0), 2)}
        for row in rows
        if row.month
    ]


@router.delete("/{expense_id}")
def delete_expense(expense_id: int, db: Session = Depends(get_db)):
    expense = db.query(ExpenseModel).filter(ExpenseModel.id == expense_id).first()
    if not expense:
        raise HTTPException(status_code=404, detail="Expense not found")
    db.delete(expense)
    db.commit()
    return {"detail": f"Expense {expense_id} deleted"}
