# ASpread — Frequently Asked Questions (FAQ)

- **Document ID**: `knowledge/faq.md`

### 1. Does ASpread AI support voice notes or phone calls?
No. ASpread AI supports **text chat** in the web dashboard and **text messages** via the official Telegram Bot API only. Voice recording, speech-to-text, text-to-speech, and audio conversations are out of scope.

### 2. How are team members onboarded?
Team access is invitation-only. An `owner` or `admin` creates an invitation from **Team -> Invite Member**, which generates a hashed one-time `/invite/<token>` onboarding link. Public open registration is disabled once the initial studio owner workspace is initialized.

### 3. How does Telegram verification work for employees?
An employee's Telegram `telegram_chat_id` or `@username` must be registered and marked verified in `telegram_contacts` before they can receive operational alerts or execute permitted AI commands via Telegram. Unverified accounts are blocked and logged.

### 4. How does a pre-registered `@username` link to a chat ID?
Telegram's Bot API requires a user's numeric `chat_id` before outbound messages can be delivered. Once an admin verifies an employee's `@username` in **Team**, the employee sends `/start` once to the ASpread Telegram bot, which automatically binds their `telegram_chat_id`.

### 5. Which actions require owner approval?
Quotations, discounts, financial commitments, marketing campaigns, permanent deletions, and role or AI permission changes always require explicit `owner` approval through the **Approvals** queue.
