# HopeHaven Foundation — redesign v2

## Included
- Clean white overall background with restrained sage/forest-green accents.
- Longer responsive homepage with photographic sections.
- Campaign progress display: $213,000 raised against a $500,000 goal (42.6%), shown as a foundation-supplied figure.
- Donation amount selector: $100, $500, $1,000 and custom amount.
- Gift-card contribution enquiry UI with brand selection and optional purchase-receipt image preview.
- No crypto payment content.

## Not production-ready
The enquiry form is a front-end preview only. It does not transmit or store submissions and there is no admin dashboard/backend. It deliberately does not collect redeemable gift-card codes, PINs, barcodes or card photos exposing them. Do not publish as a live donation collection system until a legitimate, verifiable contribution arrangement and secure backend are implemented.


## Multiple receipt uploads

The contribution form accepts up to five JPG, PNG, or WebP purchase-receipt images (maximum 5 MB each). The API stores each image privately in the `RECEIPTS` R2 bucket and stores the JSON array of object keys in the existing `submissions.receipt_key` column. No database migration is required.

After deploying this version, new submissions use the multi-receipt format. Existing submissions remain unchanged. Do not upload gift-card numbers, PINs, barcodes, or claim codes.
