# MIRAI Concept-Based Chatbot Selector Report

## (a) Concept Lexicon Summary

| Concept | Synonym Count | 5 Sample Synonyms |
|---|---:|---|
| `REVENUE` | 25 | revenue, revenues, revnue, revenu, sales |
| `PROFIT` | 12 | profit, profits, proft, profitt, profitable |
| `GROSS_PROFIT` | 5 | gross profit, gross margin, gross earnings, gross income, gross |
| `NET_PROFIT` | 7 | net profit, net margin, net income, net earnings, take home |
| `NET_LOSS` | 12 | net loss, loss, losses, losing, in the red |
| `MARGIN` | 7 | margin, margins, margn, profit margin, net margin |
| `EXPENSE` | 27 | expense, expenses, expence, expences, cost |
| `RENT` | 6 | rent, rental, lease, shop rent, store rent |
| `SALARY` | 9 | salary, salaries, wages, wage, payroll |
| `MARKETING` | 7 | marketing, ads, advertising, promotion, promotions |
| `ELECTRICITY` | 6 | electricity, power bill, electric bill, bijli, light bill |
| `MAINTENANCE` | 6 | maintenance, repair, repairs, upkeep, servicing |
| `ORDERS` | 12 | order, orders, ordrs, order count, order volume |
| `UNITS_SOLD` | 13 | units sold, unit sold, sold, selling, sell |
| `AVERAGE` | 7 | average, avg, mean, typical, per month |
| `TOTAL` | 12 | total, overall, altogether, sum, in all |
| `PRODUCT` | 16 | product, products, prodcut, item, items |
| `CUSTOMER` | 13 | customer, customers, custmer, buyer, buyers |
| `STOCK` | 16 | stock, stocks, stok, stck, inventory |
| `REORDER` | 14 | reorder, re-order, reorder level, reorder point, reorder threshold |
| `DEMAND` | 9 | demand, demands, demnd, consumption, usage |
| `LEAD_TIME` | 7 | lead time, lead-time, delivery time, supplier delay, waiting time |
| `SUPPLIER` | 6 | supplier, suppliers, vendor, vendors, distributor |
| `REPORT` | 19 | report, reprt, summary, summry, overview |
| `FORECAST` | 29 | forecast, forcast, forecasting, predict, predicted |
| `COMPARE` | 11 | compare, compair, comparison, vs, versus |
| `TREND` | 32 | trend, trends, trending, change, changed |
| `RANK_TOP` | 17 | most, best, top, highest, biggest |
| `RANK_BOTTOM` | 18 | least, worst, lowest, slow, slowest |
| `WHY` | 11 | why, reason, reasons, cause, causes |
| `ACCURACY` | 17 | accurate, accuracy, accurte, reliable, reliability |
| `MODEL` | 13 | model, models, algorithm, algorithms, ml |
| `FACTORS` | 14 | factor, factors, influence, influences, driver |
| `RECOMMEND` | 30 | recommend, recommended, recommendation, recommendations, suggest |
| `RISK` | 16 | risk, risks, danger, dangers, running out |
| `SUFFICIENT` | 11 | enough, sufficient, sufficiency, adequate, short |
| `STATUS` | 16 | low, at risk, flagged, flag, flags |
| `SENSITIVITY` | 7 | sensitive, sensitivity, what happens if, impact, 5 or 10 percent |

## (b) Canonical Questions & Derived Concepts

