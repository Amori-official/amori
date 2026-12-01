"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useCartStore } from "@/store/cart";
import { useUIStore } from "@/store/ui";
import { useAuthStore } from "@/store/auth";
import { useWishlistStore } from "@/store/wishlist";
import { resolveVariant, isSplitAxisProduct } from "@/lib/resolve-variant";
import type { Product, ProductColor } from "@/lib/types";
import { trackMeta, productContent } from "@/lib/meta-pixel";
import { useSale } from "@/components/providers/sale-provider";
import { effectivePrice } from "@/lib/site";

interface Props {
  product: Product;
  initialColor?: string;
  /** 선물포장 애드온용 GIFT BOX 상품(없으면 체크박스 미노출) */
  giftBox?: Product | null;
  /** 상품명 아래에 노출할 한 줄 소개 */
  tagline?: string;
  /** 한 줄 소개 바로 아래에 삽입할 콘텐츠 (예: SIZE/SAFETY/CARE 아코디언) */
  belowTagline?: React.ReactNode;
  /** 선택 컬러가 바뀔 때마다 호출 (갤러리 등 외부 컴포넌트와 동기화용) */
  onColorChange?: (colorName: string) => void;
}

export default function CompProductInfo({ product, initialColor, giftBox, tagline, belowTagline, onColorChange }: Props) {
  const [qty, setQty] = useState(1);
  const [giftWrap, setGiftWrap] = useState(false);
  const [selectedColor, setSelectedColor] = useState<string | undefined>(
    initialColor ?? product.colors?.[0]?.name
  );
  const [selectedSize, setSelectedSize] = useState<string | undefined>(() => {
    const sizes = product.sizes;
    if (!sizes || sizes.length === 0) return undefined;
    // 조합형(종류·색상)은 품절이 아닌 첫 옵션으로 시작(전부 품절이면 첫 옵션).
    const combo = sizes.every((s) => s.name.includes(" · "));
    if (combo) {
      const inStock = sizes.find((s) => {
        const v = product.variants?.find((x) => x.optionName === s.name && x.isActive);
        return !(v && v.stock != null && v.stock <= 0);
      });
      return (inStock ?? sizes[0]).name;
    }
    return sizes[0].name;
  });

  // Meta 광고 전환 추적: 상품 상세 조회 (상품당 1회)
  const viewTrackedRef = useRef<string | null>(null);
  useEffect(() => {
    if (viewTrackedRef.current === product.id) return;
    viewTrackedRef.current = product.id;
    trackMeta("ViewContent", productContent(product, product.price));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product.id]);

  useEffect(() => {
    if (selectedColor) onColorChange?.(selectedColor);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedColor]);
  const { add } = useCartStore();
  const { setCartOpen, setAuthModalOpen, showToast } = useUIStore();
  const user = useAuthStore((s) => s.user);
  const { toggle: toggleWishlist, has: inWishlist } = useWishlistStore();
  const router = useRouter();

  // 색상/사이즈 조합에 실제로 대응하는 DB variant. 옵션 없는 상품은 항상 null.
  const hasVariants = (product.variants?.length ?? 0) > 0;
  const resolvedVariant = resolveVariant(product.variants, selectedColor, selectedSize);
  // 색상 전용 variant와 사이즈 전용 variant만 있고 조합형 variant가 없는 상품은
  // 하나의 variant_id로 색상+사이즈를 동시에 표현할 수 없어 주문 시 한쪽이 유실된다.
  // DB에 조합형 variant가 정비될 때까지 이 상품은 담기/구매 자체를 차단한다.
  const isSplitAxis = isSplitAxisProduct(product.variants);
  // variant가 있는 상품은 "선택 조합이 존재하지 않음" 또는 "품절/판매중지"를 기준으로 판단하고,
  // variant가 없는 상품은 기존과 동일하게 레거시 stock 필드를 기준으로 판단한다.
  const isSoldOut = hasVariants
    ? !resolvedVariant ||
      !resolvedVariant.isActive ||
      (resolvedVariant.stock != null && resolvedVariant.stock <= 0)
    : product.stock === 0;
  const isBlocked = isSplitAxis || isSoldOut;

  // 선택한 옵션(variant)에 개별 가격(price_override)이 있으면 그 가격을 우선 적용한다.
  // (예: 핸드타월 '구버전' 옵션 5,400원). 없으면 사이즈가격 → 상품 기본가 순.
  const displayPrice =
    resolvedVariant?.priceOverride ??
    (selectedSize
      ? (product.sizes?.find((s) => s.name === selectedSize)?.price ?? product.price)
      : product.price);
  const { active: saleActive, label: saleLabel } = useSale();
  // 상시 세일(alwaysOnSale) 상품은 전역 토글과 무관하게 세일가로 표시(쿠폰은 유지).
  const sale = effectivePrice(displayPrice, product.salePercent, saleActive || !!product.alwaysOnSale);

  // 옵션이 "종류 · 색상" 조합(세컨드 등)이면 2단(종류→색상)으로 나눠 보여준다.
  const comboOptions =
    (product.sizes?.length ?? 0) > 0 && product.sizes!.every((s) => s.name.includes(" · "));
  const parseOpt = (name: string) => {
    const i = name.indexOf(" · ");
    return i < 0 ? { type: name, color: "" } : { type: name.slice(0, i), color: name.slice(i + 3) };
  };
  const comboTypes = comboOptions
    ? Array.from(new Set(product.sizes!.map((s) => parseOpt(s.name).type)))
    : [];
  const selOpt = selectedSize ? parseOpt(selectedSize) : null;
  const comboColors =
    comboOptions && selOpt
      ? product.sizes!.filter((s) => parseOpt(s.name).type === selOpt.type).map((s) => parseOpt(s.name).color)
      : [];

  // 품절 판정(옵션별 재고). stock이 null이면 미추적=재고 있음, 0 이하면 품절.
  // 품절이어도 옵션은 선택자에 "품절"로 남겨 희소성을 보여준다(숨기지 않음).
  const isSizeSoldOut = (optionName: string) => {
    const v = product.variants?.find((x) => x.optionName === optionName && x.isActive);
    return !!v && v.stock != null && v.stock <= 0;
  };
  const isColorSoldOut = (colorName: string) => {
    const vs = product.variants?.filter((x) => x.colorName === colorName && x.isActive) ?? [];
    return vs.length > 0 && vs.every((x) => x.stock != null && x.stock <= 0);
  };
  // 조합형: 종류 전체 품절 여부 / 종류의 첫 '재고 있는' 색상(없으면 첫 색상).
  const isTypeSoldOut = (type: string) => {
    const opts = product.sizes?.filter((s) => parseOpt(s.name).type === type) ?? [];
    return opts.length > 0 && opts.every((s) => isSizeSoldOut(s.name));
  };
  const firstInStockOfType = (type: string): string | undefined => {
    const opts = product.sizes?.filter((s) => parseOpt(s.name).type === type) ?? [];
    return (opts.find((s) => !isSizeSoldOut(s.name)) ?? opts[0])?.name;
  };

  const stockLabel = () => {
    if (isSplitAxis) {
      return { text: "상품 옵션을 정비 중입니다. 잠시 후 다시 이용해 주세요.", color: "text-amber-600" };
    }
    if (hasVariants && !resolvedVariant) {
      return { text: "선택하신 옵션 조합은 판매하지 않습니다", color: "text-red-400" };
    }
    if (isSoldOut) return { text: "품절", color: "text-red-400" };
    if (!hasVariants && product.stock <= 5) return { text: `${product.stock}개 남음`, color: "text-amber-500" };
    return { text: "재고 있음", color: "text-green-600" };
  };

  // 선물포장 애드온: 체크 시 GIFT BOX를 별도 라인으로 1개 담는다(옵션 없음 → variantId null).
  const addGiftWrapIfChecked = () => {
    if (giftWrap && giftBox) add(giftBox, 1);
  };

  const handleAddToCart = () => {
    if (isBlocked) return;
    add(product, qty, selectedColor, selectedSize);
    addGiftWrapIfChecked();
    setCartOpen(true);
    showToast(
      giftWrap && giftBox
        ? `${product.name} · 기프트박스 포장이 장바구니에 담겼습니다.`
        : `${product.name}이(가) 장바구니에 담겼습니다.`
    );
  };

  const handleBuyNow = () => {
    if (isBlocked) return;
    // 먼저 장바구니에 담는다 — 비회원이 모달에서 "비회원으로 구매하기"를 눌러
    // /checkout으로 이동할 때 장바구니가 비어 /shop으로 튕기던 문제를 방지한다.
    add(product, qty, selectedColor, selectedSize);
    addGiftWrapIfChecked();
    if (!user) {
      setAuthModalOpen(true, "login");
      return;
    }
    router.push("/checkout?direct=true");
  };

  const stockInfo = stockLabel();

  // 컬러칩을 정상/구버전 두 줄로 분리(이름에 '구버전' 포함 여부로 판정).
  const isOldColor = (name: string) => name.includes("구버전");
  const normalColors = product.colors?.filter((c) => !isOldColor(c.name)) ?? [];
  const oldColors = product.colors?.filter((c) => isOldColor(c.name)) ?? [];
  const renderColorChip = (c: ProductColor) => {
    const so = isColorSoldOut(c.name);
    return (
      <button
        key={c.name}
        type="button"
        disabled={so}
        onClick={() => !so && setSelectedColor(c.name)}
        aria-label={so ? `${c.name} 품절` : c.name}
        aria-pressed={selectedColor === c.name}
        title={so ? `${c.name} (품절)` : c.name}
        className={`relative w-8 h-8 rounded-full border transition-all ${
          so
            ? "opacity-40 cursor-not-allowed border-brand-border"
            : selectedColor === c.name
              ? "border-brand-black ring-1 ring-brand-black ring-offset-2"
              : "border-brand-border hover:border-brand-gray-mid"
        }`}
        style={{ backgroundColor: c.hex }}
      >
        {so && (
          <span className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <span className="block w-[1.5px] h-9 bg-brand-gray-mid/80 rotate-45" />
          </span>
        )}
      </button>
    );
  };

  return (
    <div id="product-info" className="flex flex-col gap-5 px-0 lg:px-12 py-4 lg:py-10">
      {/* 카테고리 */}
      <p className="text-[14px] tracking-[0.3em] text-brand-gray-mid uppercase">
        {product.category}
      </p>

      {/* 제품명 */}
      <h1 className="text-2xl sm:text-3xl font-light tracking-[0.15em] text-brand-black uppercase">
        {product.name}
      </h1>

      {/* 한 줄 소개 */}
      {tagline && (
        <p className="text-xs text-brand-gray-mid tracking-wide">{tagline}</p>
      )}

      {belowTagline}

      {/* 가격 */}
      {sale.onSale ? (
        <div className="flex items-center gap-2.5 flex-wrap">
          {saleLabel && (
            <span className="text-[11px] tracking-widest bg-[#9f2d2d] text-white px-2 py-0.5">
              {saleLabel}
            </span>
          )}
          <span className="text-[13px] font-semibold text-white bg-[#9f2d2d] px-1.5 py-0.5 leading-none">
            {Math.round((1 - sale.price / sale.original) * 100)}%
          </span>
          <span className="text-base text-brand-gray-mid line-through">
            ₩{sale.original.toLocaleString("ko-KR")}
          </span>
          <span className="text-xl tracking-wide text-[#9f2d2d] font-medium">
            ₩{sale.price.toLocaleString("ko-KR")}
          </span>
        </div>
      ) : (
        <p className="text-xl tracking-wide">₩{displayPrice.toLocaleString("ko-KR")}</p>
      )}

      {/* 옵션이 "종류 · 색상" 조합이면 2단 드롭다운(종류 → 색상)으로 */}
      {comboOptions ? (
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <label className="text-[13px] tracking-widest text-brand-gray-mid">옵션 1 · 종류</label>
            <select
              value={selOpt?.type ?? ""}
              onChange={(e) => {
                const next = firstInStockOfType(e.target.value);
                if (next) setSelectedSize(next);
              }}
              className="h-11 border border-brand-border px-3 text-[14px] bg-white text-brand-black focus:outline-none focus:border-brand-black cursor-pointer"
            >
              {comboTypes.map((t) => {
                const so = isTypeSoldOut(t);
                return (
                  <option key={t} value={t} disabled={so}>
                    {t}{so ? " (품절)" : ""}
                  </option>
                );
              })}
            </select>
          </div>
          {/* 옵션2 색상 — 품절 색상도 보이게(중간선+품절), 선택은 재고 있는 것만 */}
          <div className="flex flex-col gap-1.5">
            <label className="text-[13px] tracking-widest text-brand-gray-mid">옵션 2 · 색상</label>
            <div className="flex flex-wrap gap-2">
              {comboColors.map((c) => {
                const full = `${selOpt?.type} · ${c}`;
                const so = selOpt ? isSizeSoldOut(full) : false;
                const selected = selOpt?.color === c;
                return (
                  <button
                    key={c}
                    type="button"
                    disabled={so}
                    onClick={() => !so && setSelectedSize(full)}
                    aria-pressed={selected}
                    className={`h-10 px-4 border text-[14px] tracking-wide transition-all ${
                      so
                        ? "border-brand-border text-brand-gray-mid line-through opacity-50 cursor-not-allowed"
                        : selected
                          ? "border-brand-black bg-brand-black text-white"
                          : "border-brand-border text-brand-black hover:border-brand-gray-mid"
                    }`}
                  >
                    {c}{so ? " (품절)" : ""}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      ) : (
        product.sizes &&
        product.sizes.length > 0 && (
          <div className="flex flex-col gap-2">
            <p className="text-[14px] tracking-widest text-brand-gray-mid">
              SIZE{selectedSize ? ` · ${selectedSize}` : ""}
            </p>
            <div className="flex flex-wrap gap-2">
              {product.sizes.map((s) => {
                const so = isSizeSoldOut(s.name);
                return (
                  <button
                    key={s.name}
                    type="button"
                    disabled={so}
                    onClick={() => !so && setSelectedSize(s.name)}
                    aria-pressed={selectedSize === s.name}
                    className={`h-10 px-4 border text-[14px] tracking-widest transition-all ${
                      so
                        ? "border-brand-border text-brand-gray-mid line-through opacity-50 cursor-not-allowed"
                        : selectedSize === s.name
                          ? "border-brand-black bg-brand-black text-white"
                          : "border-brand-border text-brand-black hover:border-brand-gray-mid"
                    }`}
                  >
                    {s.name}{so ? " 품절" : ""}
                  </button>
                );
              })}
            </div>
          </div>
        )
      )}

      {/* 평점 · 리뷰 바로가기 (클릭 시 하단 리뷰 섹션으로 스크롤) */}
      <button
        type="button"
        onClick={() =>
          document
            .getElementById("product-reviews")
            ?.scrollIntoView({ behavior: "smooth", block: "start" })
        }
        className="flex items-center gap-2 text-xs text-brand-gray-mid hover:text-brand-black transition-colors w-fit"
      >
        {(product.reviewCount ?? 0) > 0 ? (
          <>
            <span className="text-amber-400">{"★".repeat(Math.round(product.rating ?? 0))}</span>
            <span>{product.rating?.toFixed(1)}</span>
            <span>({product.reviewCount}개 리뷰)</span>
            <span className="underline underline-offset-2">리뷰 보기 →</span>
          </>
        ) : (
          <span className="underline underline-offset-2">리뷰 보기 →</span>
        )}
      </button>

      {/* 컬러 선택 — 정상 색상은 첫 줄, 구버전 색상은 둘째 줄로 분리 */}
      {product.colors && product.colors.length > 0 && (
        <div className="flex flex-col gap-2">
          <p className="text-[14px] tracking-widest text-brand-gray-mid">
            COLOR{selectedColor ? ` · ${selectedColor}` : ""}
          </p>
          <div className="flex flex-wrap gap-2">{normalColors.map(renderColorChip)}</div>
          {oldColors.length > 0 && (
            <div className="flex flex-col gap-1.5 mt-1">
              <p className="text-[12px] tracking-wide text-brand-gray-mid">
                구버전{" "}
                <span className="opacity-80">
                  (리뉴얼 전의 손수건입니다. 자세한 내용은 상세페이지를 확인해주세요.)
                </span>
              </p>
              <div className="flex flex-wrap gap-2">{oldColors.map(renderColorChip)}</div>
            </div>
          )}
        </div>
      )}

      {/* 재고 */}
      <p className={`text-xs tracking-wide ${stockInfo.color}`}>{stockInfo.text}</p>

      {/* 수량 */}
      {!isBlocked && (
        <div className="flex items-center gap-0 border border-brand-border w-fit">
          <button
            onClick={() => setQty((q) => Math.max(1, q - 1))}
            className="w-10 h-10 flex items-center justify-center text-lg hover:bg-brand-gray-light transition-colors"
          >
            −
          </button>
          <span className="w-12 text-center text-sm tracking-widest">{qty}</span>
          <button
            onClick={() => setQty((q) => Math.min(product.stock, q + 1))}
            className="w-10 h-10 flex items-center justify-center text-lg hover:bg-brand-gray-light transition-colors"
          >
            +
          </button>
        </div>
      )}

      {/* 선물포장 애드온 */}
      {giftBox && !isBlocked && (
        <label className="flex items-start gap-2.5 border border-brand-border px-3.5 py-3 cursor-pointer hover:border-brand-gray-mid transition-colors">
          <input
            type="checkbox"
            checked={giftWrap}
            onChange={(e) => setGiftWrap(e.target.checked)}
            className="mt-0.5 accent-brand-black w-4 h-4 shrink-0"
          />
          <span className="flex-1 text-[13px] tracking-wide leading-relaxed">
            <span className="text-brand-black">🎁 기프트박스 포장 추가</span>
            <span className="text-brand-gray-mid"> (+₩{giftBox.price.toLocaleString("ko-KR")})</span>
            <br />
            <span className="text-[12px] text-brand-gray-mid">
              기프트 박스와 쇼핑백에 정성껏 포장해 드립니다. 선물용 행택은 부착되며, 행택에 가격은 표기되지 않습니다.
            </span>
          </span>
        </label>
      )}

      {/* CTA 버튼 */}
      <div className="flex flex-col sm:flex-row gap-2 pt-2">
        <button
          onClick={handleAddToCart}
          disabled={isBlocked}
          className="flex-1 h-12 border border-brand-border-soft text-brand-black text-[14px] tracking-[0.2em]
            hover:bg-brand-fill hover:text-brand-black transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
        >
          {isBlocked ? "품절" : "장바구니 담기"}
        </button>
        <button
          onClick={handleBuyNow}
          disabled={isBlocked}
          className="flex-1 h-12 bg-brand-fill text-brand-black text-[14px] tracking-[0.2em]
            hover:bg-brand-gray-mid transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
        >
          바로 구매하기
        </button>
      </div>

      {/* 위시리스트 */}
      <button
        onClick={() => {
          toggleWishlist(product);
          showToast(inWishlist(product.id) ? "위시리스트에서 제거되었습니다." : "위시리스트에 추가되었습니다.");
        }}
        className="text-[14px] tracking-widest text-brand-gray-mid hover:text-brand-black transition-colors flex items-center gap-1.5"
      >
        <span>{inWishlist(product.id) ? "♥" : "♡"}</span>
        <span>{inWishlist(product.id) ? "위시리스트에서 제거" : "위시리스트에 추가"}</span>
      </button>

      {/* 무료배송 안내 */}
      <p className="text-[15px] text-brand-gray-mid tracking-wide">
        50,000원 이상 무료배송 · 제주/도서산간 추가 배송비 6,000원
      </p>
    </div>
  );
}
