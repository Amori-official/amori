"use server";

// 관리자 페이지 전용 서버 액션.
//
// 보안: 모든 쓰기는 Supabase RLS의 admin 정책(is_admin())으로 DB 레벨에서 강제되지만,
// 서버 액션에서도 requireAdmin()으로 한 번 더 확인한다(방어적). is_admin()은
// profiles.role='admin' 기준의 SECURITY DEFINER 함수.

import { createServerSideClient } from "@/lib/supabase-server";
import { isSupabaseConfigured, logSupabaseError } from "@/lib/supabase-config";
import { revalidatePath } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { SiteSettings } from "@/lib/site";
import { toAttribution, attributionLabel, type Attribution } from "@/lib/attribution";

export interface AdminProductVariant {
  id: string;
  colorName: string | null;
  optionName: string | null;
  isActive: boolean;
  stock: number | null;
}

export interface AdminProduct {
  id: string;
  slug: string;
  name: string;
  nameKo: string | null;
  category: string | null;
  price: number;
  salePercent: number | null;
  alwaysOnSale: boolean;
  stock: number;
  isPublished: boolean;
  isComingSoon: boolean;
  saleStatus: string;
  variants: AdminProductVariant[];
}

export interface AdminOrderItem {
  productName: string;
  quantity: number;
  price: number;
}

export interface AdminOrder {
  id: string;
  orderNumber: string;
  buyerName: string | null;
  recipientName: string | null;
  totalAmount: number;
  orderStatus: string;
  paymentStatus: string;
  fulfillmentStatus: string;
  returnStatus: string | null;
  createdAt: string;
  items: AdminOrderItem[];
  /** 유입 경로(UTM 등) — orders.attribution */
  attribution: Attribution | null;
  /** 고객 배송 요청사항(메모) — orders.shipping_request */
  shippingRequest: string | null;
  /** 취소 주체: 'admin'(판매자) | 'customer'(구매자) | 'system'(자동) | null */
  cancelledBy: string | null;
  /** 취소 사유 라벨 — orders.cancel_reason */
  cancelReason: string | null;
}

/** 현재 세션이 관리자인지 (레이아웃 가드용 — throw 없이 boolean 반환). */
export async function isCurrentUserAdmin(): Promise<boolean> {
  if (!isSupabaseConfigured()) return false;
  try {
    const supabase = createServerSideClient();
    const { data, error } = await supabase.rpc("is_admin");
    if (error) return false;
    return data === true;
  } catch {
    return false;
  }
}

/** 관리자 아니면 throw. 모든 쓰기 액션 앞에서 호출한다. */
async function requireAdmin(supabase: SupabaseClient): Promise<void> {
  const { data, error } = await supabase.rpc("is_admin");
  if (error || data !== true) {
    throw new Error("관리자 권한이 필요합니다.");
  }
}

// ── 대시보드 (Phase 1) ──────────────────────────────────
export interface DashboardStats {
  totalSales: number;
  todaySales: number;
  totalOrders: number;
  todayOrders: number;
  unfulfilledCount: number;
  memberCount: number;
  todayMemberCount: number;
  publishedCount: number;
  unpublishedCount: number;
  recentOrders: {
    id: string;
    orderNumber: string;
    buyerName: string;
    totalAmount: number;
    paymentStatus: string;
    fulfillmentStatus: string;
    createdAt: string;
  }[];
}

// KST(UTC+9) 기준 "오늘 0시"의 UTC ISO 문자열.
function kstTodayStartISO(): string {
  const now = new Date();
  const kst = new Date(now.getTime() + 9 * 3600 * 1000);
  const startUtcMs = Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), kst.getUTCDate()) - 9 * 3600 * 1000;
  return new Date(startUtcMs).toISOString();
}

export async function getDashboardStats(): Promise<DashboardStats> {
  const empty: DashboardStats = {
    totalSales: 0,
    todaySales: 0,
    totalOrders: 0,
    todayOrders: 0,
    unfulfilledCount: 0,
    memberCount: 0,
    todayMemberCount: 0,
    publishedCount: 0,
    unpublishedCount: 0,
    recentOrders: [],
  };
  if (!isSupabaseConfigured()) return empty;
  try {
    const supabase = createServerSideClient();
    await requireAdmin(supabase);
    const todayStart = kstTodayStartISO();

    // 매출(결제완료 주문의 total_amount 합) — 소규모 카탈로그 가정, JS 합산
    const { data: paid } = await supabase
      .from("orders")
      .select("total_amount, created_at")
      .eq("payment_status", "paid");
    const paidRows = paid ?? [];
    const totalSales = paidRows.reduce((s, o) => s + Number(o.total_amount ?? 0), 0);
    // 문자열 비교는 타임존 표기(+00:00 vs Z) 차이로 자정 경계에서 어긋날 수 있어 Date로 비교한다.
    const todayStartMs = new Date(todayStart).getTime();
    const todaySales = paidRows
      .filter((o) => new Date(String(o.created_at)).getTime() >= todayStartMs)
      .reduce((s, o) => s + Number(o.total_amount ?? 0), 0);

    const head = { count: "exact" as const, head: true };
    const [
      totalOrdersRes,
      todayOrdersRes,
      unfulfilledRes,
      memberRes,
      todayMemberRes,
      publishedRes,
      unpublishedRes,
    ] = await Promise.all([
      supabase.from("orders").select("*", head),
      supabase.from("orders").select("*", head).gte("created_at", todayStart),
      supabase.from("orders").select("*", head).eq("payment_status", "paid").eq("fulfillment_status", "unfulfilled"),
      supabase.from("profiles").select("*", head),
      supabase.from("profiles").select("*", head).gte("created_at", todayStart),
      supabase.from("products").select("*", head).eq("is_published", true),
      supabase.from("products").select("*", head).eq("is_published", false),
    ]);
    const totalOrders = totalOrdersRes.count ?? 0;
    const todayOrders = todayOrdersRes.count ?? 0;
    const unfulfilledCount = unfulfilledRes.count ?? 0;
    const memberCount = memberRes.count ?? 0;
    const todayMemberCount = todayMemberRes.count ?? 0;
    const publishedCount = publishedRes.count ?? 0;
    const unpublishedCount = unpublishedRes.count ?? 0;

    const { data: recent } = await supabase
      .from("orders")
      .select("id, order_number, buyer_name, total_amount, payment_status, fulfillment_status, created_at")
      .order("created_at", { ascending: false })
      .limit(5);

    return {
      totalSales,
      todaySales,
      totalOrders,
      todayOrders,
      unfulfilledCount,
      memberCount,
      todayMemberCount,
      publishedCount,
      unpublishedCount,
      recentOrders: (recent ?? []).map((o) => ({
        id: String(o.id),
        orderNumber: String(o.order_number ?? o.id),
        buyerName: String(o.buyer_name ?? "-"),
        totalAmount: Number(o.total_amount ?? 0),
        paymentStatus: String(o.payment_status ?? "ready"),
        fulfillmentStatus: String(o.fulfillment_status ?? "unfulfilled"),
        createdAt: String(o.created_at),
      })),
    };
  } catch {
    return empty;
  }
}

// ── 상품 ────────────────────────────────────────────────
export async function getAdminProducts(): Promise<AdminProduct[]> {
  if (!isSupabaseConfigured()) return [];
  try {
    const supabase = createServerSideClient();
    await requireAdmin(supabase);

    const { data, error } = await supabase
      .from("products")
      .select(
        "id, slug, name, name_ko, category, price, sale_percent, always_on_sale, stock, is_published, is_coming_soon, sale_status, product_variants(id, color_name, option_name, is_active, display_order, stock)"
      )
      .order("created_at", { ascending: true });

    if (error || !data) {
      logSupabaseError("getAdminProducts", error);
      return [];
    }

    return data.map((p) => ({
      id: String(p.id),
      slug: String(p.slug),
      name: String(p.name),
      nameKo: (p.name_ko as string | null) ?? null,
      category: (p.category as string | null) ?? null,
      price: Number(p.price),
      salePercent: p.sale_percent != null ? Number(p.sale_percent) : null,
      alwaysOnSale: Boolean(p.always_on_sale),
      stock: Number(p.stock ?? 0),
      isPublished: Boolean(p.is_published),
      isComingSoon: Boolean(p.is_coming_soon),
      saleStatus: String(p.sale_status ?? "active"),
      variants: (Array.isArray(p.product_variants) ? p.product_variants : [])
        .slice()
        .sort(
          (a: Record<string, unknown>, b: Record<string, unknown>) =>
            Number(a.display_order ?? 0) - Number(b.display_order ?? 0)
        )
        .map((v: Record<string, unknown>) => ({
          id: String(v.id),
          colorName: (v.color_name as string | null) ?? null,
          optionName: (v.option_name as string | null) ?? null,
          isActive: Boolean(v.is_active),
          stock: v.stock == null ? null : Number(v.stock),
        })),
    }));
  } catch {
    return [];
  }
}

export async function setProductPublished(
  productId: string,
  isPublished: boolean
): Promise<{ error?: string }> {
  try {
    const supabase = createServerSideClient();
    await requireAdmin(supabase);
    const { error } = await supabase
      .from("products")
      .update({ is_published: isPublished })
      .eq("id", productId);
    if (error) {
      logSupabaseError("setProductPublished", error);
      return { error: "상태 변경에 실패했습니다." };
    }
    revalidatePath("/admin/products");
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : "오류가 발생했습니다." };
  }
}

// 출시예정(coming soon) 토글. 켜면 목록엔 노출되지만 상세 열람·구매는 막힌다.
export async function setProductComingSoon(
  productId: string,
  isComingSoon: boolean
): Promise<{ error?: string }> {
  try {
    const supabase = createServerSideClient();
    await requireAdmin(supabase);
    const { error } = await supabase
      .from("products")
      .update({ is_coming_soon: isComingSoon })
      .eq("id", productId);
    if (error) {
      logSupabaseError("setProductComingSoon", error);
      return { error: "상태 변경에 실패했습니다." };
    }
    revalidatePath("/admin/products");
    revalidatePath("/shop");
    revalidatePath("/");
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : "오류가 발생했습니다." };
  }
}

export async function setVariantActive(
  variantId: string,
  isActive: boolean
): Promise<{ error?: string }> {
  try {
    const supabase = createServerSideClient();
    await requireAdmin(supabase);
    const { error } = await supabase
      .from("product_variants")
      .update({ is_active: isActive })
      .eq("id", variantId);
    if (error) {
      logSupabaseError("setVariantActive", error);
      return { error: "옵션 상태 변경에 실패했습니다." };
    }
    revalidatePath("/admin/products");
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : "오류가 발생했습니다." };
  }
}

// 재고 수정(품절 표시는 stock=0 기준). 음수 방지.
export async function setProductStock(
  productId: string,
  stock: number
): Promise<{ error?: string }> {
  try {
    if (!Number.isInteger(stock) || stock < 0 || stock > 1000000) {
      return { error: "재고 수량이 올바르지 않습니다." };
    }
    const supabase = createServerSideClient();
    await requireAdmin(supabase);
    const { error } = await supabase.from("products").update({ stock }).eq("id", productId);
    if (error) {
      logSupabaseError("setProductStock", error);
      return { error: "재고 변경에 실패했습니다." };
    }
    revalidatePath("/admin/products");
    revalidatePath("/shop");
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : "오류가 발생했습니다." };
  }
}

// 상품별 세일 할인율(%) 설정. null/0이면 세일 제외. 할인율은 각 옵션 가격에 적용된다.
export async function setProductSalePercent(
  productId: string,
  salePercent: number | null
): Promise<{ error?: string }> {
  try {
    if (salePercent !== null && (!Number.isInteger(salePercent) || salePercent < 0 || salePercent > 100)) {
      return { error: "할인율은 0~100 사이로 입력해주세요." };
    }
    const supabase = createServerSideClient();
    await requireAdmin(supabase);
    const value = salePercent && salePercent > 0 ? salePercent : null;
    const { error } = await supabase.from("products").update({ sale_percent: value }).eq("id", productId);
    if (error) {
      logSupabaseError("setProductSalePercent", error);
      return { error: "세일 할인율 변경에 실패했습니다." };
    }
    revalidatePath("/admin/products");
    revalidatePath("/shop");
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : "오류가 발생했습니다." };
  }
}

