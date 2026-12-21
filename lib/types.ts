export type Profile = {
  id: string;
  email: string | null;
  full_name: string | null;
  phone: string | null;
  /** Adresse et coordonnées (absentes tant que la migration « adresse » n'est pas appliquée ; coordonnées vides en saisie libre). */
  address?: string | null;
  address_lat?: number | null;
  address_lon?: number | null;
  role: "customer" | "admin";
  /** Points de fidélité (absents tant que la migration « coupons et fidélité » n'est pas appliquée). */
  loyalty_points_balance?: number;
  /** Administrateur : dernière ouverture de la cloche (absente tant que la migration « cloche » n'est pas appliquée). */
  notifications_seen_at?: string;
  created_at: string;
};

export type AdminNotification = { id: string; title: string; body: string; url: string; created_at: string };

export type Machine = { id: string; name: string; price_cents: number; stock: number; active: boolean; image: string | null; description?: string | null };
/** `standalone` : se loue sans machine (absent tant que la migration « option seule » n'est pas appliquée). */
export type Option = { id: string; name: string; price_cents: number; stock: number; active: boolean; image: string | null; description?: string | null; standalone?: boolean };

export type Booking = {
  id: string;
  user_id: string;
  kind: "rental" | "service";
  status: "pending" | "confirmed" | "picked_up" | "completed" | "cancelled";
  date: string;
  contact_phone: string;
  machine_id: string | null;
  machine_name: string | null;
  options: { id: string; name: string; price_cents: number }[];
  items: string[];
  address: string | null;
  details: string | null;
  /** Point de retrait d'une location (voir PICKUP_POINTS) ; vide si l'administrateur ne l'a pas précisé. */
  pickup_point?: string | null;
  /** Montant à régler, remise déduite. `subtotal_cents - discount_cents` (champs de remise absents avant la migration « coupons et fidélité »). */
  total_cents: number | null;
  subtotal_cents?: number | null;
  discount_cents?: number;
  coupon_id?: string | null;
  /** Code promo retenu (copie : le client ne peut pas lire les codes). Prestation : la remise n'est calculée qu'au devis. */
  coupon_code?: string | null;
  payment_method: "card" | "cash";
  payment_status: "unpaid" | "paid" | "refunded";
  paid_at: string | null;
  /** Prestation : date à laquelle le client a accepté le devis (vide = devis à accepter). */
  quote_accepted_at: string | null;
  /** Prestation : libellé du devis saisi par l'administrateur (repris sur la page de paiement et la facture). */
  quote_details: string | null;
  /** Prestation : numéro et date d'envoi du devis en cours (voir quoteRef). Vides tant qu'aucun devis n'est envoyé. */
  quote_number: number | null;
  quote_sent_at: string | null;
  picked_up_at: string | null;
  completed_at: string | null;
  hold_expires_at: string | null;
  stripe_session_id: string | null;
  stripe_payment_intent: string | null;
  /** Chemins des photos jointes à une demande de prestation (3 au plus), dans l'espace « prestations ». */
  photos: string[];
  created_at: string;
  /** Calculé par la base (fonction is_late) : à demander avec select("*, is_late"). */
  is_late?: boolean;
};

// Une ligne du calendrier : closed > blocked > out > booked > ok (voir calendar_availability).
export type DayState = "ok" | "booked" | "out" | "blocked" | "closed";
export type CalendarRow = { day: string; machine_id: string; free: number; state: DayState };

export type DayBlock = { date: string; scope: "all" | "machine" | "option"; item_id: string; reason: string | null };

export type StockAlert = {
  id: string;
  user_id: string;
  machine_id: string | null;
  date: string | null;
  created_at: string;
  notified_at: string | null;
};

export type BookingMessage = {
  id: string;
  booking_id: string;
  sender_id: string;
  from_admin: boolean;
  kind: "text" | "quote";
  body: string;
  amount_cents: number | null;
  created_at: string;
};

export type DiscountType = "percent" | "fixed";

/** Code promo. `user_id` rempli = bon personnel (échange de points ou N-ième réservation). Pourcentage entier, ou montant en centimes. */
export type Coupon = {
  id: string;
  code: string;
  description: string | null;
  discount_type: DiscountType;
  discount_value: number;
  min_order_cents: number;
  max_discount_cents: number | null;
  starts_at: string | null;
  expires_at: string | null;
  usage_limit: number | null;
  is_active: boolean;
  user_id: string | null;
  source: "reward" | "nth_booking" | null;
  created_at: string;
};

/** Bon personnel du client encore utilisable (voir my_available_coupons). */
export type AvailableCoupon = {
  out_id: string;
  out_code: string;
  out_description: string | null;
  out_discount_type: DiscountType;
  out_discount_value: number;
  out_min_order_cents: number;
  out_max_discount_cents: number | null;
  out_expires_at: string | null;
};

export type LoyaltyReward = { id: string; name: string; points_cost: number; discount_type: DiscountType; discount_value: number; is_active: boolean };

export type LoyaltySettings = { points_per_euro: number; discount_every: number; discount_percent: number };

export type LedgerEntry = {
  id: string;
  type: "earn" | "redeem" | "refund" | "adjustment";
  points: number;
  balance_after: number;
  description: string;
  created_at: string;
};
