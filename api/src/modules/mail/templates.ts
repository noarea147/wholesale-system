import { isRightToLeft, type Locale } from "../../lib/locale.js";
import type { MailMessage } from "./mailer.js";

const HTML_ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

/** Every user-supplied value goes through this before landing in HTML. */
function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => HTML_ESCAPES[char]!);
}

type OrderStatusLine = "CONFIRMED" | "READY_FOR_PICKUP" | "OUT_FOR_DELIVERY" | "COMPLETED" | "CANCELLED";

/** Everything the emails say, per language. French is typed against English: a missing sentence does not compile. */
const en = {
  ignore: "If you did not request this, you can ignore this email.",
  orPaste: "Or paste this link into your browser:",
  hi: (name: string) => `Hi ${name},`,
  verify: {
    subject: "Confirm your email address",
    title: "Confirm your email",
    body: "Confirm your email address to finish setting up your account.",
    button: "Confirm email",
    expires: (hours: number) => `This link expires in ${hours} hours.`,
  },
  reset: {
    subject: "Reset your password",
    title: "Reset your password",
    body: "We received a request to reset your password.",
    button: "Choose a new password",
    expires: (minutes: number) => `This link expires in ${minutes} minutes and can be used once.`,
  },
  orderPlaced: {
    subject: (shop: string, number: number) => `${shop}: order #${number} received`,
    title: (number: number) => `Order #${number} received`,
    body: (shop: string, total: string) => `${shop} has received your order. Total: ${total}.`,
    payDelivery: "Pay in cash when your order is delivered.",
    payPickup: "Pay when you pick up your order.",
    button: "Track your order",
  },
  emailChange: {
    subject: "Confirm your new email address",
    title: "Confirm your new email",
    body: "Confirm that you want to use this address for your account.",
    button: "Confirm new email",
    expires: (minutes: number) => `This link expires in ${minutes} minutes.`,
  },
  emailChanged: {
    subject: "Your email address was changed",
    body: (email: string) => `Your account now uses ${email}. All devices were signed out.`,
    warning: "If you did not do this, reset your password and contact support immediately.",
  },
  invitation: {
    subject: (inviter: string, business: string) => `${inviter} invited you to ${business}`,
    title: (business: string) => `Join ${business}`,
    body: (inviter: string, business: string, role: string) => `${inviter} invited you to join ${business} as ${role}.`,
    button: "Accept invitation",
    how: (days: number) => `Sign in (or create an account) with this email address to accept. The invitation expires in ${days} days.`,
    roles: { OWNER: "owner", MANAGER: "manager", STAFF: "staff" } as Record<string, string>,
  },
  orderStatus: {
    title: (number: number) => `Order #${number}`,
    line: {
      CONFIRMED: "has been confirmed",
      READY_FOR_PICKUP: "is ready for pickup",
      OUT_FOR_DELIVERY: "is on its way",
      COMPLETED: "is complete. Thank you for your order!",
      CANCELLED: "has been cancelled",
    } as Record<OrderStatusLine, string>,
    updated: "was updated",
    subject: (shop: string, number: number, line: string) => `${shop}: order #${number} ${line}`,
    body: (line: string) => `Your order ${line}`,
    reason: (reason: string) => `Reason: ${reason}`,
    button: "View your order",
  },
  contact: {
    subject: (shop: string, name: string) => `${shop}: message from ${name}`,
    from: (name: string, email: string, phone?: string) => `From ${name} <${email}>${phone ? `, ${phone}` : ""}`,
    order: (number: number) => `About order #${number}`,
    reply: "Reply to this email to answer the customer.",
  },
  refund: {
    subject: (shop: string, number: number) => `${shop}: refund for order #${number}`,
    body: (shop: string, total: string) => `${shop} has refunded ${total} for items you returned.`,
    document: (number: string) => `Credit note ${number} is available on your order page.`,
    button: "View your order",
  },
  amended: {
    subject: (shop: string, number: number) => `${shop}: order #${number} was changed`,
    body: (shop: string) => `${shop} changed the items of your order.`,
    reason: (reason: string) => `Reason: ${reason}`,
    total: (total: string) => `New total: ${total}.`,
    button: "View your order",
  },
  trade: {
    approved: "Your trade account is approved",
    applied: "Your trade account application",
    approvedBody: "Sign in to see your wholesale prices.",
    rejectedBody: (shop: string) => `${shop} could not approve your application at this time.`,
    button: (shop: string) => `Visit ${shop}`,
  },
};