// 상품별 '상시 세일' on/off. true면 전역 세일 토글과 무관하게 sale_percent가 상시 적용된다.
// (전역 세일과 달리 쿠폰은 계속 사용 가능 — 067 참고). 할인율(sale_percent)이 없으면 켜도 효과 없음.
export async function setProductAlwaysOnSale(
  productId: string,
  alwaysOnSale: boolean
): Promise<{ error?: string }> {
  try {
    const supabase = createServerSideClient();
    await requireAdmin(supabase);
    const { error } = await supabase
      .from("products")
      .update({ always_on_sale: alwaysOnSale })
      .eq("id", productId);
    if (error) {
      logSupabaseError("setProductAlwaysOnSale", error);
      return { error: "상시 세일 설정 변경에 실패했습니다." };
    }
    revalidatePath("/admin/products");
    revalidatePath("/shop");
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : "오류가 발생했습니다." };
  }
}

// 카테고리 수정. 빈 값이면 null(미분류)로 저장.
export async function setProductCategory(
  productId: string,
  category: string
): Promise<{ error?: string }> {
  try {
    const value = category.trim();
    if (value.length > 50) return { error: "카테고리명이 너무 깁니다." };
    const supabase = createServerSideClient();
    await requireAdmin(supabase);
    const { error } = await supabase
      .from("products")
      .update({ category: value || null })
      .eq("id", productId);
    if (error) {
      logSupabaseError("setProductCategory", error);
      return { error: "카테고리 변경에 실패했습니다." };
    }
    revalidatePath("/admin/products");
    revalidatePath("/shop");
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : "오류가 발생했습니다." };
  }
}

// 상품 삭제. 이미지/옵션/리뷰/위시는 CASCADE로 함께 삭제되고,
// 주문 항목(order_items)은 product_id/variant_id가 SET NULL 되어 주문 이력은 보존된다.
export async function deleteProduct(productId: string): Promise<{ error?: string }> {
  try {
    const supabase = createServerSideClient();
    await requireAdmin(supabase);
    const { error } = await supabase.from("products").delete().eq("id", productId);
    if (error) {
      logSupabaseError("deleteProduct", error);
      return { error: "상품 삭제에 실패했습니다. 잠시 후 다시 시도해주세요." };
    }
    revalidatePath("/admin/products");
    revalidatePath("/shop");
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : "오류가 발생했습니다." };
  }
}

// ── 주문 ────────────────────────────────────────────────
const ORDERS_PAGE_SIZE = 50;

export interface AdminOrdersResult {
  orders: AdminOrder[];
  total: number;
  page: number;
  pageSize: number;
}

// 배송중 주문의 실제 배송완료 여부를 택배사 API(스마트택배)로 조회해 자동 전환한다.
// SWEETTRACKER_API_KEY가 없으면 아무 것도 하지 않는다. 지연 방지를 위해 한 번에 소수만 처리.
// ids를 주면 그 주문들만(상세 화면용), 없으면 오래된 배송중 순으로 최대 10건(목록용).
async function syncShippedDelivery(supabase: SupabaseClient, ids?: string[]): Promise<void> {
  if (!process.env.SWEETTRACKER_API_KEY) return;
  try {
    let q = supabase
      .from("orders")
      .select("id, courier, tracking_number")
      .eq("fulfillment_status", "shipped")
      .not("tracking_number", "is", null);
    if (ids && ids.length > 0) q = q.in("id", ids);
    else q = q.order("created_at", { ascending: true }).limit(10);
    const { data } = await q;
    if (!data || data.length === 0) return;

    const { isDelivered } = await import("@/lib/sweettracker");
    await Promise.all(
      data.map(async (o) => {
        const delivered = await isDelivered(
          o.courier ? String(o.courier) : "",
          o.tracking_number ? String(o.tracking_number) : ""
        );
        if (delivered === true) {
          // delivered_at은 042 트리거가 자동 기록 → 7일 후 자동 '완료'로 이어짐.
          await supabase.from("orders").update({ fulfillment_status: "delivered" }).eq("id", o.id);
        }
      })
    );
  } catch {
    /* 조회 실패는 무시(수동 전환은 그대로 가능) */
  }
}

export async function getAdminOrders(filters?: {
  fulfillment?: string;
  payment?: string;
  q?: string;
  page?: number;
}): Promise<AdminOrdersResult> {
  const page = Math.max(1, filters?.page ?? 1);
  const pageSize = ORDERS_PAGE_SIZE;
  const empty: AdminOrdersResult = { orders: [], total: 0, page, pageSize };
  if (!isSupabaseConfigured()) return empty;
  try {
    const supabase = createServerSideClient();
    await requireAdmin(supabase);

    // 조회 전 일괄 점검(실패해도 목록 조회는 계속 진행):
    //  · 환불 기간(배송완료 +7일) 지난 주문 → 자동 '완료'
    //  · 30분 넘게 방치된 미결제(pending) 주문 → 자동 해제(쿠폰·포인트 복원 + 결제대기 더미 정리)
    //  · 배송중 주문의 실제 배송완료를 택배사 API로 조회해 자동 전환
    await syncShippedDelivery(supabase);
    try {
      await supabase.rpc("auto_complete_orders");
    } catch {}
    try {
      await supabase.rpc("release_all_stale_pending_orders", { p_minutes: 30 });
    } catch {}

    let query = supabase
      .from("orders")
      .select(
        "id, order_number, buyer_name, recipient_name, total_amount, order_status, payment_status, fulfillment_status, return_status, created_at, attribution, shipping_request, cancelled_by, cancel_reason, order_items(product_name, quantity, price)",
        { count: "exact" }
      );

    if (filters?.fulfillment && FULFILLMENT_VALUES.includes(filters.fulfillment)) {
      query = query.eq("fulfillment_status", filters.fulfillment);
    }
    // 결제 필터.
    // 기본(전체/특정 상태)은 "한 번이라도 결제된 주문"(paid_at 있음)만 보여준다 —
    // 결제만 시도하고 나간 미결제 주문(결제대기·미결제취소)은 목록을 지저분하게 만들어 숨긴다.
    // 실제 결제 후 취소/환불은 paid_at이 남아 있어 그대로 보인다.
    // "미결제 이탈"(unpaid) 필터를 고르면 반대로 그 미결제 주문만 보여준다.
    if (filters?.payment === "unpaid") {
      query = query.is("paid_at", null);
    } else {
      query = query.not("paid_at", "is", null);
      if (filters?.payment && PAYMENT_FILTER_VALUES.includes(filters.payment)) {
        query = query.eq("payment_status", filters.payment);
      }
    }
    const q = filters?.q?.trim();
    if (q) {
      // 주문번호·주문자·받는분·연락처·이메일 부분 검색 (특수문자는 제거해 or 필터 안전하게)
      const safe = q.replace(/[%,()]/g, "");
      query = query.or(
        `order_number.ilike.%${safe}%,buyer_name.ilike.%${safe}%,recipient_name.ilike.%${safe}%,buyer_phone.ilike.%${safe}%,recipient_phone.ilike.%${safe}%,buyer_email.ilike.%${safe}%`
      );
    }

    const from = (page - 1) * pageSize;
    const { data, error, count } = await query
      .order("created_at", { ascending: false })
      .range(from, from + pageSize - 1);

    if (error || !data) {
      logSupabaseError("getAdminOrders", error);
      return empty;
    }

    return {
      page,
      pageSize,
      total: count ?? data.length,
      orders: data.map((o) => ({
        id: String(o.id),
        orderNumber: String(o.order_number ?? o.id),
        buyerName: (o.buyer_name as string | null) ?? null,
        recipientName: (o.recipient_name as string | null) ?? null,
        totalAmount: Number(o.total_amount),
        orderStatus: String(o.order_status ?? "pending"),
        paymentStatus: String(o.payment_status ?? "ready"),
        fulfillmentStatus: String(o.fulfillment_status ?? "unfulfilled"),
        returnStatus: o.return_status ? String(o.return_status) : null,
        createdAt: String(o.created_at),
        attribution: toAttribution(o.attribution),
        shippingRequest: o.shipping_request ? String(o.shipping_request) : null,
        cancelledBy: o.cancelled_by ? String(o.cancelled_by) : null,
        cancelReason: o.cancel_reason ? String(o.cancel_reason) : null,
        items: (Array.isArray(o.order_items) ? o.order_items : []).map(
          (i: Record<string, unknown>) => ({
            productName: String(i.product_name ?? ""),
            quantity: Number(i.quantity ?? 0),
            price: Number(i.price ?? 0),
          })
        ),
      })),
    };
  } catch {
    return empty;
  }
}

const FULFILLMENT_VALUES = ["unfulfilled", "preparing", "shipped", "delivered", "returned"];
const ORDER_STATUS_VALUES = ["pending", "confirmed", "cancelled", "completed"];
const PAYMENT_FILTER_VALUES = ["ready", "pending", "paid", "failed", "cancelled", "refunded", "partially_refunded"];

export async function updateOrderStatus(
  orderId: string,
  patch: { fulfillmentStatus?: string; orderStatus?: string }
): Promise<{ error?: string }> {
  try {
    const supabase = createServerSideClient();
    await requireAdmin(supabase);

    const update: Record<string, string> = {};
    if (patch.fulfillmentStatus !== undefined) {
      if (!FULFILLMENT_VALUES.includes(patch.fulfillmentStatus)) {
        return { error: "잘못된 배송 상태입니다." };
      }
      update.fulfillment_status = patch.fulfillmentStatus;
    }
    if (patch.orderStatus !== undefined) {
      if (!ORDER_STATUS_VALUES.includes(patch.orderStatus)) {
        return { error: "잘못된 주문 상태입니다." };
      }
      // 취소는 쿠폰 복원이 필요하므로 반드시 cancelOrder()를 거치게 한다(정합성 일원화).
      if (patch.orderStatus === "cancelled") {
        return { error: "주문 취소는 '주문 취소' 기능을 사용해 주세요." };
      }
      update.order_status = patch.orderStatus;
    }
    if (Object.keys(update).length === 0) return {};

    const { error } = await supabase.from("orders").update(update).eq("id", orderId);
    if (error) {
      logSupabaseError("updateOrderStatus", error);
      return { error: "주문 상태 변경에 실패했습니다." };
    }
    revalidatePath("/admin/orders");
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : "오류가 발생했습니다." };
  }
}

// ── 주문 상세 · 송장 · 취소 (P1-B) ──────────────────────
export interface AdminOrderDetail {
  id: string;
  orderNumber: string;
  createdAt: string;
  buyerName: string;
  buyerEmail: string;
  buyerPhone: string;
  recipientName: string;
  recipientPhone: string;
  postalCode: string;
  addressLine1: string;
  addressLine2: string;
  shippingRequest: string;
  subtotalAmount: number;
  discountAmount: number;
  shippingFee: number;
  totalAmount: number;
  orderStatus: string;
  paymentStatus: string;
  fulfillmentStatus: string;
  courier: string;
  trackingNumber: string;
  couponName: string | null;
  returnStatus: string | null;
  returnReason: string;
  returnRequestedAt: string;
  cancelledBy: string | null;
  cancelReason: string;
  attribution: Attribution | null;
  // 부분 취소용 금액 컨텍스트.
  pointsUsed: number;
  refundedAmount: number;
  pointsRefunded: number;
  shippingReclaimed: boolean;
  freeShippingThreshold: number;
  shippingBaseFee: number;
  items: {
    id: string;
    productName: string;
    variantLabel: string;
    quantity: number;
    price: number;
    /** 이미 취소된 수량(부분취소 누적) */
    cancelledQuantity: number;
  }[];
}

