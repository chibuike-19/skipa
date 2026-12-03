# Review: summary emails against SD-Email (SD-06, SD-07)

Frontend review of the rendered output, as the frontend brief asks (§6.3: "emails, built and sent by
the backend from these designs; you review the rendered output"). For the backend agent.

- **Design:** [Store-B15](https://claude.ai/artifact/YQNrXAXnjqDJ521Ji6zHJH#artboard-Store-B15) ·
  [SD-Email](https://claude.ai/artifact/YQNrXAXnjqDJ521Ji6zHJH#artboard-SD-Email) (states `daily`
  and `weekly`).
- **Built:** `notifications/templates.ts` (`daily_summary`, `weekly_loss`, version 1),
  `notifications/summary.ts`, `reports/service.ts` `sendWeeklyLoss`, `integrations/email/resend.ts`;
  `main` at `395e798`.
- **How:** each template rendered with `render()` and `summaryLine()` from the code, with
  Adunni Mart-like figures.

## Rendered today

```text
Subject: Skipa today · Sat 22 Nov 2026

Hello Femi Ogunleye,

Here is today at your branches:

Lekki Phase 1 (LK): 151 sales, ₦2,318,400 · 146 exit checks, 2 mismatches · 1 refund request · 0 open alerts
Ikeja GRA (IK): 63 sales, ₦1,094,400 · 61 exit checks, 1 mismatch · 1 refund request · 1 open alert

Open the dashboard: https://store.skipa.example/live

Skipa
```

```text
Subject: Loss report · week of 2026-11-17 · 1 over

Hello Femi Ogunleye,

Last week against your baselines (loss rate, allowed = baseline + margin):

Lekki Phase 1 · Alcoholic drinks: 1.20% (₦48,200), allowed 1.00% · OVER
Lekki Phase 1 · Snacks: 0.40% (₦9,100), no baseline
Ikeja GRA · Alcoholic drinks: no count, allowed 1.00%

See the report: https://store.skipa.example/analytics/loss?weekStart=2026-11-17

Skipa
```

## What matches

- **Timing.** Daily at 21:30 WAT and weekly on Monday at 08:00, as the design's "when" line says.
- **Daily figures per branch.** Each branch shows its sales in naira and its exit checks with
  mismatches, the design's "By branch" block.
- **Weekly categories.** Each category shows its loss rate against its baseline, and the one over
  its allowance is marked.
- **Links.** Both open the right dashboard page. `/analytics/loss?weekStart=` lands on that week's
  loss report (the dashboard redirects it; covered by `analytics.test.tsx`).
- **Quiet days.** No summary is sent for a day with nothing in it, and the daily summary is bulk
  email that people can switch off (NT-04).

## Findings

Ranked by what a store would notice first. Each says what the design has, what is sent, and a
proposal.

### Both emails

1. **Plain text only; the design is an HTML email.** The design has the Skipa wordmark on an
   indigo header, figure tiles, sectioned lists, a pill button and a footer. `resend.ts` sends
   `text` alone. Proposal: send `html` alongside `text` (keep the text part for clients that
   block HTML). Use inline styles and a 600–680 px single column, with the tokens as literal
   hex values, since email clients don't read CSS variables.
2. **No footer.** The design ends with: "Figures come from Skipa’s records and match your
   receipts and payouts. Change which emails you get in Settings → Notifications." This is how
   a person finds the switch-off (NT-04) for a bulk email. Proposal: add it to both, with a link
   to `/settings/notifications`. Also consider a `List-Unsubscribe` header that points there.
3. **Sender.** The design sends as "Skipa for Adunni Mart <reports@…>". The code uses one
   `EMAIL_FROM` for every email. Proposal: a display name of `Skipa for {store}` on store
   emails, with the same address.

### Daily summary (SD-06)

4. **Subject.** Design: "Today at Adunni Mart · ₦3,412,800 through Skipa". Sent: "Skipa today
   · Sat 22 Nov 2026". The sent one has no store name and no figure, which is the point of the
   subject line in an inbox.
5. **No headline or totals.** The design leads with the day's total ("₦3,412,800 through Skipa
   today") and four tiles:
   - Sales: receipts, and the change on the same weekday last week.
   - Shoppers: how many were returning.
   - Exit checks: flagged and mismatches.
   - Refunds: how many are waiting for this person.

   The email has per-branch lines only. Head office, with several branches, has to add them up.
   Proposal: totals for the person's branches, plus the comparison with the same day last week.

6. **Missing blocks.** The design has "Top products" (three, units sold) and "Peak hours" (two,
   by sales). Neither is sent.
7. **Branch problems.** The design names the problem on its branch ("POS sync failed 42 min",
   in red). The email says "1 open alert" and "0 open alerts". Proposal: name each open alert's
   title, and leave the part out when there are none.
8. **"Refund request" vs "waiting for you".** The design counts refunds waiting for this
   person's decision. The email counts the day's requests, decided or not.

### Weekly loss report (SD-07)

9. **Subject.**
   - Design: "Pilot loss report · 16–22 Nov · loss down 31% on baseline".
   - Sent: "Loss report · week of 2026-11-17 · 1 over".

   The sent one has an ISO date, and its "1 over" doesn't say what it counts. Proposal: write
   the week as a date range ("17–23 Nov"), then the overall change against baseline, or "1
   category over its allowance".

10. **No overall figure.** The design's headline and tiles are:
    - the store's loss this week against its baseline;
    - the agreed margin, and whether the store is inside it;
    - mismatches out of flagged baskets;
    - skipped flagged checks.

    None of these is sent. Pilot stores are judged on them (D-21), so they matter most.

11. **"Worth a look".** The design suggests next steps, such as random checks for a category
    above baseline, or a checker whose flagged checks look too fast. Not sent. This could follow
    later; say if it's out of scope for M5.
12. **Line wording.**
    - Design: "1.2% (was 0.9%)", in red when over.
    - Sent: "1.20% (₦48,200), allowed 1.00% · OVER".

    The capitals read as shouting, and "allowed" (baseline plus margin) needs the explanation in
    the intro. In HTML, colour does that job. In the text part, "over its allowance" reads better
    than "OVER".

13. **Uncounted categories.** A category not counted yet says "no count". Proposal: "not
    counted yet: enter it in the report", with the link, so the count gets done.
14. **Who gets it: settled, no change.** The design's "To:" line lists the managers and head
    office, but the pilot loss report is for head office only (decided 3 Dec; also AD §6.9). The
    code already sends it to head office admins alone. The design's sample "To:" line is wrong,
    not the code.

## Not checked

- How the email looks in Gmail, Outlook and Apple Mail. There's no HTML to check yet; that's
  worth doing once finding 1 is built.
- The three brand modes: the email is Skipa-branded only, as the design is.
