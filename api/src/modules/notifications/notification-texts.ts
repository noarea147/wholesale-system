import type { OrderStatus } from "@prisma/client";
import type { Locale } from "../../lib/locale.js";

/**
 * What in-app and push notifications say, per language. French is typed against English: a
 * missing text does not compile. Free text (reasons typed by staff or recorded by dispatch) is
 * passed through as written.
 */
const en = {
  orderAssigned: (number: number, location: string, total: string) => ({ title: `New order #${number}`, body: `${location}: ${total} — please confirm` }),
  orderRerouted: (number: number, from: string, to: string, reason: string) => ({ title: `Order #${number} moved`, body: `${from} → ${to} (${reason})` }),
  orderEscalated: (number: number, reason: string) => ({ title: `Order #${number} needs attention`, body: reason }),
  orderStatus: (shop: string, number: number, status: string) => ({ title: `${shop}: order #${number}`, body: `Your order ${status}` }),
  orderAmended: (shop: string, number: number, reason: string) => ({ title: `${shop}: order #${number} was changed`, body: reason }),
  status: {
    CONFIRMED: "has been confirmed",
    READY_FOR_PICKUP: "is ready for pickup",
    OUT_FOR_DELIVERY: "is on its way",
    COMPLETED: "is complete. Thank you!",
    CANCELLED: "has been cancelled",
  } as Partial<Record<OrderStatus, string>>,
  lowStock: (item: string, location: string, available: number) => ({ title: `Low stock: ${item}`, body: `${location}: ${available} left` }),
  tradeReceived: (company: string) => ({ title: "New trade account application", body: `${company} applied for wholesale prices` }),
  tradeDecided: (shop: string, approved: boolean, note: string | null) => ({
    title: `${shop}: trade account ${approved ? "approved" : "declined"}`,
    body: approved ? "You now see your wholesale prices when signed in." : (note ?? "Your application was declined."),
  }),
};

const fr: typeof en = {
  orderAssigned: (number, location, total) => ({ title: `Nouvelle commande n° ${number}`, body: `${location} : ${total} — à confirmer` }),
  orderRerouted: (number, from, to, reason) => ({ title: `Commande n° ${number} transférée`, body: `${from} → ${to} (${reason})` }),
  orderEscalated: (number, reason) => ({ title: `La commande n° ${number} demande votre attention`, body: reason }),
  orderStatus: (shop, number, status) => ({ title: `${shop} : commande n° ${number}`, body: `Votre commande ${status}` }),
  orderAmended: (shop, number, reason) => ({ title: `${shop} : la commande n° ${number} a été modifiée`, body: reason }),
  status: {
    CONFIRMED: "a été confirmée",
    READY_FOR_PICKUP: "est prête à être retirée",
    OUT_FOR_DELIVERY: "est en route",
    COMPLETED: "est terminée. Merci !",
    CANCELLED: "a été annulée",
  },
  lowStock: (item, location, available) => ({ title: `Stock bas : ${item}`, body: `${location} : il en reste ${available}` }),
  tradeReceived: (company) => ({ title: "Nouvelle demande de compte pro", body: `${company} demande les prix professionnels` }),
  tradeDecided: (shop, approved, note) => ({
    title: `${shop} : compte pro ${approved ? "accepté" : "refusé"}`,
    body: approved ? "Vous voyez désormais vos prix professionnels une fois connecté." : (note ?? "Votre demande a été refusée."),
  }),
};

const ar: typeof en = {
  orderAssigned: (number, location, total) => ({ title: `طلب جديد رقم ${number}`, body: `${location}: ${total} — يرجى التأكيد` }),
  orderRerouted: (number, from, to, reason) => ({ title: `نُقل الطلب رقم ${number}`, body: `${from} ← ${to} (${reason})` }),
  orderEscalated: (number, reason) => ({ title: `الطلب رقم ${number} يحتاج إلى متابعتك`, body: reason }),
  orderStatus: (shop, number, status) => ({ title: `${shop}: الطلب رقم ${number}`, body: `طلبك ${status}` }),
  orderAmended: (shop, number, reason) => ({ title: `${shop}: تم تعديل الطلب رقم ${number}`, body: reason }),
  status: {
    CONFIRMED: "تم تأكيده",
    READY_FOR_PICKUP: "جاهز للاستلام من المتجر",
    OUT_FOR_DELIVERY: "في الطريق إليك",
    COMPLETED: "اكتمل. شكرًا لك!",
    CANCELLED: "تم إلغاؤه",
  },
  lowStock: (item, location, available) => ({ title: `مخزون منخفض: ${item}`, body: `${location}: بقي ${available}` }),
  tradeReceived: (company) => ({ title: "طلب حساب مهني جديد", body: `طلبت ${company} أسعار الجملة` }),
  tradeDecided: (shop, approved, note) => ({
    title: `${shop}: ${approved ? "تمت الموافقة على الحساب المهني" : "رُفض طلب الحساب المهني"}`,
    body: approved ? "أصبحت ترى أسعار الجملة الخاصة بك عند تسجيل الدخول." : (note ?? "رُفض طلبك."),
  }),
};

export const NOTIFICATION_TEXTS: Record<Locale, typeof en> = { en, fr, ar };