// 배송 자동조회 진단 — 관리자가 특정 주문의 택배 자동전환이 왜 안 되는지 눈으로 확인.
export async function adminDiagnoseTracking(orderId: string): Promise<{ message?: string; error?: string }> {
  try {
    const supabase = createServerSideClient();
    await requireAdmin(supabase);
    const { data } = await supabase
      .from("orders")
      .select("courier, tracking_number, fulfillment_status")
      .eq("id", orderId)
      .maybeSingle();
    if (!data) return { error: "주문을 찾을 수 없습니다." };

    const { diagnoseTracking } = await import("@/lib/sweettracker");
    const d = await diagnoseTracking(
      data.courier ? String(data.courier) : "",
      data.tracking_number ? String(data.tracking_number) : ""
    );

    if (!d.keySet) return { message: "⚠️ 스마트택배 API 키가 설정되지 않았어요.\nVercel 환경변수 SWEETTRACKER_API_KEY를 확인해주세요." };
    if (!d.carrierCode) return { message: `⚠️ ${d.error ?? "지원하지 않는 택배사예요."}\n(자동조회: CJ·우체국·한진·롯데·로젠)` };
    if (!d.invoice) return { message: "⚠️ 운송장 번호가 없어요. 송장을 먼저 입력해주세요." };
    if (d.error) return { message: `⚠️ 조회 오류: ${d.error}` };

    if (d.apiStatus === false) {
      return {
        message:
          `⚠️ 스마트택배 응답: ${d.msg ?? "키/운송장 오류"}\n` +
          `현재 적용된 키: ${d.keyPreview ?? "(없음)"}\n` +
          `→ 이용권번호(216-2201 등)가 아니라 'API KEY'(긴 문자열)여야 해요. 값을 다시 확인해주세요.`,
      };
    }
    if (d.delivered) {
      return { message: `✅ 택배사 '배송완료' 확인! (completeYN=${d.completeYN ?? "-"}, level=${d.level ?? "-"})\n주문관리를 새로고침하면 자동으로 '배송완료'로 바뀝니다.` };
    }
    return { message: `아직 '배송중'이에요. 택배사가 배송완료를 찍으면 자동 전환됩니다.\n(현재 진행단계 level=${d.level ?? "-"}, completeYN=${d.completeYN ?? "N"})` };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "오류가 발생했습니다." };
  }
}

export async function getAdminOrderDetail(id: string): Promise<AdminOrderDetail | null> {
  if (!isSupabaseConfigured()) return null;
  try {
    const supabase = createServerSideClient();
    await requireAdmin(supabase);
    // 이 주문이 배송중이면 택배사 API로 실제 배송완료를 조회해 자동 전환(조회 전 1건만).
    await syncShippedDelivery(supabase, [id]);
    const { data, error } = await supabase
      .from("orders")
      .select("*, order_items(id, product_name, variant_label, quantity, price, variant_id, cancelled_quantity)")
      .eq("id", id)
      .single();
    if (error || !data) {
      logSupabaseError("getAdminOrderDetail", error);
      return null;
    }
    const d = data as Record<string, unknown>;

    // 사용된 쿠폰 이름(있으면)
    let couponName: string | null = null;
    const { data: uc } = await supabase
      .from("user_coupons")
      .select("coupons(name)")
      .eq("used_order_id", id)
      .maybeSingle();
    if (uc) {
      const raw = (uc as { coupons?: unknown }).coupons as unknown;
      const c = (Array.isArray(raw) ? raw[0] : raw) as { name?: string } | undefined;
      couponName = c?.name ?? null;
    }

    // 배송비 정책(부분취소 환불 계산용).
    const { data: settings } = await supabase
      .from("site_settings")
      .select("free_shipping_threshold, shipping_base_fee")
      .eq("id", "default")
      .maybeSingle();

    return {
      id: s(d.id),
      orderNumber: s(d.order_number),
      createdAt: s(d.created_at),
      buyerName: s(d.buyer_name),
      buyerEmail: s(d.buyer_email),
      buyerPhone: s(d.buyer_phone),
      recipientName: s(d.recipient_name),
      recipientPhone: s(d.recipient_phone),
      postalCode: s(d.postal_code),
      addressLine1: s(d.address_line1),
      addressLine2: s(d.address_line2),
      shippingRequest: s(d.shipping_request),
      subtotalAmount: Number(d.subtotal_amount ?? 0),
      discountAmount: Number(d.discount_amount ?? 0),
      shippingFee: Number(d.shipping_fee ?? 0),
      totalAmount: Number(d.total_amount ?? 0),
      orderStatus: s(d.order_status) || "pending",
      paymentStatus: s(d.payment_status) || "ready",
      fulfillmentStatus: s(d.fulfillment_status) || "unfulfilled",
      courier: s(d.courier),
      trackingNumber: s(d.tracking_number),
      couponName,
      returnStatus: d.return_status ? s(d.return_status) : null,
      returnReason: s(d.return_reason),
      returnRequestedAt: s(d.return_requested_at),
      cancelledBy: d.cancelled_by ? s(d.cancelled_by) : null,
      cancelReason: s(d.cancel_reason),
      attribution: toAttribution(d.attribution),
      pointsUsed: Number(d.points_used ?? 0),
      refundedAmount: Number(d.refunded_amount ?? 0),
      pointsRefunded: Number(d.points_refunded ?? 0),
      shippingReclaimed: Boolean(d.shipping_reclaimed),
      freeShippingThreshold: Number(settings?.free_shipping_threshold ?? 50000),
      shippingBaseFee: Number(settings?.shipping_base_fee ?? 3000),
      items: (Array.isArray(d.order_items) ? (d.order_items as Record<string, unknown>[]) : []).map((i) => ({
        id: s(i.id),
        productName: s(i.product_name),
        variantLabel: s(i.variant_label),
        quantity: Number(i.quantity ?? 0),
        price: Number(i.price ?? 0),
        cancelledQuantity: Number(i.cancelled_quantity ?? 0),
      })),
    };
  } catch {
    return null;
  }
}

export async function setOrderTracking(
  id: string,
  courier: string,
  trackingNumber: string
): Promise<{ error?: string }> {
  try {
    const supabase = createServerSideClient();
    await requireAdmin(supabase);
    const update: Record<string, string | null> = {
      courier: courier.trim() || null,
      tracking_number: trackingNumber.trim() || null,
    };
    // 송장 입력 시 배송중으로 자동 전환(아직 미처리/준비 상태였다면)
    const hasTracking = !!courier.trim() && !!trackingNumber.trim();
    const { data: cur } = await supabase.from("orders").select("fulfillment_status").eq("id", id).single();
    if (hasTracking && cur && ["unfulfilled", "preparing"].includes(String(cur.fulfillment_status))) {
      update.fulfillment_status = "shipped";
    }
    const { error } = await supabase.from("orders").update(update).eq("id", id);
    if (error) {
      logSupabaseError("setOrderTracking", error);
      return { error: "송장 저장에 실패했습니다." };
    }
    revalidatePath("/admin/orders");
    revalidatePath(`/admin/orders/${id}`);
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : "오류가 발생했습니다." };
  }
}

// 단건 취소 핵심 로직(권한 확인·revalidate 제외) — 단건/일괄 취소가 공유한다.
// 결제 완료 건은 토스 환불을 선 처리한 뒤 상태 취소(환불 실패 시 취소하지 않아
// '취소됐는데 환불 안 됨' 정합성 깨짐을 방지). 미결제 건은 상태 취소만. + 쿠폰 복원.
async function cancelOrderCore(
  supabase: SupabaseClient,
  id: string
): Promise<{ error?: string }> {
  const { data: cur } = await supabase
    .from("orders")
    .select("order_status, payment_status")
    .eq("id", id)
    .single();
  if (!cur) return { error: "주문을 찾을 수 없습니다." };
  // 이미 취소된 주문은 재취소하지 않는다(쿠폰 이중 복원 방지).
  if (cur.order_status === "cancelled") {
    return { error: "이미 취소된 주문입니다." };
  }

  // 결제 완료 건(부분환불 포함)은 토스 환불을 선 처리한다. 성공해야 상태를 취소로 바꾼다.
  // 부분환불된 주문은 토스에 '잔액'만 남아 있고, cancelAmount 없이 호출하면 잔액 전액이 환불된다.
  let nextPaymentStatus = "cancelled";
  if (cur.payment_status === "paid" || cur.payment_status === "partially_refunded") {
    const { data: pay } = await supabase
      .from("payments")
      .select("payment_key")
      .eq("order_id", id)
      .not("payment_key", "is", null)
      .maybeSingle();
    if (!pay?.payment_key) {
      return { error: "결제키를 찾을 수 없어 환불할 수 없습니다. 고객센터 확인이 필요합니다." };
    }
    try {
      const { cancelTossPayment } = await import("@/lib/toss");
      await cancelTossPayment(String(pay.payment_key), "관리자 주문 취소");
    } catch (e) {
      return { error: e instanceof Error ? e.message : "환불 처리에 실패했습니다." };
    }
    nextPaymentStatus = "refunded";
  }

  const { error } = await supabase
    .from("orders")
    .update({
      order_status: "cancelled",
      payment_status: nextPaymentStatus,
      cancelled_by: "admin",
      cancel_reason: "관리자 취소",
    })
    .eq("id", id);
  if (error) {
    logSupabaseError("cancelOrder", error);
    return { error: "주문 취소에 실패했습니다." };
  }

  // 사용된 쿠폰 복원(있으면 다시 사용 가능하도록).
  await supabase
    .from("user_coupons")
    .update({ status: "active", used_at: null, used_order_id: null })
    .eq("used_order_id", id);

  // 사용된 포인트 복원(이중 복원 방지는 RPC 내부에서 처리).
  await supabase.rpc("restore_order_points", { p_order_id: id });

  return {};
}

export async function cancelOrder(id: string): Promise<{ error?: string }> {
  try {
    const supabase = createServerSideClient();
    await requireAdmin(supabase);

    const res = await cancelOrderCore(supabase, id);
    if (res.error) return res;

    revalidatePath("/admin/orders");
    revalidatePath(`/admin/orders/${id}`);
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : "오류가 발생했습니다." };
  }
}

export interface BulkCancelResult {
  cancelled: number;
  failed: { id: string; error: string }[];
  error?: string;
}

// 여러 주문을 한 번에 취소한다(관리자 선택/일괄 취소). 각 건은 단건 취소와
// 동일하게 상태 취소 + 쿠폰 복원으로 처리되며, 일부 실패해도 나머지는 계속 진행한다.
export async function bulkCancelOrders(ids: string[]): Promise<BulkCancelResult> {
  try {
    const supabase = createServerSideClient();
    await requireAdmin(supabase);

    const unique = Array.from(new Set(ids.filter((v) => typeof v === "string" && v)));
    if (unique.length === 0) return { cancelled: 0, failed: [], error: "선택된 주문이 없습니다." };
    if (unique.length > 100) return { cancelled: 0, failed: [], error: "한 번에 최대 100건까지 취소할 수 있습니다." };

    let cancelled = 0;
    const failed: { id: string; error: string }[] = [];
    // 결제/쿠폰 정합성을 위해 순차 처리한다.
    for (const id of unique) {
      const res = await cancelOrderCore(supabase, id);
      if (res.error) failed.push({ id, error: res.error });
      else cancelled++;
    }

    revalidatePath("/admin/orders");
    return { cancelled, failed };
  } catch (e) {
    return { cancelled: 0, failed: [], error: e instanceof Error ? e.message : "오류가 발생했습니다." };
  }
}

// ── 부분 취소 (관리자 전용) ──────────────────────────────
// 주문의 일부 상품만 취소 + 비례 환불. 현금은 토스 부분환불, 포인트는 반환, 쿠폰은 유지.
// 배송 전(미결제 아님·결제됨/부분환불·미발송)인 주문만 허용하고, 최소 1개 활성 상품은 남겨야 한다.
export interface PartialCancelLine {
  itemId: string;
  qty: number;
}
export interface PartialCancelResult {
  error?: string;
  cardRefund?: number;
  pointsReturn?: number;
  shippingReclaim?: number;
}