const fr: typeof en = {
  ignore: "Si vous n'êtes pas à l'origine de cette demande, ignorez cet e-mail.",
  orPaste: "Ou copiez ce lien dans votre navigateur :",
  hi: (name) => `Bonjour ${name},`,
  verify: {
    subject: "Confirmez votre adresse e-mail",
    title: "Confirmez votre e-mail",
    body: "Confirmez votre adresse e-mail pour terminer la création de votre compte.",
    button: "Confirmer l'e-mail",
    expires: (hours) => `Ce lien expire dans ${hours} heures.`,
  },
  reset: {
    subject: "Réinitialisez votre mot de passe",
    title: "Réinitialisez votre mot de passe",
    body: "Nous avons reçu une demande de réinitialisation de votre mot de passe.",
    button: "Choisir un nouveau mot de passe",
    expires: (minutes) => `Ce lien expire dans ${minutes} minutes et ne sert qu'une fois.`,
  },
  orderPlaced: {
    subject: (shop, number) => `${shop} : commande n° ${number} reçue`,
    title: (number) => `Commande n° ${number} reçue`,
    body: (shop, total) => `${shop} a bien reçu votre commande. Total : ${total}.`,
    payDelivery: "Vous payez en espèces à la livraison.",
    payPickup: "Vous payez au retrait de la commande.",
    button: "Suivre ma commande",
  },
  emailChange: {
    subject: "Confirmez votre nouvelle adresse e-mail",
    title: "Confirmez votre nouvel e-mail",
    body: "Confirmez que vous souhaitez utiliser cette adresse pour votre compte.",
    button: "Confirmer la nouvelle adresse",
    expires: (minutes) => `Ce lien expire dans ${minutes} minutes.`,
  },
  emailChanged: {
    subject: "Votre adresse e-mail a été modifiée",
    body: (email) => `Votre compte utilise désormais ${email}. Tous les appareils ont été déconnectés.`,
    warning: "Si ce n'est pas vous, réinitialisez votre mot de passe et contactez le support immédiatement.",
  },
  invitation: {
    subject: (inviter, business) => `${inviter} vous invite chez ${business}`,
    title: (business) => `Rejoindre ${business}`,
    body: (inviter, business, role) => `${inviter} vous invite à rejoindre ${business} en tant que ${role}.`,
    button: "Accepter l'invitation",
    how: (days) => `Connectez-vous (ou créez un compte) avec cette adresse e-mail pour accepter. L'invitation expire dans ${days} jours.`,
    roles: { OWNER: "propriétaire", MANAGER: "responsable", STAFF: "employé" },
  },
  orderStatus: {
    title: (number) => `Commande n° ${number}`,
    line: {
      CONFIRMED: "a été confirmée",
      READY_FOR_PICKUP: "est prête à être retirée",
      OUT_FOR_DELIVERY: "est en route",
      COMPLETED: "est terminée. Merci pour votre commande !",
      CANCELLED: "a été annulée",
    },
    updated: "a été mise à jour",
    subject: (shop, number, line) => `${shop} : la commande n° ${number} ${line}`,
    body: (line) => `Votre commande ${line}`,
    reason: (reason) => `Raison : ${reason}`,
    button: "Voir ma commande",
  },
  contact: {
    subject: (shop, name) => `${shop} : message de ${name}`,
    from: (name, email, phone) => `De ${name} <${email}>${phone ? `, ${phone}` : ""}`,
    order: (number) => `Au sujet de la commande n° ${number}`,
    reply: "Répondez à cet e-mail pour répondre au client.",
  },
  refund: {
    subject: (shop, number) => `${shop} : remboursement de la commande n° ${number}`,
    body: (shop, total) => `${shop} vous a remboursé ${total} pour les articles retournés.`,
    document: (number) => `L'avoir ${number} est disponible sur la page de votre commande.`,
    button: "Voir ma commande",
  },
  amended: {
    subject: (shop, number) => `${shop} : la commande n° ${number} a été modifiée`,
    body: (shop) => `${shop} a modifié les articles de votre commande.`,
    reason: (reason) => `Raison : ${reason}`,
    total: (total) => `Nouveau total : ${total}.`,
    button: "Voir ma commande",
  },
  trade: {
    approved: "Votre compte professionnel est accepté",
    applied: "Votre demande de compte professionnel",
    approvedBody: "Connectez-vous pour voir vos prix professionnels.",
    rejectedBody: (shop) => `${shop} n'a pas pu accepter votre demande pour le moment.`,
    button: (shop) => `Aller sur ${shop}`,
  },
};

