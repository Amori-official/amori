"use client";

import { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useCartStore } from "@/store/cart";
import { useUIStore } from "@/store/ui";
import { CARD_DEFAULT_IMAGE } from "@/lib/mock-data";
import type { Product } from "@/lib/types";
import { useSale } from "@/components/providers/sale-provider";
import { effectivePrice } from "@/lib/site";

interface Props {
  product: Product;
  comingSoon?: boolean;
}

export default function CompProductCard({ product, comingSoon }: Props) {
  const [selectedColor, setSelectedColor] = useState<string | undefined>(
    product.colors?.[0]?.name
  );
  const [hoveredImage, setHoveredImage] = useState<string | undefined>(undefined);
  const { add } = useCartStore();
  const { setCartOpen } = useUIStore();
  const { active: saleActive } = useSale();
  // 사이즈 상품은 최저가(from) 기준, 그 외는 기본가 기준으로 세일 계산.
  const isSized = !!product.sizes && product.sizes.length > 0;
  const basePrice = isSized ? Math.min(...product.sizes!.map((s) => s.price)) : product.price;
  const priceSuffix = isSized ? "~" : "";
  // 상시 세일(alwaysOnSale) 상품은 전역 토글과 무관하게 세일가로 표시(쿠폰은 유지).
  const sale = effectivePrice(basePrice, product.salePercent, saleActive || !!product.alwaysOnSale);
  const salePct = sale.onSale ? Math.round((1 - sale.price / sale.original) * 100) : 0;

  const displayImage = hoveredImage ?? CARD_DEFAULT_IMAGE[product.slug] ?? product.imageUrl;

  const isSoldOut = product.stock === 0 && !product.isComingSoon;
  const isComingSoon = comingSoon || product.isComingSoon;

  const href = isComingSoon
    ? "#"
    : selectedColor
      ? `/shop/${product.slug}?color=${encodeURIComponent(selectedColor)}`
      : `/shop/${product.slug}`;

  const handleQuickAdd = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    add(product, 1, selectedColor, product.sizes?.[0]?.name);
    setCartOpen(true);
  };

  const handleSelectColor = (e: React.MouseEvent, colorName: string) => {
    e.preventDefault();
    e.stopPropagation();
    setSelectedColor(colorName);
  };


  return (
    <Link
      href={href}
      className={`group block ${isComingSoon ? "opacity-50 cursor-default" : ""}`}
    >
      {/* 이미지 영역 */}
      <div className="aspect-[3/4] relative overflow-hidden bg-brand-gray-light">
        {displayImage && (
          <Image
            src={displayImage}
            alt={product.name}
            fill
            className="object-cover transition-transform duration-500 group-hover:scale-105"
          />
        )}

        {/* 비공개(미게시) 뱃지 — RLS상 관리자에게만 조회되는 상품. 쇼핑몰 미노출 상태를
            한눈에 구분하도록 좌상단에 표시한다. (undefined인 mock 상품에는 안 뜸) */}
        {product.isPublished === false && (
          <div className="absolute top-0 left-0 z-10 bg-brand-black/85 text-white text-[10px] tracking-[0.2em] px-2 py-1">
            비공개
          </div>
        )}

        {/* SOLD OUT 오버레이 */}
        {isSoldOut && (
          <div className="absolute inset-0 bg-white/60 flex items-center justify-center">
            <span className="text-[14px] tracking-[0.3em] text-brand-gray-mid">SOLD OUT</span>
          </div>
        )}

        {/* COMING SOON 오버레이 — 썸네일 전체를 어둡게 덮고 흰색 볼드 텍스트 */}
        {isComingSoon && (
          <div className="absolute inset-0 bg-black/60 flex items-center justify-center">
            <span className="text-white font-bold text-[14px] sm:text-[15px] tracking-[0.3em]">
              COMING SOON
            </span>
          </div>
        )}

        {/* 빠른 담기 버튼 (일반 상품만) */}
        {!isSoldOut && !isComingSoon && (
          <button
            onClick={handleQuickAdd}
            className="absolute bottom-0 inset-x-0 h-10 bg-brand-fill text-brand-black text-[11px] tracking-[0.2em]
              opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0
              transition-all duration-200 flex items-center justify-center gap-1.5"
          >
            <span>+</span>
            <span>빠른 담기</span>
          </button>
        )}
      </div>

      {/* 정보 */}
      <div className="mt-3 space-y-1.5">
        <div className="flex items-baseline justify-between gap-2">
          <p className="text-[14px] tracking-[0.2em] text-brand-black">{product.name}</p>
          {product.nameKo && (
            <p className="text-[13px] text-brand-gray-mid tracking-wide shrink-0">{product.nameKo}</p>
          )}
        </div>

        {/* 컬러 스와치 (선택 가능) */}
        {product.colors && product.colors.length > 0 && (
          <div className="flex gap-1.5 pt-0.5">
            {product.colors.map((c) => (
              <button
                key={c.name}
                type="button"
                title={c.name}
                aria-label={c.name}
                aria-pressed={selectedColor === c.name}
                onClick={(e) => handleSelectColor(e, c.name)}
                onMouseEnter={() => setHoveredImage(c.image)}
                onMouseLeave={() => setHoveredImage(undefined)}
                className={`w-3.5 h-3.5 rounded-full border transition-all ${
                  selectedColor === c.name
                    ? "border-brand-black ring-1 ring-brand-black ring-offset-1"
                    : "border-brand-border hover:border-brand-gray-mid"
                }`}
                style={{ backgroundColor: c.hex }}
              />
            ))}
          </div>
        )}

        {/* 가격 (출시예정 상품은 숨김) */}
        {isComingSoon ? (
          <p className="text-sm tracking-[0.2em] text-brand-gray-mid pt-0.5">COMING SOON</p>
        ) : (
          <div className="flex items-center justify-between pt-0.5 gap-2">
            {sale.onSale ? (
              <p className="text-sm flex items-center gap-1.5 flex-wrap min-w-0">
                <span className="text-[11px] font-semibold text-white bg-[#9f2d2d] px-1.5 py-0.5 leading-none">
                  {salePct}%
                </span>
                <span className="text-brand-gray-mid line-through text-[13px]">
                  ₩{sale.original.toLocaleString("ko-KR")}{priceSuffix}
                </span>
                <span className="text-[#9f2d2d] font-medium">
                  ₩{sale.price.toLocaleString("ko-KR")}{priceSuffix}
                </span>
              </p>
            ) : (
              <p className="text-sm">₩{basePrice.toLocaleString("ko-KR")}{priceSuffix}</p>
            )}
            {(product.reviewCount ?? 0) > 0 && (
              <p className="text-[14px] text-brand-gray-mid shrink-0">
                ★ {product.rating?.toFixed(1)} ({product.reviewCount})
              </p>
            )}
          </div>
        )}
      </div>
    </Link>
  );
}