export async function partialCancelOrder(
  orderId: string,
  lines: PartialCancelLine[]
): Promise<PartialCancelResult> {
  try {
    const supabase = createServerSideClient();
    await requireAdmin(supabase);

    const cleanLines = (Array.isArray(lines) ? lines : [])
      .map((l) => ({ itemId: String(l.itemId), qty: Math.floor(Number(l.qty) || 0) }))
      .filter((l) => l.itemId && l.qty > 0);
    if (cleanLines.length === 0) return { error: "취소할 상품을 선택해주세요." };

    // 주문 + 상품 로드.
    const { data: order, error: oErr } = await supabase
      .from("orders")
      .select(
        "order_status, payment_status, fulfillment_status, subtotal_amount, discount_amount, points_used, points_refunded, shipping_fee, shipping_reclaimed, order_items(id, price, quantity, cancelled_quantity, variant_id)"
      )
      .eq("id", orderId)
      .single();
    if (oErr || !order) return { error: "주문을 찾을 수 없습니다." };

    if (order.order_status === "cancelled") return { error: "이미 취소된 주문입니다." };
    if (order.payment_status !== "paid" && order.payment_status !== "partially_refunded") {
      return { error: "결제 완료(또는 부분환불) 주문만 부분취소할 수 있습니다." };
    }
    const ful = String(order.fulfillment_status ?? "unfulfilled");
    if (ful !== "unfulfilled" && ful !== "preparing") {
      return { error: "이미 배송이 시작된 주문입니다. 반품 절차를 이용해주세요." };
    }

    const items = (Array.isArray(order.order_items) ? order.order_items : []).map((i) => ({
      id: String(i.id),
      price: Number(i.price ?? 0),
      quantity: Number(i.quantity ?? 0),
      cancelledQuantity: Number(i.cancelled_quantity ?? 0),
      variantId: i.variant_id ? String(i.variant_id) : null,
    }));

    // 배송비 정책(무료배송 기준·기본 배송비).
    const { data: settings } = await supabase
      .from("site_settings")
      .select("free_shipping_threshold, shipping_base_fee")
      .eq("id", "default")
      .maybeSingle();

    const { computePartialRefund } = await import("@/lib/partial-refund");
    const refund = computePartialRefund(
      {
        subtotalAmount: Number(order.subtotal_amount ?? 0),
        discountAmount: Number(order.discount_amount ?? 0),
        pointsUsed: Number(order.points_used ?? 0),
        pointsRefunded: Number(order.points_refunded ?? 0),
        shippingFee: Number(order.shipping_fee ?? 0),
        shippingReclaimed: Boolean(order.shipping_reclaimed),
        freeShippingThreshold: Number(settings?.free_shipping_threshold ?? 50000),
        shippingBaseFee: Number(settings?.shipping_base_fee ?? 3000),
      },
      items,
      cleanLines
    );
    if (refund.error) return { error: refund.error };

    // 토스 부분 환불(환불 현금이 있을 때만). 성공해야 DB를 반영한다.
    if (refund.cardRefund > 0) {
      const { data: pay } = await supabase
        .from("payments")
        .select("payment_key")
        .eq("order_id", orderId)
        .not("payment_key", "is", null)
        .maybeSingle();
      if (!pay?.payment_key) {
        return { error: "결제키를 찾을 수 없어 환불할 수 없습니다. 고객센터 확인이 필요합니다." };
      }
      try {
        const { cancelTossPayment } = await import("@/lib/toss");
        await cancelTossPayment(String(pay.payment_key), "관리자 부분 취소", refund.cardRefund);
      } catch (e) {
        return { error: e instanceof Error ? e.message : "환불 처리에 실패했습니다." };
      }
    }

    // DB 반영(수량 검증 + 취소수량 + 재고 + 금액/상태 + 포인트)을 RPC로 원자 처리.
    const { error: rpcErr } = await supabase.rpc("partial_cancel_order", {
      p_order_id: orderId,
      p_lines: cleanLines.map((l) => ({ item_id: l.itemId, qty: l.qty })),
      p_card_refund: refund.cardRefund,
      p_points_return: refund.pointsReturn,
      p_shipping_reclaim: refund.shippingReclaim,
    });
    if (rpcErr) {
      logSupabaseError("partialCancelOrder", rpcErr);
      // 토스 환불은 이미 나갔는데 DB 반영 실패 — 운영자 확인 필요.
      const detail =
        refund.cardRefund > 0
          ? ` (주의: 카드 ${refund.cardRefund.toLocaleString()}원은 이미 환불됨 — 고객센터 확인 필요)`
          : "";
      return { error: (rpcErr.code === "P0001" ? rpcErr.message : "부분 취소 반영에 실패했습니다.") + detail };
    }

    revalidatePath("/admin/orders");
    revalidatePath(`/admin/orders/${orderId}`);
    return {
      cardRefund: refund.cardRefund,
      pointsReturn: refund.pointsReturn,
      shippingReclaim: refund.shippingReclaim,
    };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "오류가 발생했습니다." };
  }
}

// ── 반품 승인/반려 (PC3) ────────────────────────────────
export async function approveReturn(id: string): Promise<{ error?: string }> {
  try {
    const supabase = createServerSideClient();
    await requireAdmin(supabase);

    const { data: order } = await supabase
      .from("orders")
      .select("return_status, order_status")
      .eq("id", id)
      .single();
    if (!order) return { error: "주문을 찾을 수 없습니다." };
    if (order.return_status !== "requested") return { error: "반품 신청 상태가 아닙니다." };
    if (order.order_status === "cancelled") return { error: "이미 취소된 주문입니다." };

    const { data: pay } = await supabase
      .from("payments")
      .select("payment_key")
      .eq("order_id", id)
      .not("payment_key", "is", null)
      .maybeSingle();
    if (!pay?.payment_key) return { error: "결제 정보를 찾을 수 없습니다." };

    const { cancelTossPayment } = await import("@/lib/toss");
    await cancelTossPayment(String(pay.payment_key), "반품 승인 환불");

    const { error } = await supabase
      .from("orders")
      .update({
        order_status: "cancelled",
        payment_status: "refunded",
        fulfillment_status: "returned",
        return_status: "approved",
        cancelled_by: "admin",
        cancel_reason: "반품 승인",
      })
      .eq("id", id);
    if (error) {
      logSupabaseError("approveReturn", error);
      return { error: "반품 승인 반영에 실패했습니다." };
    }

    // 사용된 쿠폰 복원
    await supabase
      .from("user_coupons")
      .update({ status: "active", used_at: null, used_order_id: null })
      .eq("used_order_id", id);

    // 사용된 포인트 복원
    await supabase.rpc("restore_order_points", { p_order_id: id });

    revalidatePath("/admin/orders");
    revalidatePath(`/admin/orders/${id}`);
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : "오류가 발생했습니다." };
  }
}

export async function rejectReturn(id: string): Promise<{ error?: string }> {
  try {
    const supabase = createServerSideClient();
    await requireAdmin(supabase);
    const { error } = await supabase
      .from("orders")
      .update({ return_status: "rejected" })
      .eq("id", id);
    if (error) {
      logSupabaseError("rejectReturn", error);
      return { error: "처리에 실패했습니다." };
    }
    revalidatePath("/admin/orders");
    revalidatePath(`/admin/orders/${id}`);
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : "오류가 발생했습니다." };
  }
}

// ── 회원 관리 (P1-C) ────────────────────────────────────
export interface AdminMember {
  id: string;
  email: string;
  name: string;
  phone: string;
  marketingAgreed: boolean;
  role: string;
  createdAt: string;
  deactivatedAt: string | null;
  orderCount: number;
  totalSpent: number;
}

const MEMBERS_PAGE_SIZE = 50;

export interface AdminMembersResult {
  members: AdminMember[];
  total: number;
  page: number;
  pageSize: number;
}

export async function getAdminMembers(filters?: {
  q?: string;
  page?: number;
}): Promise<AdminMembersResult> {
  const page = Math.max(1, filters?.page ?? 1);
  const pageSize = MEMBERS_PAGE_SIZE;
  const empty: AdminMembersResult = { members: [], total: 0, page, pageSize };
  if (!isSupabaseConfigured()) return empty;
  try {
    const supabase = createServerSideClient();
    await requireAdmin(supabase);
    const { data, error } = await supabase.rpc("admin_list_members", {
      p_q: filters?.q?.trim() || null,
      p_limit: pageSize,
      p_offset: (page - 1) * pageSize,
    });
    if (error) {
      logSupabaseError("getAdminMembers", error);
      return empty;
    }
    const rows = Array.isArray(data) ? (data as Record<string, unknown>[]) : [];
    const total = rows.length > 0 ? Number(rows[0].total_count ?? rows.length) : 0;
    return {
      page,
      pageSize,
      total,
      members: rows.map((m) => ({
        id: s(m.id),
        email: s(m.email),
        name: s(m.name),
        phone: s(m.phone),
        marketingAgreed: !!m.marketing_agreed,
        role: s(m.role) || "user",
        createdAt: s(m.created_at),
        deactivatedAt: m.deactivated_at ? s(m.deactivated_at) : null,
        orderCount: Number(m.order_count ?? 0),
        totalSpent: Number(m.total_spent ?? 0),
      })),
    };
  } catch {
    return empty;
  }
}

export interface AdminMemberDetail {
  id: string;
  email: string;
  name: string;
  phone: string;
  birthday: string;
  marketingAgreed: boolean;
  role: string;
  createdAt: string;
  deactivatedAt: string | null;
  points: number;
  adminNote: string;
  orders: {
    id: string;
    orderNumber: string;
    totalAmount: number;
    paymentStatus: string;
    fulfillmentStatus: string;
    createdAt: string;
  }[];
  coupons: {
    id: string;
    name: string;
    status: string;
    expiresAt: string | null;
  }[];
}

export async function getAdminMemberDetail(id: string): Promise<AdminMemberDetail | null> {
  if (!isSupabaseConfigured()) return null;
  try {
    const supabase = createServerSideClient();
    await requireAdmin(supabase);

    const { data: rows, error } = await supabase.rpc("admin_get_member", { p_id: id });
    const m = (Array.isArray(rows) ? rows[0] : rows) as Record<string, unknown> | undefined;
    if (error || !m) {
      logSupabaseError("getAdminMemberDetail", error);
      return null;
    }

    const { data: orderRows } = await supabase
      .from("orders")
      .select("id, order_number, total_amount, payment_status, fulfillment_status, created_at")
      .eq("user_id", id)
      .order("created_at", { ascending: false });

    const { data: couponRows } = await supabase
      .from("user_coupons")
      .select("id, status, expires_at, coupons(name)")
      .eq("user_id", id)
      .order("created_at", { ascending: false });

    return {
      id: s(m.id),
      email: s(m.email),
      name: s(m.name),
      phone: s(m.phone),
      birthday: s(m.birthday),
      deactivatedAt: m.deactivated_at ? s(m.deactivated_at) : null,
      points: Number(m.points ?? 0),
      adminNote: s(m.admin_note),
      marketingAgreed: !!m.marketing_agreed,
      role: s(m.role) || "user",
      createdAt: s(m.created_at),
      orders: (Array.isArray(orderRows) ? orderRows : []).map((o: Record<string, unknown>) => ({
        id: s(o.id),
        orderNumber: s(o.order_number),
        totalAmount: Number(o.total_amount ?? 0),
        paymentStatus: s(o.payment_status) || "ready",
        fulfillmentStatus: s(o.fulfillment_status) || "unfulfilled",
        createdAt: s(o.created_at),
      })),
      coupons: (Array.isArray(couponRows) ? couponRows : []).map((c: Record<string, unknown>) => {
        const raw = c.coupons as unknown;
        const co = (Array.isArray(raw) ? raw[0] : raw) as { name?: string } | undefined;
        return {
          id: s(c.id),
          name: co?.name ?? "쿠폰",
          status: s(c.status) || "active",
          expiresAt: c.expires_at ? s(c.expires_at) : null,
        };
      }),
    };
  } catch {
    return null;
  }
}