const ar: typeof en = {
  ignore: "إذا لم تطلب ذلك، يمكنك تجاهل هذه الرسالة.",
  orPaste: "أو انسخ هذا الرابط في متصفحك:",
  hi: (name) => `مرحبًا ${name}،`,
  verify: {
    subject: "أكّد عنوان بريدك الإلكتروني",
    title: "أكّد بريدك الإلكتروني",
    body: "أكّد عنوان بريدك الإلكتروني لإكمال إنشاء حسابك.",
    button: "تأكيد البريد الإلكتروني",
    expires: (hours) => `تنتهي صلاحية هذا الرابط بعد ${hours} ساعة.`,
  },
  reset: {
    subject: "إعادة تعيين كلمة المرور",
    title: "إعادة تعيين كلمة المرور",
    body: "تلقّينا طلبًا لإعادة تعيين كلمة المرور الخاصة بك.",
    button: "اختيار كلمة مرور جديدة",
    expires: (minutes) => `تنتهي صلاحية هذا الرابط بعد ${minutes} دقيقة ويُستعمل مرة واحدة فقط.`,
  },
  orderPlaced: {
    subject: (shop, number) => `${shop}: تم استلام الطلب رقم ${number}`,
    title: (number) => `تم استلام الطلب رقم ${number}`,
    body: (shop, total) => `استلم ${shop} طلبك. المجموع: ${total}.`,
    payDelivery: "تدفع نقدًا عند تسلّم طلبك.",
    payPickup: "تدفع عند استلام طلبك من المتجر.",
    button: "تتبّع طلبك",
  },
  emailChange: {
    subject: "أكّد عنوان بريدك الإلكتروني الجديد",
    title: "أكّد بريدك الإلكتروني الجديد",
    body: "أكّد أنك تريد استعمال هذا العنوان لحسابك.",
    button: "تأكيد العنوان الجديد",
    expires: (minutes) => `تنتهي صلاحية هذا الرابط بعد ${minutes} دقيقة.`,
  },
  emailChanged: {
    subject: "تم تغيير عنوان بريدك الإلكتروني",
    body: (email) => `يستعمل حسابك الآن ${email}. تم تسجيل الخروج من جميع الأجهزة.`,
    warning: "إذا لم تقم بذلك، أعد تعيين كلمة المرور وتواصل مع الدعم فورًا.",
  },
  invitation: {
    subject: (inviter, business) => `دعاك ${inviter} إلى ${business}`,
    title: (business) => `انضم إلى ${business}`,
    body: (inviter, business, role) => `دعاك ${inviter} للانضمام إلى ${business} بصفة ${role}.`,
    button: "قبول الدعوة",
    how: (days) => `سجّل الدخول (أو أنشئ حسابًا) بهذا البريد الإلكتروني لقبول الدعوة. تنتهي صلاحية الدعوة بعد ${days} يومًا.`,
    roles: { OWNER: "مالك", MANAGER: "مسؤول", STAFF: "موظف" },
  },
  orderStatus: {
    title: (number) => `الطلب رقم ${number}`,
    line: {
      CONFIRMED: "تم تأكيده",
      READY_FOR_PICKUP: "جاهز للاستلام من المتجر",
      OUT_FOR_DELIVERY: "في الطريق إليك",
      COMPLETED: "اكتمل. شكرًا لطلبك!",
      CANCELLED: "تم إلغاؤه",
    },
    updated: "تم تحديثه",
    subject: (shop, number, line) => `${shop}: الطلب رقم ${number} ${line}`,
    body: (line) => `طلبك ${line}`,
    reason: (reason) => `السبب: ${reason}`,
    button: "عرض طلبك",
  },
  contact: {
    subject: (shop, name) => `${shop}: رسالة من ${name}`,
    from: (name, email, phone) => `من ${name} <${email}>${phone ? `، ${phone}` : ""}`,
    order: (number) => `بخصوص الطلب رقم ${number}`,
    reply: "ردّ على هذه الرسالة لإجابة العميل.",
  },
  refund: {
    subject: (shop, number) => `${shop}: استرجاع مبلغ من الطلب رقم ${number}`,
    body: (shop, total) => `أرجع لك ${shop} مبلغ ${total} مقابل المنتجات المُعادة.`,
    document: (number) => `الفاتورة التعديلية (Avoir) ${number} متاحة في صفحة طلبك.`,
    button: "عرض طلبك",
  },
  amended: {
    subject: (shop, number) => `${shop}: تم تعديل الطلب رقم ${number}`,
    body: (shop) => `عدّل ${shop} منتجات طلبك.`,
    reason: (reason) => `السبب: ${reason}`,
    total: (total) => `المجموع الجديد: ${total}.`,
    button: "عرض طلبك",
  },
  trade: {
    approved: "تمت الموافقة على حسابك المهني",
    applied: "طلب حسابك المهني",
    approvedBody: "سجّل الدخول لرؤية أسعار الجملة الخاصة بك.",
    rejectedBody: (shop) => `تعذّر على ${shop} قبول طلبك في الوقت الحالي.`,
    button: (shop) => `زيارة ${shop}`,
  },
};

