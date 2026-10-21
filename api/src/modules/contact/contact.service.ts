import { NotFoundError } from "../../lib/errors.js";
import { asLocale } from "../../lib/locale.js";
import type { BusinessRepository } from "../businesses/business.repository.js";
import type { EmailDeliveryService } from "../mail/email-delivery.service.js";
import type { EmailOutboxRepository } from "../mail/email-outbox.repository.js";
import { contactMessage } from "../mail/templates.js";

export interface ContactInput {
  name: string;
  email: string;
  phone?: string;
  orderNumber?: number;
  message: string;
}

/**
 * A customer writes to a shop: the message goes to its owners and managers (each in their
 * language), with Reply-To set to the customer. Nothing is sent to the address the visitor typed
 * — an automatic reply would let anyone use the shop to email strangers.
 */
export class ContactService {
  constructor(
    private readonly businesses: BusinessRepository,
    private readonly outbox: EmailOutboxRepository,
    private readonly emails: EmailDeliveryService,
  ) {}

  async send(shopSlug: string, input: ContactInput): Promise<void> {
    const shop = await this.businesses.findBySlug(shopSlug);
    if (!shop || shop.status !== "ACTIVE") throw new NotFoundError("Shop");
    const recipients = await this.businesses.contactRecipients(shop.id);
    const ids: string[] = [];
    for (const recipient of recipients) {
      ids.push(await this.outbox.enqueue({ ...contactMessage(asLocale(recipient.locale), recipient.email, { shopName: shop.name, ...input }), replyTo: input.email }));
    }
    await this.emails.deliverNow(ids);
  }
}