// 관리자: 회원 소프트 탈퇴/복구 (PC5)
export async function adminSetMemberDeactivated(
  userId: string,
  deactivated: boolean
): Promise<{ error?: string }> {
  try {
    const supabase = createServerSideClient();
    await requireAdmin(supabase);
    const { error } = await supabase.rpc("set_account_deactivated", {
      p_user_id: userId,
      p_deactivated: deactivated,
    });
    if (error) {
      logSupabaseError("adminSetMemberDeactivated", error);
      return { error: "처리에 실패했습니다." };
    }
    revalidatePath("/admin/members");
    revalidatePath(`/admin/members/${userId}`);
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : "오류가 발생했습니다." };
  }
}

// 관리자: 회원 영구삭제(auth.users 행 삭제). 되돌릴 수 없음.
// 프로필/장바구니/리뷰/찜/쿠폰/적립금 내역은 함께 삭제되고, 주문 기록은 보존(연결 해제)된다.
// 같은 이메일로 재가입이 가능해진다. 관리자·본인 계정은 RPC에서 차단한다.
export async function purgeMember(userId: string): Promise<{ error?: string }> {
  try {
    const supabase = createServerSideClient();
    await requireAdmin(supabase);
    const { error } = await supabase.rpc("admin_purge_member", { p_user_id: userId });
    if (error) {
      logSupabaseError("purgeMember", error);
      // RPC가 올린 한국어 메시지(권한/본인/관리자/대상없음)는 그대로 노출.
      return { error: error.message || "영구삭제에 실패했습니다." };
    }
    revalidatePath("/admin/members");
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : "오류가 발생했습니다." };
  }
}

// 적립금 수동 조정(+지급/-차감, 사유 기록). 성공 시 변경된 잔액 반환.
export async function adminAdjustPoints(
  userId: string,
  amount: number,
  reason: string
): Promise<{ error?: string; balance?: number }> {
  try {
    if (!Number.isInteger(amount) || amount === 0) {
      return { error: "조정할 포인트(0이 아닌 정수)를 입력해주세요." };
    }
    const supabase = createServerSideClient();
    await requireAdmin(supabase);
    const { data, error } = await supabase.rpc("admin_adjust_points", {
      p_user_id: userId,
      p_amount: amount,
      p_reason: reason,
    });
    if (error) {
      const msg = error.message.includes(":") ? error.message.split(":").pop()!.trim() : error.message;
      return { error: msg || "적립금 조정에 실패했습니다." };
    }
    revalidatePath(`/admin/members/${userId}`);
    return { balance: Number(data ?? 0) };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "오류가 발생했습니다." };
  }
}

// 회원별 관리자 메모 저장.
export async function adminSetMemberNote(userId: string, note: string): Promise<{ error?: string }> {
  try {
    const supabase = createServerSideClient();
    await requireAdmin(supabase);
    const { error } = await supabase.rpc("admin_set_member_note", { p_user_id: userId, p_note: note });
    if (error) {
      logSupabaseError("adminSetMemberNote", error);
      return { error: "메모 저장에 실패했습니다." };
    }
    revalidatePath(`/admin/members/${userId}`);
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : "오류가 발생했습니다." };
  }
}

// ── 상품 상세 편집 (2단계) ──────────────────────────────
export interface Feature {
  label: string;
  body: string;
}
export interface AccordionItem {
  title: string;
  content: string;
}
export interface AdminVariantDetail {
  id: string;
  colorName: string;
  colorHex: string;
  optionName: string;
  sku: string;
  imageUrl: string;
  priceOverride: number | null;
  isActive: boolean;
  displayOrder: number;
  stock: number | null;
}
export interface AdminProductImage {
  id: string;
  role: string;
  imageUrl: string;
  altText: string;
  displayOrder: number;
  layout: string;
  caption: string;
  blockType: string;
}
export interface AdminProductDetail {
  id: string;
  slug: string;
  name: string;
  nameKo: string;
  category: string;
  price: number;
  tagline: string;
  shortDescription: string;
  description: string;
  detailIntro: string;
  brandStory: string;
  material: string;
  sizeGuide: string;
  careInstructions: string;
  hardwareInfo: string;
  certificationNumber: string;
  certificationText: string;
  colorSectionTitle: string;
  colorDescription: string;
  imageAltSubject: string;
  seoTitle: string;
  seoDescription: string;
  saleStatus: string;
  isPublished: boolean;
  images: string[];
  relatedProductSlugs: string[];
  features: Feature[];
  accordionItems: AccordionItem[];
  productImages: AdminProductImage[];
  variants: AdminVariantDetail[];
}

const s = (v: unknown): string => (v == null ? "" : String(v));
const arr = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);

export async function getAdminProductDetail(id: string): Promise<AdminProductDetail | null> {
  if (!isSupabaseConfigured()) return null;
  try {
    const supabase = createServerSideClient();
    await requireAdmin(supabase);
    const { data, error } = await supabase
      .from("products")
      .select("*, product_variants(*), product_images(*)")
      .eq("id", id)
      .single();
    if (error || !data) {
      logSupabaseError("getAdminProductDetail", error);
      return null;
    }
    const d = data as Record<string, unknown>;
    const rawFeatures = Array.isArray(d.features) ? (d.features as Record<string, unknown>[]) : [];
    const rawAccordion = Array.isArray(d.accordion_items) ? (d.accordion_items as Record<string, unknown>[]) : [];
    return {
      id: s(d.id),
      slug: s(d.slug),
      name: s(d.name),
      nameKo: s(d.name_ko),
      category: s(d.category),
      price: Number(d.price ?? 0),
      tagline: s(d.tagline),
      shortDescription: s(d.short_description),
      description: s(d.description),
      detailIntro: s(d.detail_intro),
      brandStory: s(d.brand_story),
      material: s(d.material),
      sizeGuide: s(d.size_guide),
      careInstructions: s(d.care_instructions),
      hardwareInfo: s(d.hardware_info),
      certificationNumber: s(d.certification_number),
      certificationText: s(d.certification_text),
      colorSectionTitle: s(d.color_section_title),
      colorDescription: s(d.color_description),
      imageAltSubject: s(d.image_alt_subject),
      seoTitle: s(d.seo_title),
      seoDescription: s(d.seo_description),
      saleStatus: s(d.sale_status) || "active",
      isPublished: Boolean(d.is_published),
      images: arr(d.images),
      relatedProductSlugs: arr(d.related_product_slugs),
      features: rawFeatures.map((f) => ({ label: s(f.label), body: s(f.body) })),
      accordionItems: rawAccordion.map((a) => ({ title: s(a.title), content: s(a.content) })),
      productImages: (Array.isArray(d.product_images) ? (d.product_images as Record<string, unknown>[]) : [])
        .slice()
        .sort((a, b) => Number(a.display_order ?? 0) - Number(b.display_order ?? 0))
        .map((img) => ({
          id: s(img.id),
          role: s(img.role),
          imageUrl: s(img.image_url),
          altText: s(img.alt_text),
          displayOrder: Number(img.display_order ?? 0),
          layout: s(img.layout),
          caption: s(img.caption),
          blockType: s(img.block_type) || "image",
        })),
      variants: (Array.isArray(d.product_variants) ? (d.product_variants as Record<string, unknown>[]) : [])
        .slice()
        .sort((a, b) => Number(a.display_order ?? 0) - Number(b.display_order ?? 0))
        .map((v) => ({
          id: s(v.id),
          colorName: s(v.color_name),
          colorHex: s(v.color_hex),
          optionName: s(v.option_name),
          sku: s(v.sku),
          imageUrl: s(v.image_url),
          priceOverride: v.price_override == null ? null : Number(v.price_override),
          isActive: Boolean(v.is_active),
          displayOrder: Number(v.display_order ?? 0),
          stock: v.stock == null ? null : Number(v.stock),
        })),
    };
  } catch {
    return null;
  }
}

export type ProductUpdateInput = Omit<AdminProductDetail, "id" | "variants" | "productImages">;

export async function updateProduct(
  id: string,
  input: ProductUpdateInput
): Promise<{ error?: string }> {
  try {
    const supabase = createServerSideClient();
    await requireAdmin(supabase);

    if (!input.name.trim()) return { error: "상품명은 필수입니다." };
    if (!input.slug.trim()) return { error: "슬러그(URL)는 필수입니다." };
    if (!Number.isFinite(input.price) || input.price < 0) return { error: "가격이 올바르지 않습니다." };

    const update = {
      slug: input.slug.trim(),
      name: input.name.trim(),
      name_ko: input.nameKo || null,
      category: input.category || null,
      price: Math.round(input.price),
      tagline: input.tagline || null,
      short_description: input.shortDescription || null,
      description: input.description || null,
      detail_intro: input.detailIntro || null,
      brand_story: input.brandStory || null,
      material: input.material || null,
      size_guide: input.sizeGuide || null,
      care_instructions: input.careInstructions || null,
      hardware_info: input.hardwareInfo || null,
      certification_number: input.certificationNumber || null,
      certification_text: input.certificationText || null,
      color_section_title: input.colorSectionTitle || null,
      color_description: input.colorDescription || null,
      image_alt_subject: input.imageAltSubject || null,
      seo_title: input.seoTitle || null,
      seo_description: input.seoDescription || null,
      sale_status: input.saleStatus || "active",
      is_published: input.isPublished,
      images: input.images.filter((x) => x.trim()),
      related_product_slugs: input.relatedProductSlugs.filter((x) => x.trim()),
      features: input.features.filter((f) => f.label.trim() || f.body.trim()),
      accordion_items: input.accordionItems.filter((a) => a.title.trim() || a.content.trim()),
    };

    const { error } = await supabase.from("products").update(update).eq("id", id);
    if (error) {
      logSupabaseError("updateProduct", error);
      return { error: "상품 저장에 실패했습니다. (슬러그 중복 여부 확인)" };
    }
    revalidatePath("/admin/products");
    revalidatePath(`/admin/products/${id}`);
    revalidatePath("/shop");
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : "오류가 발생했습니다." };
  }
}

export interface VariantInput {
  colorName: string;
  colorHex: string;
  optionName: string;
  sku: string;
  imageUrl: string;
  priceOverride: number | null;
  isActive: boolean;
  displayOrder: number;
  /** 옵션별 재고. null=재고 미추적 */
  stock: number | null;
}

function variantRow(v: VariantInput) {
  return {
    color_name: v.colorName || null,
    color_hex: v.colorHex || null,
    option_name: v.optionName || null,
    sku: v.sku || null,
    image_url: v.imageUrl || null,
    price_override: v.priceOverride == null || Number.isNaN(v.priceOverride) ? null : Math.round(v.priceOverride),
    is_active: v.isActive,
    display_order: Math.round(v.displayOrder) || 0,
    stock: v.stock == null || Number.isNaN(v.stock) ? null : Math.max(0, Math.round(v.stock)),
  };
}

export async function updateVariant(id: string, input: VariantInput): Promise<{ error?: string }> {
  try {
    const supabase = createServerSideClient();
    await requireAdmin(supabase);
    const { error } = await supabase.from("product_variants").update(variantRow(input)).eq("id", id);
    if (error) {
      logSupabaseError("updateVariant", error);
      return { error: "옵션 저장에 실패했습니다." };
    }
    revalidatePath("/admin/products");
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : "오류가 발생했습니다." };
  }
}

export async function createVariant(
  productId: string,
  input: VariantInput
): Promise<{ error?: string }> {
  try {
    const supabase = createServerSideClient();
    await requireAdmin(supabase);
    const { error } = await supabase
      .from("product_variants")
      .insert({ product_id: productId, ...variantRow(input) });
    if (error) {
      logSupabaseError("createVariant", error);
      return { error: "옵션 추가에 실패했습니다." };
    }
    revalidatePath("/admin/products");
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : "오류가 발생했습니다." };
  }
}

export async function deleteVariant(id: string): Promise<{ error?: string }> {
  try {
    const supabase = createServerSideClient();
    await requireAdmin(supabase);
    const { error } = await supabase.from("product_variants").delete().eq("id", id);
    if (error) {
      logSupabaseError("deleteVariant", error);
      return { error: "옵션 삭제에 실패했습니다." };
    }
    revalidatePath("/admin/products");
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : "오류가 발생했습니다." };
  }
}

