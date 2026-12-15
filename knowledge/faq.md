# ASpread — Frequently Asked Questions (FAQ)

- **Document ID**: `knowledge/faq.md`

### 1. Does ASpread AI support voice notes or phone calls?
No. ASpread AI supports **text chat** in the web dashboard and **text/template messages** via the official Meta WhatsApp Business Cloud API only. Voice recording, speech-to-text, text-to-speech, and audio conversations are out of scope.

### 2. How are team members onboarded?
Team access is invitation-only. An `owner` or `admin` creates an invitation from **Team -> Invite Member**, which generates a hashed one-time `/invite/<token>` onboarding link. Public open registration is disabled once the initial studio owner workspace is initialized.

### 3. How does WhatsApp verification work for employees?
An employee's E.164 phone number must be registered and marked verified in `whatsapp_contacts` before they can receive operational alerts or execute permitted AI commands via WhatsApp. Unverified numbers are blocked and logged.

### 4. When are WhatsApp templates required instead of free-form text?
Meta WhatsApp Business Cloud API permits free-form text replies only within **24 hours** of the contact's last inbound message. Outside the 24-hour customer service window, an approved Meta message template must be used.

### 5. Which actions require owner approval?
Quotations, discounts, financial commitments, marketing campaigns, permanent deletions, and role or AI permission changes always require explicit `owner` approval through the **Approvals** queue.