const COPY: Record<Locale, typeof en> = { en, fr, ar };

function layout(locale: Locale, title: string, bodyHtml: string): string {
  return `<!doctype html><html lang="${locale}" dir="${isRightToLeft(locale) ? "rtl" : "ltr"}"><body style="font-family:Arial,sans-serif;max-width:560px;margin:auto;padding:24px;color:#1a1a1a">
<h1 style="font-size:20px">${escapeHtml(title)}</h1>${bodyHtml}
<p style="color:#666;font-size:12px;margin-top:32px">${escapeHtml(COPY[locale].ignore)}</p>
</body></html>`;
}

function button(locale: Locale, url: string, label: string): string {
  return `<p><a href="${escapeHtml(url)}" style="display:inline-block;padding:10px 18px;background:#111;color:#fff;border-radius:6px;text-decoration:none">${escapeHtml(label)}</a></p>
<p style="font-size:12px;color:#666">${escapeHtml(COPY[locale].orPaste)}<br>${escapeHtml(url)}</p>`;
}

const p = (text: string) => `<p>${escapeHtml(text)}</p>`;

export function verifyEmailMessage(locale: Locale, to: string, fullName: string, url: string, ttlHours: number): MailMessage {
  const c = COPY[locale];
  return {
    to,
    subject: c.verify.subject,
    html: layout(locale, c.verify.title, `${p(c.hi(fullName))}${p(c.verify.body)}${button(locale, url, c.verify.button)}${p(c.verify.expires(ttlHours))}`),
    text: `${c.hi(fullName)}\n\n${c.verify.body}\n${url}\n\n${c.verify.expires(ttlHours)}`,
  };
}

