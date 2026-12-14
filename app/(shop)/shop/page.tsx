// 60초마다 재검증
export const revalidate = 60;

import { Suspense } from "react";
import { getProducts } from "@/app/actions/products";
import { getSiteSettings } from "@/app/actions/site";
import { isSaleActive } from "@/lib/site";
import CompShopFilters from "@/components/comp-shop-filters";
import CompProductCard from "@/components/comp-product-card";
import type { Product } from "@/lib/types";

interface SearchParams {
  category?: string | string[];
  sort?: string | string[];
}

export default async function ShopPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const category =
    typeof searchParams.category === "string" ? searchParams.category : undefined;
  const sort =
    typeof searchParams.sort === "string" ? searchParams.sort : undefined;

  // 전체 게시 상품을 먼저 불러와 "상품이 있는 카테고리"만 탭에 노출한다
  // (빈 카테고리 숨김 — 카드사 심사 요구사항).
  const [everything, site] = await Promise.all([getProducts({ sort }), getSiteSettings()]);
  // SALE 탭 대상: 세컨드/클리어런스(상시 세일) + 세일 기간에 할인율이 걸린 상품.
  // 클리어런스 상품은 옵션가가 이미 세일가라 slug로 지정(이름/slug 바뀌면 여기 갱신).
  const CLEARANCE_SLUGS = ["blackfriday", "second", "special"];
  const saleActive = isSaleActive(site);
  // 상시 클리어런스(세컨드/B급 등): All·일반 카테고리에서 숨기고 SALE 탭에만 노출.
  const isClearance = (p: Product) => CLEARANCE_SLUGS.includes(p.slug);
  // SALE 탭에 담길 상품: 클리어런스 + (세일 기간) 할인 상품.
  const isOnSale = (p: Product) =>
    isClearance(p) || (saleActive && p.salePercent != null && p.salePercent > 0);
  const hasSale = everything.some(isOnSale);

  // 상품이 있는 카테고리만 탭에 노출(빈 카테고리 숨김 — 카드사 심사 요구).
  // 클리어런스 전용 상품은 제외해, 세컨드만 있는 카테고리 탭이 생기지 않게 한다.
  const availableCategories = Array.from(
    new Set(
      everything
        .filter((p) => !isClearance(p))
        .map((p) => p.category)
        .filter((c): c is string => !!c)
    )
  );

  const inCategory =
    category === "sale"
      ? everything.filter(isOnSale)
      : category && category !== "all"
        ? everything.filter((p) => p.category === category && !isClearance(p))
        : everything.filter((p) => !isClearance(p));
  // 출시예정(coming soon) 상품을 목록 맨 앞에 배치하고, 그 뒤로 일반 상품.
  const soon = inCategory.filter((p) => p.isComingSoon);
  const main = inCategory.filter((p) => !p.isComingSoon);
  const products = [...soon, ...main];

  return (
    <div className="pt-[60px] min-h-screen">
      {/* ── 헤더 ──────────────────────────────────────────── */}
      <section id="shop-header" className="px-4 sm:px-8 lg:px-16 pt-14 pb-2">
        <div className="flex items-end justify-between">
          <h1 className="text-4xl sm:text-5xl font-light tracking-[0.15em]">SHOP</h1>
          <p className="text-[14px] tracking-widest text-brand-gray-mid pb-1">
            {products.length}개 제품
          </p>
        </div>

        <Suspense fallback={null}>
          <CompShopFilters category={category} sort={sort} availableCategories={availableCategories} hasSale={hasSale} />
        </Suspense>
      </section>

      {/* ── 제품 그리드 ─────────────────────────────────────── */}
      <section
        id="shop-grid"
        className="px-4 sm:px-8 lg:px-16 py-10"
      >
        {products.length === 0 ? (
          <div className="flex items-center justify-center h-60 text-brand-gray-mid text-sm tracking-wide">
            해당 카테고리에 제품이 없습니다.
          </div>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-x-4 gap-y-12">
            {products.map((product) => (
              <CompProductCard key={product.id} product={product} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