| ID | Domain | Handler | Required Concepts | Optional Concepts | Forbidden Concepts |
|---|---|---|---|---|---|
| S1 | sales | `_s1_total_revenue` | REVENUE, TOTAL | - | ACCURACY, FORECAST, RENT, SALARY |
| S2 | sales | `_s2_high_low_month` | RANK_BOTTOM, RANK_TOP, REVENUE | - | ACCURACY, FORECAST, RENT, SALARY |
| S3 | sales | `_s3_compare_months` | COMPARE, REVENUE | REPORT | ACCURACY, FORECAST, RENT, SALARY |
| S4 | sales | `_s4_avg_monthly_revenue` | AVERAGE, REVENUE | - | ACCURACY, FORECAST, RENT, SALARY |
| S5 | sales | `_s5_revenue_trend` | REVENUE, TREND | - | ACCURACY, FORECAST, RENT, SALARY |
| S6 | sales | `_s6_next_week_revenue` | FORECAST, REVENUE | DEMAND | ACCURACY, NET_LOSS, NET_PROFIT, PROFIT, RECOMMEND, RENT, SALARY |
| S7 | sales | `_s7_next_month_estimate` | FORECAST, REVENUE | - | ACCURACY, NET_LOSS, NET_PROFIT, PROFIT, RECOMMEND, RENT, SALARY |
| S8 | sales | `_s8_next_three_months_range` | FORECAST, REVENUE | - | ACCURACY, NET_LOSS, NET_PROFIT, PROFIT, RECOMMEND, RENT, SALARY |
| S9 | sales | `_s9_increase_or_decrease_next_month` | FORECAST, REVENUE, TREND | - | ACCURACY, NET_LOSS, NET_PROFIT, PROFIT, RECOMMEND, RENT, SALARY |
| S10 | sales | `_s10_revenue_target` | RECOMMEND, REVENUE | - | ACCURACY, NET_LOSS, NET_PROFIT, PROFIT, RENT, SALARY |
| S11 | sales | `_s11_feature_importances` | FACTORS, FORECAST, RANK_TOP, REVENUE | MODEL | RENT, REORDER, SALARY |
| S12 | sales | `_s12_why_change_next_week` | FORECAST, REVENUE, TREND, WHY | - | - |
| S13 | sales | `_s13_model_accuracy` | ACCURACY, FORECAST, MODEL, REVENUE | - | RENT, REORDER, SALARY |
| S14 | sales | `_s14_best_model` | ACCURACY, FORECAST, MODEL, RANK_TOP, REPORT | COMPARE, REVENUE | RENT, REORDER, SALARY |
| S15 | sales | `_s15_sales_recommendations` | RECOMMEND, REVENUE | WHY | - |
| F1 | finance | `_f1_next_week_revenue` | FORECAST, MODEL, REVENUE | TREND | - |
| F2 | finance | `_f2_growth_or_decline_signs` | TREND | - | LEAD_TIME, REORDER |
| F3 | finance | `_f3_reliability_vs_trend` | ACCURACY, COMPARE, FORECAST, TREND | MODEL, NET_PROFIT, PROFIT | LEAD_TIME, REORDER |
| F4 | finance | `_f4_financial_position_next_week` | FORECAST, STATUS, TREND | NET_PROFIT, PROFIT, REVENUE | LEAD_TIME, REORDER |
| F5 | finance | `_f5_gross_profit_but_net_loss` | GROSS_PROFIT, NET_LOSS, PROFIT, WHY | EXPENSE, NET_PROFIT, REVENUE | LEAD_TIME, REORDER |
| F6 | finance | `_f6_expense_categories_pressure` | EXPENSE, PROFIT, RANK_TOP | FACTORS, MARGIN | LEAD_TIME, REORDER |
| F7 | finance | `_f7_revenue_growth_improving_margin` | MARGIN, PROFIT, REVENUE, TREND | COMPARE, NET_PROFIT, RECOMMEND | LEAD_TIME, REORDER |
| F8 | finance | `_f8_cost_sensitivity` | EXPENSE, NET_PROFIT, PROFIT, SENSITIVITY, TREND | FORECAST | LEAD_TIME, REORDER |
| F9 | finance | `_f9_cost_structure_sustainable` | EXPENSE, STATUS | REPORT, REVENUE | LEAD_TIME, REORDER |
| F10 | finance | `_f10_more_orders_more_profit` | ORDERS, PROFIT, REVENUE | COMPARE, GROSS_PROFIT, SENSITIVITY, TREND, UNITS_SOLD | LEAD_TIME, REORDER |
| F11 | finance | `_f11_rolling_stability` | REVENUE, TREND | - | LEAD_TIME, REORDER |
| F12 | finance | `_f12_recent_vs_prev_three_weeks` | COMPARE | - | LEAD_TIME, REORDER |
| F13 | finance | `_f13_volume_or_cost_control` | EXPENSE, RECOMMEND, REVENUE, UNITS_SOLD | COMPARE, MARGIN, TREND | LEAD_TIME, REORDER |
| F14 | finance | `_f14_financial_risks` | REPORT, RISK | STATUS | LEAD_TIME, REORDER |
| F15 | finance | `_f15_profitability_strategies` | PROFIT, RECOMMEND | NET_PROFIT, TREND | LEAD_TIME, REORDER |
| I1 | inventory | `inventory_i1` | DEMAND, FORECAST, PRODUCT | - | ACCURACY, MODEL, RENT, SALARY |
| I2 | inventory | `inventory_i2` | DEMAND, FORECAST, PRODUCT, UNITS_SOLD | REVENUE | ACCURACY, MODEL, RENT, SALARY |
| I3 | inventory | `inventory_i3` | PRODUCT, STOCK, SUFFICIENT | RANK_TOP, STATUS | ACCURACY, MODEL, RENT, SALARY |
| I4 | inventory | `inventory_i4` | PRODUCT, RISK, STATUS, STOCK, SUFFICIENT | - | ACCURACY, MODEL, RENT, SALARY |
| I5 | inventory | `inventory_i5` | PRODUCT, RISK, STOCK | - | ACCURACY, MODEL, RENT, SALARY |
| I6 | inventory | `inventory_i6` | PRODUCT, REORDER, STATUS | STOCK | ACCURACY, MODEL, RENT, SALARY |
| I7 | inventory | `inventory_i7` | PRODUCT, RECOMMEND, REORDER, UNITS_SOLD | DEMAND, ORDERS, WHY | ACCURACY, MODEL, RENT, SALARY |
| I8 | inventory | `inventory_i8` | PRODUCT, RECOMMEND, REORDER | DEMAND | ACCURACY, MODEL, RENT, SALARY |
| I9 | inventory | `inventory_i9` | PRODUCT, RECOMMEND, STOCK | - | ACCURACY, MODEL, RENT, SALARY |
| I10 | inventory | `inventory_i10` | DEMAND, PRODUCT, STOCK, SUFFICIENT | REORDER, UNITS_SOLD | ACCURACY, MODEL, RENT, SALARY |
| I11 | inventory | `inventory_i11` | PRODUCT, RISK, STATUS, STOCK, WHY | - | ACCURACY, MODEL, RENT, SALARY |
| I12 | inventory | `inventory_i12` | PRODUCT, RECOMMEND, STOCK | WHY | ACCURACY, MODEL, RENT, SALARY |
| I13 | inventory | `inventory_i13` | DEMAND, LEAD_TIME, PRODUCT | REVENUE, SUPPLIER, UNITS_SOLD | ACCURACY, MODEL, RENT, SALARY |
| I14 | inventory | `inventory_i14` | COMPARE, DEMAND, FORECAST, PRODUCT, REORDER, STOCK | - | ACCURACY, MODEL, RENT, SALARY |
| I15 | inventory | `inventory_i15` | PRODUCT, STOCK | DEMAND, REPORT, TOTAL | ACCURACY, MODEL, RENT, SALARY |
| R1 | report | `period_summary` | REPORT | - | ACCURACY, MODEL, REORDER |
| C1 | customer | `top_customers` | CUSTOMER, RANK_TOP | EXPENSE, REPORT | - |

