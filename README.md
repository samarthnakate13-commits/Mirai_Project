# Mirai: Multi-Agent Explainable AI Business Intelligence for MSMEs

Mirai is a business intelligence system for small shops. It combines a point-of-sale (POS) billing system with four AI agents (sales, customer, inventory, finance) and a chatbot that explains insights in plain language, so a shop owner can act on the data without a data team.

Built for the Infriqa Design. Build. Operate. Challenge. Started as an Engineering Design and Innovation (EDI) group project at VIT Pune.

## Problem

Small businesses record sales but rarely use the data. Forecasting, stock planning and expense tracking need tools and skills most owners don't have, and most dashboards show numbers without saying what to do about them.

## Solution

- A POS system that captures every sale as structured data.
- Four ML agents that forecast sales, predict customer churn, forecast inventory demand and predict finances.
- A decision coordinator that combines the agents' outputs.
- An admin chatbot that answers in plain language (headline, key points, "what you can do").

## Architecture

```
React + Tailwind frontend (Cashier and Admin views, role-based)
        |
FastAPI backend (auth, users, products, billing, customers, finance, agents)
        |                          |
SQLAlchemy + database       Agent service: Sales, Customer, Inventory,
(business_ai.db)            Finance agents + decision coordinator
```

[Insert the architecture diagram from Infriqa Studio here.]

## Features

- POS billing with product search, customer lookup by phone, automatic stock deduction and PDF invoice generation.
- Inventory management (full CRUD) with per-product reorder levels and low-stock alerts.
- Expense tracking (Marketing, Salary, Rent, Electricity, Maintenance).
- Admin dashboard with month-wise orders, revenue and profit.
- Order history with status updates.
- AI insights chatbot with plain-language answers on sales, finance, inventory and customers.

## Tech Stack

- Frontend: React, Tailwind CSS
- Backend: Python, FastAPI, SQLAlchemy, Pydantic
- Database: SQLite [update if migrated, e.g. PostgreSQL]
- ML: scikit-learn, XGBoost
- Invoices: ReportLab
- Deployment and operations: Infriqa

## Run Locally

Backend:

```bash
cd backend
python -m venv venv
source venv/bin/activate
pip install -r requirement.txt   # adjust the path if the file lives elsewhere
uvicorn main:app --reload
```

API docs: http://localhost:8000/docs

Frontend:

```bash
cd FrontEnd/Cashier
npm install
npm run dev   # check package.json for the exact script
```

## Data Note

Data from August to October 2026 is synthetic: it is derived from the public Olist Brazilian e-commerce dataset and localized to Maharashtra (UPI/cash, rupees, Indian names). Data from November onward comes from live POS usage. The agents were trained on this data, so forecasts should be read as a demonstration, not real business advice.

## Security and Operations

[In progress. This section will document the security scan findings, fixes and re-scan results, plus monitoring, diagnostics, and cost and performance improvements, with before/after evidence.]

## Team
- **[Samarth Nakate](https://github.com/samarthnakate13-commits)**: Full-stack development. Built the FastAPI backend (auth, products, billing/POS, finance, customers, expenses), the React frontend (Cashier + Admin interfaces, Mirai UI redesign), and integrated the 4 AI agents into the backend and the Admin chatbot
- **Tanvi Rajvaidya**: Sales forecasting agent
- **[Samyak Kocheta](https://github.com/samyak7527-coder)**: Customer churn agent
- **Rishika Marthur**: Finance revenue/profit prediction agent
- **Yash Salunkhe**: Inventory demand forecasting agent

## License
All rights reserved. This is an academic group project; the code may not be reused without the team's permission.