// ── 상품 이미지 (product_images 테이블 · role별) ─────────
const IMAGE_ROLES = ["hero", "gallery", "detail", "story", "material_detail", "color_section"];
// hero/story/material_detail/color_section은 상품당 1장(교체), gallery/detail은 여러 장.
const SINGLE_ROLES = new Set(["hero", "story", "material_detail", "color_section"]);

export async function addProductImage(
  productId: string,
  role: string,
  imageUrl: string,
  altText = "",
  width?: number,
  height?: number
): Promise<{ error?: string }> {
  try {
    const supabase = createServerSideClient();
    await requireAdmin(supabase);
    if (!IMAGE_ROLES.includes(role)) return { error: "잘못된 이미지 역할입니다." };
    if (!imageUrl.trim()) return { error: "이미지 URL이 비어 있습니다." };

    const dims =
      width && height && width > 0 && height > 0
        ? { width: Math.round(width), height: Math.round(height) }
        : {};

    if (SINGLE_ROLES.has(role)) {
      // 이미 있으면 교체(update), 없으면 삽입
      const { data: existing } = await supabase
        .from("product_images")
        .select("id")
        .eq("product_id", productId)
        .eq("role", role)
        .maybeSingle();
      if (existing) {
        const { error } = await supabase
          .from("product_images")
          .update({ image_url: imageUrl.trim(), alt_text: altText || null, ...dims })
          .eq("id", existing.id);
        if (error) {
          logSupabaseError("addProductImage(update)", error);
          return { error: "이미지 저장에 실패했습니다." };
        }
        revalidatePath(`/admin/products/${productId}`);
        revalidatePath("/shop");
        return {};
      }
    }

    // 다음 display_order 계산
    const { data: rows } = await supabase
      .from("product_images")
      .select("display_order")
      .eq("product_id", productId)
      .eq("role", role)
      .order("display_order", { ascending: false })
      .limit(1);
    const nextOrder = rows && rows[0] ? Number(rows[0].display_order) + 1 : 0;

    const { error } = await supabase.from("product_images").insert({
      product_id: productId,
      role,
      image_url: imageUrl.trim(),
      alt_text: altText || null,
      display_order: nextOrder,
      block_type: "image",
      ...dims,
    });
    if (error) {
      logSupabaseError("addProductImage(insert)", error);
      return { error: "이미지 추가에 실패했습니다." };
    }
    revalidatePath(`/admin/products/${productId}`);
    revalidatePath("/shop");
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : "오류가 발생했습니다." };
  }
}

// 상세(role='detail') 전용 — 배치(layout)/캡션 수정
const DETAIL_LAYOUTS = ["full", "grid", "left", "right"];
export async function updateDetailImageMeta(
  id: string,
  patch: { layout?: string; caption?: string }
): Promise<{ error?: string }> {
  try {
    const supabase = createServerSideClient();
    await requireAdmin(supabase);
    const update: Record<string, unknown> = {};
    if (patch.layout !== undefined) {
      if (patch.layout && !DETAIL_LAYOUTS.includes(patch.layout)) return { error: "잘못된 배치 값입니다." };
      update.layout = patch.layout || null;
    }
    if (patch.caption !== undefined) {
      update.caption = patch.caption.trim() || null;
    }
    if (Object.keys(update).length === 0) return {};
    const { error } = await supabase.from("product_images").update(update).eq("id", id);
    if (error) {
      logSupabaseError("updateDetailImageMeta", error);
      return { error: "저장에 실패했습니다." };
    }
    revalidatePath("/shop");
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : "오류가 발생했습니다." };
  }
}

// 상세 텍스트 블록 추가 (이미지 없이 설명 문단)
export async function addDetailTextBlock(
  productId: string,
  caption = "새 텍스트 블록"
): Promise<{ error?: string }> {
  try {
    const supabase = createServerSideClient();
    await requireAdmin(supabase);
    const { data: rows } = await supabase
      .from("product_images")
      .select("display_order")
      .eq("product_id", productId)
      .eq("role", "detail")
      .order("display_order", { ascending: false })
      .limit(1);
    const nextOrder = rows && rows[0] ? Number(rows[0].display_order) + 1 : 0;
    const { error } = await supabase.from("product_images").insert({
      product_id: productId,
      role: "detail",
      block_type: "text",
      caption: caption.trim() || "새 텍스트 블록",
      display_order: nextOrder,
    });
    if (error) {
      logSupabaseError("addDetailTextBlock", error);
      return { error: "텍스트 블록 추가에 실패했습니다." };
    }
    revalidatePath(`/admin/products/${productId}`);
    revalidatePath("/shop");
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : "오류가 발생했습니다." };
  }
}

// 상세 블록 순서 이동 — 같은 상품의 role='detail' 내에서 이웃과 display_order 교환
export async function moveDetailImage(id: string, direction: "up" | "down"): Promise<{ error?: string }> {
  try {
    const supabase = createServerSideClient();
    await requireAdmin(supabase);
    const { data: cur } = await supabase
      .from("product_images")
      .select("id, product_id, display_order")
      .eq("id", id)
      .maybeSingle();
    if (!cur) return { error: "항목을 찾을 수 없습니다." };

    const { data: siblings } = await supabase
      .from("product_images")
      .select("id, display_order")
      .eq("product_id", cur.product_id)
      .eq("role", "detail")
      .order("display_order", { ascending: true });
    if (!siblings || siblings.length < 2) return {};

    const idx = siblings.findIndex((r) => r.id === id);
    const swapIdx = direction === "up" ? idx - 1 : idx + 1;
    if (swapIdx < 0 || swapIdx >= siblings.length) return {}; // 경계

    const a = siblings[idx];
    const b = siblings[swapIdx];
    // display_order가 같을 수 있으므로 인덱스 기반으로 재배열 대신 두 행만 교환.
    await supabase.from("product_images").update({ display_order: b.display_order }).eq("id", a.id);
    await supabase.from("product_images").update({ display_order: a.display_order }).eq("id", b.id);
    // 동률 방지를 위해 교환 후에도 같으면 전체 정규화
    if (a.display_order === b.display_order) {
      for (let i = 0; i < siblings.length; i++) {
        await supabase.from("product_images").update({ display_order: i }).eq("id", siblings[i].id);
      }
    }
    revalidatePath(`/admin/products/${cur.product_id}`);
    revalidatePath("/shop");
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : "오류가 발생했습니다." };
  }
}

export async function deleteProductImage(id: string): Promise<{ error?: string }> {
  try {
    const supabase = createServerSideClient();
    await requireAdmin(supabase);
    const { error } = await supabase.from("product_images").delete().eq("id", id);
    if (error) {
      logSupabaseError("deleteProductImage", error);
      return { error: "이미지 삭제에 실패했습니다." };
    }
    revalidatePath("/shop");
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : "오류가 발생했습니다." };
  }
}

// ── 상품 신규 생성 (3단계) ──────────────────────────────
const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export async function createProduct(input: {
  name: string;
  nameKo: string;
  slug: string;
  category: string;
  price: number;
}): Promise<{ id?: string; error?: string }> {
  try {
    const supabase = createServerSideClient();
    await requireAdmin(supabase);

    const name = input.name.trim();
    const slug = input.slug.trim().toLowerCase();
    if (!name) return { error: "상품명은 필수입니다." };
    if (!SLUG_REGEX.test(slug)) return { error: "슬러그는 영문 소문자·숫자·하이픈만 사용하세요 (예: hand-towel)." };
    if (!Number.isFinite(input.price) || input.price < 0) return { error: "가격이 올바르지 않습니다." };

    const { data, error } = await supabase
      .from("products")
      .insert({
        name,
        name_ko: input.nameKo.trim() || null,
        slug,
        category: input.category.trim() || null,
        price: Math.round(input.price),
        is_published: false, // 등록 직후엔 미게시 — 상세 편집 후 게시
      })
      .select("id")
      .single();

    if (error || !data) {
      logSupabaseError("createProduct", error);
      if (error?.code === "23505") return { error: "이미 사용 중인 슬러그입니다." };
      return { error: "상품 생성에 실패했습니다." };
    }
    revalidatePath("/admin/products");
    return { id: String(data.id) };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "오류가 발생했습니다." };
  }
}

// ── 쿠폰 관리 (C3) ──────────────────────────────────────
export interface AdminCoupon {
  id: string;
  code: string;
  name: string;
  discountType: string; // 'percent' | 'amount'
  discountValue: number;
  minOrderAmount: number;
  maxDiscountAmount: number | null;
  validDays: number | null;
  isActive: boolean;
  codeRedeemable: boolean;
  stackable: boolean;
  endsAt: string | null;
  autoIssueOnSignup: boolean;
  issuedCount: number;
}

export interface CouponInput {
  code: string;
  name: string;
  discountType: string;
  discountValue: number;
  minOrderAmount: number;
  maxDiscountAmount: number | null;
  validDays: number | null;
  isActive: boolean;
  codeRedeemable: boolean;
  stackable: boolean;
  endsAt: string | null;
  autoIssueOnSignup: boolean;
}

const COUPON_CODE_REGEX = /^[A-Z0-9]{2,40}$/;

function validateCoupon(input: CouponInput): string | null {
  if (!COUPON_CODE_REGEX.test(input.code)) return "코드는 영문 대문자·숫자 2~40자여야 합니다.";
  if (!input.name.trim()) return "쿠폰 이름은 필수입니다.";
  if (input.discountType !== "percent" && input.discountType !== "amount") return "할인 방식이 올바르지 않습니다.";
  if (!Number.isFinite(input.discountValue) || input.discountValue < 0) return "할인값이 올바르지 않습니다.";
  if (input.discountType === "percent" && input.discountValue > 100) return "정률 할인은 100%를 넘을 수 없습니다.";
  if (!Number.isFinite(input.minOrderAmount) || input.minOrderAmount < 0) return "최소 주문금액이 올바르지 않습니다.";
  if (input.maxDiscountAmount != null && (!Number.isFinite(input.maxDiscountAmount) || input.maxDiscountAmount < 0))
    return "최대 할인액이 올바르지 않습니다.";
  if (input.validDays != null && (!Number.isInteger(input.validDays) || input.validDays < 0))
    return "유효일수가 올바르지 않습니다.";
  if (input.endsAt != null && input.endsAt.trim() !== "" && Number.isNaN(new Date(toEndsAtISO(input.endsAt)!).getTime()))
    return "이벤트 종료일이 올바르지 않습니다.";
  return null;
}

function couponRow(input: CouponInput) {
  return {
    code: input.code.trim().toUpperCase(),
    name: input.name.trim(),
    discount_type: input.discountType,
    discount_value: Math.round(input.discountValue),
    min_order_amount: Math.round(input.minOrderAmount),
    max_discount_amount: input.maxDiscountAmount == null ? null : Math.round(input.maxDiscountAmount),
    valid_days: input.validDays == null ? null : Math.round(input.validDays),
    is_active: input.isActive,
    code_redeemable: input.codeRedeemable,
    stackable: input.stackable,
    ends_at: toEndsAtISO(input.endsAt),
    auto_issue_on_signup: input.autoIssueOnSignup,
  };
}

// 종료일: 날짜만(YYYY-MM-DD) 입력 시 해당 날짜의 끝(KST 23:59:59)으로 저장. 비우면 null.
function toEndsAtISO(v: string | null): string | null {
  if (!v) return null;
  const sv = v.trim();
  if (!sv) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(sv)) return `${sv}T23:59:59+09:00`;
  return sv;
}

export async function getAdminCoupons(): Promise<AdminCoupon[]> {
  if (!isSupabaseConfigured()) return [];
  try {
    const supabase = createServerSideClient();
    await requireAdmin(supabase);

    const { data, error } = await supabase
      .from("coupons")
      .select("*")
      .order("created_at", { ascending: true });
    if (error || !data) {
      logSupabaseError("getAdminCoupons", error);
      return [];
    }

    const result: AdminCoupon[] = [];
    for (const c of data) {
      const { count } = await supabase
        .from("user_coupons")
        .select("*", { count: "exact", head: true })
        .eq("coupon_id", c.id);
      result.push({
        id: String(c.id),
        code: String(c.code),
        name: String(c.name),
        discountType: String(c.discount_type),
        discountValue: Number(c.discount_value),
        minOrderAmount: Number(c.min_order_amount ?? 0),
        maxDiscountAmount: c.max_discount_amount == null ? null : Number(c.max_discount_amount),
        validDays: c.valid_days == null ? null : Number(c.valid_days),
        isActive: Boolean(c.is_active),
        codeRedeemable: Boolean(c.code_redeemable),
        stackable: Boolean(c.stackable),
        endsAt: c.ends_at ? String(c.ends_at) : null,
        autoIssueOnSignup: Boolean(c.auto_issue_on_signup),
        issuedCount: count ?? 0,
      });
    }
    return result;
  } catch {
    return [];
  }
}