## (c) Robustness Test Results (531/564 = 94.1%)

| ID | Handler | Variants Tested | Correct | % Correct |
|---|---|---:|---:|---:|
| S1 | `_s1_total_revenue` | 12 | 12 | 100.0% |
| S2 | `_s2_high_low_month` | 12 | 12 | 100.0% |
| S3 | `_s3_compare_months` | 12 | 12 | 100.0% |
| S4 | `_s4_avg_monthly_revenue` | 12 | 12 | 100.0% |
| S5 | `_s5_revenue_trend` | 12 | 12 | 100.0% |
| S6 | `_s6_next_week_revenue` | 12 | 12 | 100.0% |
| S7 | `_s7_next_month_estimate` | 12 | 12 | 100.0% |
| S8 | `_s8_next_three_months_range` | 12 | 12 | 100.0% |
| S9 | `_s9_increase_or_decrease_next_month` | 12 | 9 | 75.0% |
| S10 | `_s10_revenue_target` | 12 | 12 | 100.0% |
| S11 | `_s11_feature_importances` | 12 | 12 | 100.0% |
| S12 | `_s12_why_change_next_week` | 12 | 12 | 100.0% |
| S13 | `_s13_model_accuracy` | 12 | 12 | 100.0% |
| S14 | `_s14_best_model` | 12 | 12 | 100.0% |
| S15 | `_s15_sales_recommendations` | 12 | 12 | 100.0% |
| F1 | `_f1_next_week_revenue` | 12 | 12 | 100.0% |
| F2 | `_f2_growth_or_decline_signs` | 12 | 12 | 100.0% |
| F3 | `_f3_reliability_vs_trend` | 12 | 12 | 100.0% |
| F4 | `_f4_financial_position_next_week` | 12 | 11 | 91.7% |
| F5 | `_f5_gross_profit_but_net_loss` | 12 | 12 | 100.0% |
| F6 | `_f6_expense_categories_pressure` | 12 | 12 | 100.0% |
| F7 | `_f7_revenue_growth_improving_margin` | 12 | 12 | 100.0% |
| F8 | `_f8_cost_sensitivity` | 12 | 12 | 100.0% |
| F9 | `_f9_cost_structure_sustainable` | 12 | 12 | 100.0% |
| F10 | `_f10_more_orders_more_profit` | 12 | 12 | 100.0% |
| F11 | `_f11_rolling_stability` | 12 | 12 | 100.0% |
| F12 | `_f12_recent_vs_prev_three_weeks` | 12 | 12 | 100.0% |
| F13 | `_f13_volume_or_cost_control` | 12 | 12 | 100.0% |
| F14 | `_f14_financial_risks` | 12 | 12 | 100.0% |
| F15 | `_f15_profitability_strategies` | 12 | 10 | 83.3% |
| I1 | `inventory_i1` | 12 | 12 | 100.0% |
| I2 | `inventory_i2` | 12 | 8 | 66.7% |
| I3 | `inventory_i3` | 12 | 11 | 91.7% |
| I4 | `inventory_i4` | 12 | 11 | 91.7% |
| I5 | `inventory_i5` | 12 | 10 | 83.3% |
| I6 | `inventory_i6` | 12 | 9 | 75.0% |
| I7 | `inventory_i7` | 12 | 12 | 100.0% |
| I8 | `inventory_i8` | 12 | 10 | 83.3% |
| I9 | `inventory_i9` | 12 | 11 | 91.7% |
| I10 | `inventory_i10` | 12 | 11 | 91.7% |
| I11 | `inventory_i11` | 12 | 7 | 58.3% |
| I12 | `inventory_i12` | 12 | 11 | 91.7% |
| I13 | `inventory_i13` | 12 | 12 | 100.0% |
| I14 | `inventory_i14` | 12 | 10 | 83.3% |
| I15 | `inventory_i15` | 12 | 8 | 66.7% |
| R1 | `period_summary` | 12 | 12 | 100.0% |
| C1 | `top_customers` | 12 | 12 | 100.0% |

## (d) 5 Worked Examples

| User Message | Extracted Concepts | Matched Canonical | Tier | Handler |
|---|---|---|---:|---|
| Give me last month's report | REPORT | Give me a business report and summary | 1 | `period_summary` |
| which item didnt sell well last month | PRODUCT, RANK_BOTTOM, UNITS_SOLD | RANK_BOTTOM | 1 | `slow_products` |
| are costs eating my earnings | EXPENSE, REVENUE | - | - | `finance` |
| tell me about the model quality | ACCURACY, MODEL | How accurate is the sales prediction model? | 2 | `_s13_model_accuracy` |
| should we increase whole wheat stock | RECOMMEND, STOCK, TREND | What is the recommended inventory action for this product? | 2 | `inventory_i12` |
