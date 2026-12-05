# SCRUM-330 — Download PDF from historical analysis

Status: IN_PROGRESS. Owner: Sofia. Parent: US26 / SCRUM-124.

Request a report for the active period and scope with the minimum-duration filter state (F-77, F-78, F-80). The current frontend supports a binary response. Confirm the PDF generation boundary with SCRUM-329.

| Acceptance | Verification |
|---|---|
| A successful PDF response starts a download for the selected filters | Simulated HTTP response in `HistoryDownloads.integration.test.tsx` |
| Invalid file responses show an error and allow retry | Simulated JSON response in the same test |
| The user can prepare and open the returned PDF in a new tab. Changing filters removes the previous preview. | Simulated PDF response and filter change in `HistoryDownloads.integration.test.tsx` |
| The PDF charts, indicators, traceability header and filter declaration match the selected period and scope | Pending the confirmed report contract and inspection of the resulting PDF |

The Reports page can embed the returned PDF and offers a new-tab fallback. Successful downloads display the actual file name and size, with a repeat-download link to the same bytes. The confirmation flow was tested with a simulated download. Checking the one-substation/month PDF layout and its generation metadata still requires the shared backend contract.