export function passwordResetMessage(locale: Locale, to: string, fullName: string, url: string, ttlMinutes: number): MailMessage {
  const c = COPY[locale];
  return {
    to,
    subject: c.reset.subject,
    html: layout(locale, c.reset.title, `${p(c.hi(fullName))}${p(c.reset.body)}${button(locale, url, c.reset.button)}${p(c.reset.expires(ttlMinutes))}`),
    text: `${c.hi(fullName)}\n\n${c.reset.body}\n${url}\n\n${c.reset.expires(ttlMinutes)}`,
  };
}

export function orderPlacedMessage(
  locale: Locale,
  to: string,
  order: { shopName: string; number: number; contactName: string; total: string; fulfilment: "DELIVERY" | "PICKUP" },
  url: string,
): MailMessage {
  const c = COPY[locale].orderPlaced;
  const hi = COPY[locale].hi(order.contactName);
  const payment = order.fulfilment === "DELIVERY" ? c.payDelivery : c.payPickup;
  const body = c.body(order.shopName, order.total);
  return {
    to,
    subject: c.subject(order.shopName, order.number),
    html: layout(locale, c.title(order.number), `${p(hi)}${p(body)}${p(payment)}${button(locale, url, c.button)}`),
    text: `${hi}\n\n${body}\n${payment}\n\n${c.button}: ${url}`,
  };
}

export function emailChangeMessage(locale: Locale, to: string, fullName: string, url: string, ttlMinutes: number): MailMessage {
  const c = COPY[locale];
  return {
    to,
    subject: c.emailChange.subject,
    html: layout(locale, c.emailChange.title, `${p(c.hi(fullName))}${p(c.emailChange.body)}${button(locale, url, c.emailChange.button)}${p(c.emailChange.expires(ttlMinutes))}`),
    text: `${c.hi(fullName)}\n\n${c.emailChange.body}\n${url}\n\n${c.emailChange.expires(ttlMinutes)}`,
  };
}

/** Sent to the old address after an email change, so a hijack never goes unnoticed. */
export function emailChangedNotice(locale: Locale, to: string, fullName: string, newEmail: string): MailMessage {
  const c = COPY[locale];
  return {
    to,
    subject: c.emailChanged.subject,
    html: layout(locale, c.emailChanged.subject, `${p(c.hi(fullName))}${p(c.emailChanged.body(newEmail))}${p(c.emailChanged.warning)}`),
    text: `${c.hi(fullName)}\n\n${c.emailChanged.body(newEmail)}\n${c.emailChanged.warning}`,
  };
}

export function invitationMessage(
  locale: Locale,
  to: string,
  invite: { businessName: string; inviterName: string; role: string },
  url: string,
  ttlDays: number,
): MailMessage {
  const c = COPY[locale].invitation;
  const body = c.body(invite.inviterName, invite.businessName, c.roles[invite.role] ?? invite.role.toLowerCase());
  return {
    to,
    subject: c.subject(invite.inviterName, invite.businessName),
    html: layout(locale, c.title(invite.businessName), `${p(body)}${button(locale, url, c.button)}${p(c.how(ttlDays))}`),
    text: `${body}\n\n${c.button}: ${url}\n\n${c.how(ttlDays)}`,
  };
}