export async function createCoupon(input: CouponInput): Promise<{ error?: string }> {
  try {
    const supabase = createServerSideClient();
    await requireAdmin(supabase);
    const err = validateCoupon(input);
    if (err) return { error: err };
    const { error } = await supabase.from("coupons").insert(couponRow(input));
    if (error) {
      logSupabaseError("createCoupon", error);
      if (error.code === "23505") return { error: "이미 사용 중인 코드입니다." };
      return { error: "쿠폰 생성에 실패했습니다." };
    }
    revalidatePath("/admin/coupons");
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : "오류가 발생했습니다." };
  }
}

export async function updateCoupon(id: string, input: CouponInput): Promise<{ error?: string }> {
  try {
    const supabase = createServerSideClient();
    await requireAdmin(supabase);
    const err = validateCoupon(input);
    if (err) return { error: err };
    const { error } = await supabase.from("coupons").update(couponRow(input)).eq("id", id);
    if (error) {
      logSupabaseError("updateCoupon", error);
      if (error.code === "23505") return { error: "이미 사용 중인 코드입니다." };
      return { error: "쿠폰 저장에 실패했습니다." };
    }
    revalidatePath("/admin/coupons");
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : "오류가 발생했습니다." };
  }
}

// ── 포인트 코드(이벤트 적립 코드) 관리 ──────────────────────
export interface AdminPointCode {
  id: string;
  code: string;
  amount: number;
  label: string | null;
  isActive: boolean;
  expiresAt: string | null;
  redeemedCount: number;
  createdAt: string;
}

export interface PointCodeInput {
  code: string;
  amount: number;
  label: string;
  isActive: boolean;
  expiresAt: string | null; // YYYY-MM-DD(해당일 끝) 또는 ISO. 비우면 무기한.
}

const POINT_CODE_REGEX = /^[A-Z0-9]{2,40}$/;

export async function getAdminPointCodes(): Promise<AdminPointCode[]> {
  if (!isSupabaseConfigured()) return [];
  try {
    const supabase = createServerSideClient();
    await requireAdmin(supabase);

    const { data, error } = await supabase
      .from("point_codes")
      .select("*")
      .order("created_at", { ascending: false });
    if (error || !data) {
      logSupabaseError("getAdminPointCodes", error);
      return [];
    }

    const result: AdminPointCode[] = [];
    for (const c of data) {
      const { count } = await supabase
        .from("point_code_redemptions")
        .select("*", { count: "exact", head: true })
        .eq("code_id", c.id);
      result.push({
        id: String(c.id),
        code: String(c.code),
        amount: Number(c.amount),
        label: c.label == null ? null : String(c.label),
        isActive: Boolean(c.is_active),
        expiresAt: c.expires_at ? String(c.expires_at) : null,
        redeemedCount: count ?? 0,
        createdAt: String(c.created_at),
      });
    }
    return result;
  } catch {
    return [];
  }
}

export async function createPointCode(input: PointCodeInput): Promise<{ error?: string }> {
  try {
    const supabase = createServerSideClient();
    await requireAdmin(supabase);

    const code = input.code.trim().toUpperCase();
    if (!POINT_CODE_REGEX.test(code)) return { error: "코드는 영문 대문자·숫자 2~40자여야 합니다." };
    if (!Number.isInteger(input.amount) || input.amount <= 0) return { error: "적립 포인트는 1 이상이어야 합니다." };
    const expiresAt = toEndsAtISO(input.expiresAt);
    if (expiresAt != null && Number.isNaN(new Date(expiresAt).getTime()))
      return { error: "사용 기한이 올바르지 않습니다." };

    const { error } = await supabase.from("point_codes").insert({
      code,
      amount: Math.round(input.amount),
      label: input.label.trim() || null,
      is_active: input.isActive,
      expires_at: expiresAt,
    });
    if (error) {
      logSupabaseError("createPointCode", error);
      if (error.code === "23505") return { error: "이미 사용 중인 코드입니다." };
      return { error: "코드 생성에 실패했습니다." };
    }
    revalidatePath("/admin/point-codes");
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : "오류가 발생했습니다." };
  }
}

export interface PointCodeRedemption {
  userId: string;
  name: string | null;
  email: string | null;
  amount: number;
  createdAt: string;
}

export async function getPointCodeRedemptions(codeId: string): Promise<PointCodeRedemption[]> {
  try {
    const supabase = createServerSideClient();
    await requireAdmin(supabase);
    const { data, error } = await supabase.rpc("admin_point_code_redemptions", { p_code_id: codeId });
    if (error || !data) {
      logSupabaseError("getPointCodeRedemptions", error);
      return [];
    }
    return (data as Record<string, unknown>[]).map((r) => ({
      userId: String(r.user_id),
      name: r.name == null ? null : String(r.name),
      email: r.email == null ? null : String(r.email),
      amount: Number(r.amount),
      createdAt: String(r.created_at),
    }));
  } catch {
    return [];
  }
}

export async function setPointCodeActive(id: string, isActive: boolean): Promise<{ error?: string }> {
  try {
    const supabase = createServerSideClient();
    await requireAdmin(supabase);
    const { error } = await supabase.from("point_codes").update({ is_active: isActive }).eq("id", id);
    if (error) {
      logSupabaseError("setPointCodeActive", error);
      return { error: "변경에 실패했습니다." };
    }
    revalidatePath("/admin/point-codes");
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : "오류가 발생했습니다." };
  }
}

// ── 리뷰 관리 (Phase 2-A) ───────────────────────────────────
export interface AdminReview {
  id: string;
  productId: string;
  productName: string;
  productSlug: string;
  userName: string;
  rating: number;
  content: string;
  createdAt: string;
}

const REVIEWS_PAGE_SIZE = 50;

export interface AdminReviewsResult {
  reviews: AdminReview[];
  total: number;
  page: number;
  pageSize: number;
}

export async function getAdminReviews(filters?: {
  page?: number;
  productId?: string;
}): Promise<AdminReviewsResult> {
  const page = Math.max(1, filters?.page ?? 1);
  const pageSize = REVIEWS_PAGE_SIZE;
  const empty: AdminReviewsResult = { reviews: [], total: 0, page, pageSize };
  if (!isSupabaseConfigured()) return empty;
  try {
    const supabase = createServerSideClient();
    await requireAdmin(supabase);

    let query = supabase
      .from("reviews")
      .select("id, product_id, rating, content, created_at, products(name, slug), profiles(name)", {
        count: "exact",
      })
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .range((page - 1) * pageSize, page * pageSize - 1);

    if (filters?.productId) query = query.eq("product_id", filters.productId);

    const { data, error, count } = await query;
    if (error) {
      logSupabaseError("getAdminReviews", error);
      return empty;
    }
    const rows = Array.isArray(data) ? (data as Record<string, unknown>[]) : [];
    return {
      page,
      pageSize,
      total: count ?? rows.length,
      reviews: rows.map((r) => {
        const product = (r.products ?? {}) as { name?: string; slug?: string };
        const profile = (r.profiles ?? {}) as { name?: string };
        return {
          id: s(r.id),
          productId: s(r.product_id),
          productName: s(product.name) || "(삭제된 상품)",
          productSlug: s(product.slug),
          userName: s(profile.name) || "익명",
          rating: Number(r.rating ?? 0),
          content: s(r.content),
          createdAt: s(r.created_at),
        };
      }),
    };
  } catch {
    return empty;
  }
}

export async function adminDeleteReview(
  id: string,
  opts?: { reason?: string; recoverPoints?: boolean }
): Promise<{ error?: string }> {
  try {
    const reason = (opts?.reason ?? "").trim();
    if (!reason) return { error: "삭제 사유를 입력해주세요." };
    const supabase = createServerSideClient();
    await requireAdmin(supabase);
    const { error } = await supabase.rpc("admin_delete_review", {
      p_review_id: id,
      p_reason: reason.slice(0, 300),
      p_recover_points: !!opts?.recoverPoints,
    });
    if (error) {
      logSupabaseError("adminDeleteReview", error);
      return { error: "리뷰 삭제에 실패했습니다." };
    }
    revalidatePath("/admin/reviews");
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : "오류가 발생했습니다." };
  }
}

// ── 통계 (Phase 2-C) ────────────────────────────────────────
// 통계 페이지는 "기간 선택" 방식: 일간(하루)·주간(월~일)·월간(한 달) 중 하나를
// 골라 그 기간의 매출·주문·상품/옵션 판매·유입경로·방문자를 본다.
export type SalesGranularity = "day" | "week" | "month";

export interface PeriodStats {
  granularity: SalesGranularity;
  key: string;            // 선택된 기간 키(day: YYYY-MM-DD / week: 월요일 YYYY-MM-DD / month: YYYY-MM)
  label: string;          // 표시용 기간 라벨
  prevKey: string;        // 이전 기간 키
  nextKey: string | null; // 다음 기간 키(가장 최근이면 null)
  totalSales: number;
  orderCount: number;
  avgOrder: number;
  newMembers: number;
  visitors: number;       // 기간 내 순 방문자
  // 기간 내 추이(주간=7일 월~일, 월간=일자별, 일간=빈 배열)
  buckets: { label: string; sales: number; orders: number }[];
  productOptions: { product: string; option: string | null; qty: number; revenue: number }[];
  sources: { source: string; orders: number; sales: number }[];
  // 주간: 선택 주 포함 최근 4주 비교(한눈에) + 칩
  weekChips?: { key: string; label: string; sales: number; selected: boolean }[];
  // 월간: 데이터가 있는 월들(칩)
  monthChips?: { key: string; label: string; selected: boolean }[];
}

