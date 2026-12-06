## ADDED Requirements

### Requirement: Personal card budgets
The dashboard SHALL show active cards in priority order, with a personal monthly spending ceiling independent of bank credit. A missing ceiling and a zero ceiling SHALL be distinct. Recording expenses SHALL remain possible after a ceiling is exceeded.

#### Scenario: Spending exceeds a ceiling of zero
- GIVEN the card ceiling is set to zero
- WHEN a recorded purchase is allocated to the selected month
- THEN remaining budget is zero and the excess equals the purchase
- AND the application keeps the purchase and its history

### Requirement: Credit obligations by due date
The dashboard SHALL count each credit obligation in the half of the month containing its estimated due date. It SHALL keep commitments of archived cards, count individual installments instead of the purchase total and match each recorded recurring charge to at most one fixed-payment rule occurrence. A credit payment or internal transfer classified with its corresponding category SHALL not generate a second consumption event.

#### Scenario: One charge on each side of the boundary
- GIVEN charges are due on the 15th and the 16th
- WHEN the month is displayed
- THEN each charge appears in its respective half and their sum matches the monthly total

### Requirement: Income forecast
The application SHALL project weekly, twice-monthly or monthly income from calendar dates in settings without recording transactions. It SHALL compare the projection with known obligations and flag half-month funding gaps without assuming a starting bank balance.

#### Scenario: Five weekly paydays
- GIVEN an income schedule with an anchor weekday occurring five times in the month
- WHEN the month is displayed
- THEN all five receipts are included

### Requirement: Recorded category history
The dashboard SHALL use up to the three most recent completed months from the available movement history, treating quiet months in that window as zero and excluding projected fixed expenses. It SHALL show at most four rows before overflow while keeping the remaining categories reachable.

#### Scenario: More than four categories
- GIVEN six categories in the summary
- WHEN the dashboard opens
- THEN four rows fit in the list and the other two can be reached by scrolling without moving the heading

### Requirement: Wallet navigation and compatibility
Dashboard and cards SHALL share a keyboard- and touch-operable horizontal scroller. Cards SHALL show one full card per position and omit the global credit summary. Existing records and old backups SHALL remain readable; planning SHALL work offline.

#### Scenario: Card without a cycle
- GIVEN an active debit card
- WHEN it comes into view
- THEN its budget is available without credit-only cutoff or payment dates

### Requirement: Draft purchase simulation
New transaction SHALL offer an optional preview for an expense using the same amount, payment method, card and installment terms as the draft. The preview SHALL NOT write to storage. It SHALL show how this purchase changes the known card budget and projected balance when configured, mark missing inputs or forecasts, and not assert access to actual bank funds.

#### Scenario: Comparing an installment purchase
- GIVEN a card with a personal ceiling and a recorded income schedule
- WHEN the user previews a valid expense at installments
- THEN the preview uses the existing cutoff and installment rules
- AND shows the resulting impact without creating any transaction

### Requirement: Fixed payment days
New credit cards SHALL use an explicit day of month for payment. The date SHALL be the next applicable calendar occurrence for the statement, using the next month if the configured payment day is less than or equal to the nominal cutoff day. A missing calendar day SHALL use the month's last day. Existing cards SHALL keep their relative rule until an explicit day is saved.

#### Scenario: February and an existing card
- GIVEN a card cuts on the 18th and pays on the 31st
- WHEN February has 28 days
- THEN the estimated payment date is February 28
- AND a separate legacy card remains on its historical offset until edited

### Requirement: First-use guidance
The app SHALL allow an optional three-step tour with real links to income settings, new card and new transaction. Users SHALL be able to skip, resume and reopen it from Settings. The home payment warning SHALL appear above the month selector and any invitation. Settings SHALL group currency and the income schedule without exposing the old global spending limit.

#### Scenario: The card is due today
- GIVEN a credit card with an estimated payment due today
- WHEN the user opens Inicio and selects another month
- THEN the warning stays first and is based on today's date