export function orderStatusMessage(
  locale: Locale,
  to: string,
  order: { shopName: string; number: number; contactName: string; status: string; cancelReason: string | null },
  url: string,
): MailMessage {
  const c = COPY[locale].orderStatus;
  const hi = COPY[locale].hi(order.contactName);
  const line = c.line[order.status as OrderStatusLine] ?? c.updated;
  const reason = order.status === "CANCELLED" && order.cancelReason ? c.reason(order.cancelReason) : "";
  return {
    to,
    subject: c.subject(order.shopName, order.number, line.split(".")[0]!),
    html: layout(locale, c.title(order.number), `${p(hi)}${p(c.body(line))}${reason ? p(reason) : ""}${button(locale, url, c.button)}`),
    text: `${hi}\n\n${c.body(line)}\n${reason}\n\n${c.button}: ${url}`,
  };
}

export function tradeDecisionMessage(
  locale: Locale,
  to: string,
  decision: { shopName: string; contactName: string; approved: boolean; note: string | null },
  url: string,
): MailMessage {
  const c = COPY[locale].trade;
  const hi = COPY[locale].hi(decision.contactName);
  const headline = decision.approved ? c.approved : c.applied;
  const body = decision.approved ? c.approvedBody : c.rejectedBody(decision.shopName);
  return {
    to,
    subject: `${decision.shopName}: ${headline.toLowerCase()}`,
    html: layout(locale, headline, `${p(hi)}${p(body)}${decision.note ? p(decision.note) : ""}${button(locale, url, c.button(decision.shopName))}`),
    text: `${hi}\n\n${body}\n${decision.note ?? ""}\n\n${url}`,
  };
}

export function orderAmendedMessage(
  locale: Locale,
  to: string,
  order: { shopName: string; number: number; contactName: string; total: string; reason: string },
  url: string,
): MailMessage {
  const c = COPY[locale].amended;
  const hi = COPY[locale].hi(order.contactName);
  return {
    to,
    subject: c.subject(order.shopName, order.number),
    html: layout(locale, c.subject(order.shopName, order.number), `${p(hi)}${p(c.body(order.shopName))}${p(c.reason(order.reason))}${p(c.total(order.total))}${button(locale, url, c.button)}`),
    text: `${hi}\n\n${c.body(order.shopName)}\n${c.reason(order.reason)}\n${c.total(order.total)}\n\n${c.button}: ${url}`,
  };
}

export function refundMessage(
  locale: Locale,
  to: string,
  order: { shopName: string; number: number; contactName: string; total: string; creditNote: string },
  url: string,
): MailMessage {
  const c = COPY[locale].refund;
  const hi = COPY[locale].hi(order.contactName);
  return {
    to,
    subject: c.subject(order.shopName, order.number),
    html: layout(locale, c.subject(order.shopName, order.number), `${p(hi)}${p(c.body(order.shopName, order.total))}${p(c.document(order.creditNote))}${button(locale, url, c.button)}`),
    text: `${hi}\n\n${c.body(order.shopName, order.total)}\n${c.document(order.creditNote)}\n\n${c.button}: ${url}`,
  };
}

/** A customer's message to a shop (contact form). Every customer-typed value is escaped. */
export function contactMessage(
  locale: Locale,
  to: string,
  message: { shopName: string; name: string; email: string; phone?: string; orderNumber?: number; message: string },
): MailMessage {
  const c = COPY[locale].contact;
  const from = c.from(message.name, message.email, message.phone);
  const order = message.orderNumber ? c.order(message.orderNumber) : "";
  const body = message.message.split("\n").map((line) => escapeHtml(line)).join("<br>");
  return {
    to,
    subject: c.subject(message.shopName, message.name),
    html: layout(locale, c.subject(message.shopName, message.name), `${p(from)}${order ? p(order) : ""}<blockquote style="${isRightToLeft(locale) ? "border-right:3px solid #ddd;padding-right:12px" : "border-left:3px solid #ddd;padding-left:12px"};margin:0">${body}</blockquote>${p(c.reply)}`),
    text: `${from}\n${order}\n\n${message.message}\n\n${c.reply}`,
  };
}
