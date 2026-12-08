# Project review after Milestone 10 (8 December 2026)

## What was reviewed
- **Pages:** every page reachable by links, signed in as super admin, English and Arabic, desktop and phone width (66 page shapes each): errors, broken links and pictures, missing translations, sideways scrolling, unlabeled fields. Forms were not all submitted.
- **Code:** server actions and data loading for orders, catalogue, inventory, customers, settings, staff, finance and incoming WhatsApp. Storage, analytics and loyalty code was not re-read; it relies on its milestone tests.
- **Specification:** sections 5–11, 13, 14 and 18–21 compared with what exists.

## Fixed
| Problem | Effect |
|---|---|
| No screen for manual order entry (section 7) | Phone and chat orders could not be recorded |
| Unmatched WhatsApp pictures could not be attached to an order (section 6.2) | Staff had to download and re-upload a receipt |
| Discount code start and end were read as UTC | Codes started and ended 2–3 hours late |
| Editing a customer's phone saved it as typed | The next order could create a duplicate customer |
| Sales, profit and product pages scrolled sideways on phones | Layout |
| Some admin fields had no label for screen readers | Accessibility |
| Admin guide said cancelling always returns stock | It does only before preparation starts |

## Differences from the specification, left for the owner to decide
| Section | Today | Missing |
|---|---|---|
| 9.6 | Six fixed roles, assigned per person | Editing what each role may do from the admin |
| 8.5 | Notes on customers and orders | Notes on a WhatsApp conversation |
| 9.1 | ERP home shows counts per stage; money, best sellers and stock are on their own pages | One dashboard with all figures |
| 9.4 | Customer search; segment filters under analytics | Filters on the customer list |
| 5.2 | Short home page; offers, best sellers and new arrivals have their own pages (redesign of 5 December) | Those sections, categories, "why us" and testimonials on the home page |
| 8.2 | The assistant answers simple questions | Browsing and ordering inside WhatsApp; to be settled when Meta is connected |

## Still not verified
WhatsApp with Meta; load testing; restoring from a backup.