// KST 기준 날짜키(YYYY-MM-DD).
function kstDateKey(iso: string): string {
  return new Date(iso).toLocaleDateString("en-CA", { timeZone: "Asia/Seoul" });
}
function kstTodayKey(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Seoul" });
}
// 'YYYY-MM-DD'(KST 달력일)을 UTC 자정 Date로 — 요일/주 계산용(시프트 없음).
function dateFromKey(key: string): Date {
  return new Date(key + "T00:00:00Z");
}
function keyOfDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}
function addDaysKey(key: string, n: number): string {
  const d = dateFromKey(key);
  d.setUTCDate(d.getUTCDate() + n);
  return keyOfDate(d);
}
// KST 달력일이 속한 주의 월요일 키.
function mondayKey(dayKey: string): string {
  const d = dateFromKey(dayKey);
  const off = (d.getUTCDay() + 6) % 7; // 월요일까지 되돌릴 일수(월=0 … 일=6)
  d.setUTCDate(d.getUTCDate() - off);
  return keyOfDate(d);
}
function pad2(n: number): string {
  return String(n).padStart(2, "0");
}
// YYYY-MM 더하기/빼기.
function addMonthsKey(ym: string, n: number): string {
  const y = Number(ym.slice(0, 4));
  const m = Number(ym.slice(5, 7));
  const dt = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}`;
}
// KST 달력일 자정의 실제 UTC 시각(= KST 자정 − 9h).
function startISOofKst(dayKey: string): string {
  return new Date(dateFromKey(dayKey).getTime() - 9 * 3600 * 1000).toISOString();
}
function mdLabel(dayKey: string): string {
  return `${dayKey.slice(5, 7)}/${dayKey.slice(8, 10)}`;
}

// 결제완료 주문 행(기간)을 읽어 합계·유입경로 집계에 쓴다.
type PaidRow = { total_amount: unknown; created_at: unknown; attribution: unknown };

export async function getPeriodStats(
  granularity: SalesGranularity = "day",
  keyInput?: string
): Promise<PeriodStats> {
  const g: SalesGranularity =
    granularity === "week" || granularity === "month" ? granularity : "day";

  const today = kstTodayKey();
  const thisMonday = mondayKey(today);
  const thisMonth = today.slice(0, 7);

  // 선택 기간 키 정규화(미래는 가장 최근으로 보정).
  let key: string;
  let startKst: string;
  let endKst: string; // 끝(미포함)
  let label: string;
  let prevKey: string;
  let nextKey: string | null;

  if (g === "day") {
    key = keyInput && /^\d{4}-\d{2}-\d{2}$/.test(keyInput) && keyInput <= today ? keyInput : today;
    startKst = key;
    endKst = addDaysKey(key, 1);
    label = `${key.slice(0, 4)}년 ${Number(key.slice(5, 7))}월 ${Number(key.slice(8, 10))}일`;
    prevKey = addDaysKey(key, -1);
    nextKey = key < today ? addDaysKey(key, 1) : null;
  } else if (g === "week") {
    const mondayInput = keyInput && /^\d{4}-\d{2}-\d{2}$/.test(keyInput) ? mondayKey(keyInput) : thisMonday;
    key = mondayInput > thisMonday ? thisMonday : mondayInput;
    startKst = key;
    endKst = addDaysKey(key, 7);
    label = `${mdLabel(key)}~${mdLabel(addDaysKey(key, 6))}`;
    prevKey = addDaysKey(key, -7);
    nextKey = key < thisMonday ? addDaysKey(key, 7) : null;
  } else {
    const ymInput = keyInput && /^\d{4}-\d{2}$/.test(keyInput) && keyInput <= thisMonth ? keyInput : thisMonth;
    key = ymInput;
    startKst = `${key}-01`;
    endKst = `${addMonthsKey(key, 1)}-01`;
    label = `${key.slice(0, 4)}년 ${Number(key.slice(5, 7))}월`;
    prevKey = addMonthsKey(key, -1);
    nextKey = key < thisMonth ? addMonthsKey(key, 1) : null;
  }

  const empty: PeriodStats = {
    granularity: g, key, label, prevKey, nextKey,
    totalSales: 0, orderCount: 0, avgOrder: 0, newMembers: 0, visitors: 0,
    buckets: [], productOptions: [], sources: [],
    ...(g === "week" ? { weekChips: [] } : {}),
    ...(g === "month" ? { monthChips: [] } : {}),
  };
  if (!isSupabaseConfigured()) return empty;

  try {
    const supabase = createServerSideClient();
    await requireAdmin(supabase);

    const startISO = startISOofKst(startKst);
    const endISO = startISOofKst(endKst);

    // 결제완료 주문(선택 기간) — 합계·추이·유입경로 공용
    const { data: paid } = await supabase
      .from("orders")
      .select("total_amount, created_at, attribution")
      .eq("payment_status", "paid")
      .gte("created_at", startISO)
      .lt("created_at", endISO);
    const rows = (paid ?? []) as PaidRow[];
    const totalSales = rows.reduce((s, o) => s + Number(o.total_amount ?? 0), 0);
    const orderCount = rows.length;
    const avgOrder = orderCount ? Math.round(totalSales / orderCount) : 0;

    // 기간 내 추이 버킷(주간=7일, 월간=일자별, 일간=없음)
    let buckets: { label: string; sales: number; orders: number }[] = [];
    if (g === "week" || g === "month") {
      const dayKeys: string[] = [];
      const span = g === "week" ? 7 : Math.round((dateFromKey(endKst).getTime() - dateFromKey(startKst).getTime()) / 86400000);
      for (let i = 0; i < span; i++) dayKeys.push(addDaysKey(startKst, i));
      const dmap = new Map<string, { sales: number; orders: number }>();
      dayKeys.forEach((k) => dmap.set(k, { sales: 0, orders: 0 }));
      for (const o of rows) {
        const b = dmap.get(kstDateKey(String(o.created_at)));
        if (b) { b.sales += Number(o.total_amount ?? 0); b.orders += 1; }
      }
      buckets = dayKeys.map((k) => ({ label: mdLabel(k), sales: dmap.get(k)!.sales, orders: dmap.get(k)!.orders }));
    }

    // 유입 경로(유입원 = utm_source ?? referrer ?? 직접/미상)
    const srcMap = new Map<string, { orders: number; sales: number }>();
    for (const o of rows) {
      const src = attributionLabel(toAttribution(o.attribution)) ?? "직접/미상";
      const cur = srcMap.get(src) ?? { orders: 0, sales: 0 };
      cur.orders += 1;
      cur.sales += Number(o.total_amount ?? 0);
      srcMap.set(src, cur);
    }
    const sources = Array.from(srcMap.entries())
      .map(([source, v]) => ({ source, orders: v.orders, sales: v.sales }))
      .sort((a, b) => b.sales - a.sales);

    // 신규 회원(기간)
    const { count: newMembers } = await supabase
      .from("profiles")
      .select("*", { count: "exact", head: true })
      .gte("created_at", startISO)
      .lt("created_at", endISO);

    // 상품 + 옵션(색상) 조합별 판매(기간)
    const { data: items } = await supabase
      .from("order_items")
      .select("product_name, variant_label, quantity, price, orders!inner(payment_status, created_at)")
      .eq("orders.payment_status", "paid")
      .gte("orders.created_at", startISO)
      .lt("orders.created_at", endISO);
    const poMap = new Map<string, { product: string; option: string | null; qty: number; revenue: number }>();
    for (const it of items ?? []) {
      const r = it as Record<string, unknown>;
      const product = String(r.product_name ?? "-");
      const option = r.variant_label ? String(r.variant_label) : null;
      const qty = Number(r.quantity ?? 0);
      const price = Number(r.price ?? 0);
      const k = `${product}||${option ?? ""}`;
      const cur = poMap.get(k) ?? { product, option, qty: 0, revenue: 0 };
      cur.qty += qty;
      cur.revenue += price * qty;
      poMap.set(k, cur);
    }
    const productOptions = Array.from(poMap.values())
      .sort((a, b) => b.qty - a.qty)
      .slice(0, 20);

    // 방문자(기간) — site_visits는 RLS로 함수 경유.
    let visitors = 0;
    try {
      const { data: vr } = await supabase.rpc("admin_visit_range", { p_start: startKst, p_end: endKst });
      visitors = Number((vr as { unique?: unknown } | null)?.unique ?? 0);
    } catch { /* 무시 */ }

    // 주간: 선택 주 포함 최근 4주 비교(한눈에) + 칩
    let weekChips: PeriodStats["weekChips"];
    if (g === "week") {
      const weekStarts = [addDaysKey(key, -21), addDaysKey(key, -14), addDaysKey(key, -7), key];
      const cmpStartISO = startISOofKst(weekStarts[0]);
      const cmpEndISO = startISOofKst(addDaysKey(key, 7));
      const { data: cmp } = await supabase
        .from("orders")
        .select("total_amount, created_at")
        .eq("payment_status", "paid")
        .gte("created_at", cmpStartISO)
        .lt("created_at", cmpEndISO);
      const wmap = new Map<string, number>();
      weekStarts.forEach((w) => wmap.set(w, 0));
      for (const o of (cmp ?? []) as { total_amount: unknown; created_at: unknown }[]) {
        const w = mondayKey(kstDateKey(String(o.created_at)));
        if (wmap.has(w)) wmap.set(w, wmap.get(w)! + Number(o.total_amount ?? 0));
      }
      weekChips = weekStarts.map((w) => ({
        key: w,
        label: `${mdLabel(w)}~${mdLabel(addDaysKey(w, 6))}`,
        sales: wmap.get(w)!,
        selected: w === key,
      }));
    }

    // 월간: 데이터가 있는 월 칩(첫 결제 주문 월 ~ 이번 달, 최대 24개)
    let monthChips: PeriodStats["monthChips"];
    if (g === "month") {
      const { data: first } = await supabase
        .from("orders")
        .select("created_at")
        .eq("payment_status", "paid")
        .order("created_at", { ascending: true })
        .limit(1);
      const firstISO = (first ?? [])[0]?.created_at as string | undefined;
      const firstMonth = firstISO ? kstDateKey(firstISO).slice(0, 7) : thisMonth;
      const chips: { key: string; label: string; selected: boolean }[] = [];
      let m = firstMonth;
      let guard = 0;
      while (m <= thisMonth && guard < 24) {
        chips.push({ key: m, label: `${Number(m.slice(5, 7))}월`, selected: m === key });
        m = addMonthsKey(m, 1);
        guard += 1;
      }
      // 선택한 달이 목록에 없으면(데이터 이전 달) 추가.
      if (!chips.some((c) => c.key === key)) {
        chips.unshift({ key, label: `${Number(key.slice(5, 7))}월`, selected: true });
      }
      monthChips = chips;
    }

    return {
      granularity: g, key, label, prevKey, nextKey,
      totalSales, orderCount, avgOrder, newMembers: newMembers ?? 0, visitors,
      buckets, productOptions, sources,
      ...(weekChips ? { weekChips } : {}),
      ...(monthChips ? { monthChips } : {}),
    };
  } catch {
    return empty;
  }
}

// ── 사이트 콘텐츠(팝업/공지바) 관리 (Phase 3-A) ─────────────
// 날짜 입력(datetime-local 'YYYY-MM-DDTHH:mm' 또는 빈값)을 ISO(KST)로.
function toTsOrNull(v: string | null): string | null {
  if (!v) return null;
  const s = v.trim();
  if (!s) return null;
  // 'YYYY-MM-DDTHH:mm' → KST로 간주
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s)) return `${s}:00+09:00`;
  return s;
}

export async function updateSiteSettings(input: SiteSettings): Promise<{ error?: string }> {
  try {
    const supabase = createServerSideClient();
    await requireAdmin(supabase);

    const marquee = (Array.isArray(input.marqueeItems) ? input.marqueeItems : [])
      .map((i) => ({
        text: String(i.text ?? "").slice(0, 200),
        href: String(i.href ?? "").slice(0, 500),
        action: i.action === "signup" ? "signup" : null,
        highlight: !!i.highlight,
      }))
      .filter((i) => i.text.trim().length > 0)
      .slice(0, 10);

    // 배송비: 0 이상 정수로 정규화(음수·소수·NaN 방어). 상한도 둔다(오입력 방지).
    const clampFee = (v: unknown, fallback: number) => {
      const n = Math.round(Number(v));
      if (!Number.isFinite(n) || n < 0) return fallback;
      return Math.min(n, 100_000_000);
    };

    const { error } = await supabase
      .from("site_settings")
      .update({
        marquee_items: marquee,
        popup_enabled: !!input.popupEnabled,
        popup_title: input.popupTitle?.slice(0, 200) || null,
        popup_body: input.popupBody?.slice(0, 2000) || null,
        popup_image_url: input.popupImageUrl?.slice(0, 1000) || null,
        popup_link_url: input.popupLinkUrl?.slice(0, 1000) || null,
        popup_link_label: input.popupLinkLabel?.slice(0, 100) || null,
        popup_starts_at: toTsOrNull(input.popupStartsAt),
        popup_ends_at: toTsOrNull(input.popupEndsAt),
        free_shipping_threshold: clampFee(input.freeShippingThreshold, 50000),
        shipping_base_fee: clampFee(input.shippingBaseFee, 3000),
        shipping_remote_fee: clampFee(input.shippingRemoteFee, 6000),
        sale_enabled: !!input.saleEnabled,
        sale_starts_at: toTsOrNull(input.saleStartsAt),
        sale_ends_at: toTsOrNull(input.saleEndsAt),
        sale_label: input.saleLabel?.slice(0, 40) || "",
      })
      .eq("id", "default");

    if (error) {
      logSupabaseError("updateSiteSettings", error);
      return { error: "저장에 실패했습니다." };
    }
    // 사이트 전역에 반영(레이아웃에서 읽음).
    revalidatePath("/", "layout");
    revalidatePath("/admin/content");
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : "오류가 발생했습니다." };
  }
}
