# NVC eKey Holder Onboarding Portal

This app provides a guided, interactive onboarding portal for new eKey holders and sends agreement confirmation emails through Resend.

## What this build includes
- **Step 1: Welcome** with animated icons and NVC-branded visual treatment.
- **Step 2: Policies** with 9 expandable cards and mandatory per-policy acknowledgements.
- **Step 3: Agreement** with key holder details, credential details, and flexible acknowledgements:
  - typed signature
  - drawn signature (canvas)
  - uploaded image signature
- **Step 4: Confirmation** with agreement summary and next-step messaging.
- Backend API to send email to the key-holder email with BCC to `hello@nvcfpt.org`.

## Run locally
```bash
PORT=3000 RESEND_API_KEY=your_key RESEND_FROM_EMAIL="NVC eKey Onboarding <onboarding@nvcfp.org>" npm start
```
Then open http://localhost:3000.

## API endpoint
`POST /api/submit-agreement`

Validation rules:
- all required form fields must be present
- key-holder email must be valid
- exactly 9 policies must be provided and all must be acknowledged
- both signatures must be present in selected modes

## Deployment notes
- Set `RESEND_API_KEY` and a verified `RESEND_FROM_EMAIL` in your host environment.
- Resend must have a verified sending domain for production deliverability.
