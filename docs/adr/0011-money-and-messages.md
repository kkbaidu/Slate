# 11. Money and messages

Date: 30 December 2026. Status: proposed (Phase 4).

## Decision

- Each shop saves its own Paystack secret key, encrypted with the server key that protects client
  notes. Live keys are refused unless the server allows them.
- A deposit counts as paid only when Paystack's verify call says success, in GHS, for at least the
  amount. The webhook's signature is checked first. Returning from the payment page also verifies, so
  a missed webhook does not strand a booking.
- Money arriving after the hold lapsed takes the same time again if it is free, and is refunded if not.
- A customer cancelling inside the free period gets the deposit back; later, or a no-show, does not.
  The shop cancelling always returns it.
- Without Paystack, the customer sends MoMo with a short reference and staff confirm it in the diary.
  The time is held for three hours, never past the appointment. Paystack holds last twenty minutes.
- Texts are read from the booking history by a worker in the API process, not sent from each screen.
  A text is claimed before sending, so a fault can lose one but never sends two.
- Texts are one plain segment and say GHS, not ₵. The shop's own changes wait until 07:00. A customer's
  own booking is confirmed at once, whatever the hour.
- At most 200 texts a day for a shop and 6 for a number.
- The job library named in the plan (pg-boss) is not used: one outbox table is enough for one server.
- ApexCharts 8.10.2 is used for fixed charts only. Its free licence has a revenue limit; re-read it
  before selling.

## Not verified against a real account

- **Paystack:** request shapes come from PaystackOSS/openapi and webhook signing from
  PaystackOSS/woo-paystack. Paystack's documentation could not be read.
- **Refunds:** Slate asks for one and shows it as requested. It does not listen for refund events, whose
  names are unconfirmed, so the owner marks it returned.
- **Arkesel:** endpoint and fields come from a 2023 blog post. Its success and error responses are guessed.
- **Fees:** what Paystack keeps on a payment or a refund is not shown or accounted for.

## Limits before real customers

- A customer who sends MoMo and cancels, or lets the hold lapse, before staff confirm leaves no record
  of money to return.
- Unconfirmed phone numbers: someone can have texts sent to a number that is not theirs, within the limits.
- No bot check, email messages, staff push notifications or marketing consent screen.
- If the server stops mid-send, that text stays marked as sending and is counted as not gone.

## Checked against Paystack test mode, 30 December 2026

Done with a test key: starting a charge in GHS, paying it with a test card, returning to Slate, verifying,
and asking for a refund (Paystack showed it as pending). One difference: Paystack refuses an email ending
in `.invalid`, so the placeholder now ends in `example.com` until `PAYMENT_EMAIL_DOMAIN` is set.

Arkesel: a test text sent with an approved sender ID arrived on the owner's phone.

Still not checked: the webhook (it needs a public address), a mobile money payment through Paystack, and
what Arkesel answers when it refuses a text.
