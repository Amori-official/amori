"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  setProductPublished,
  setVariantActive,
  setProductStock,
  setProductCategory,
  setProductSalePercent,
  setProductAlwaysOnSale,
  setProductComingSoon,
  deleteProduct,
  type AdminProduct,
} from "@/app/actions/admin";

export default function ProductsAdminClient({ products }: { products: AdminProduct[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // 카테고리 입력 자동완성용 — 기존 상품들의 카테고리 모음.
  const categoryOptions = Array.from(
    new Set(products.map((p) => p.category).filter((c): c is string => !!c))
  ).sort();

  const togglePublished = (p: AdminProduct) => {
    setBusyId(p.id);
    setError(null);
    startTransition(async () => {
      const res = await setProductPublished(p.id, !p.isPublished);
      setBusyId(null);
      if (res.error) setError(res.error);
      else router.refresh();
    });
  };

  const toggleComingSoon = (p: AdminProduct) => {
    setBusyId(p.id);
    setError(null);
    startTransition(async () => {
      const res = await setProductComingSoon(p.id, !p.isComingSoon);
      setBusyId(null);
      if (res.error) setError(res.error);
      else router.refresh();
    });
  };

  const handleDelete = (p: AdminProduct) => {
    if (
      !confirm(
        `'${p.name}' 상품을 삭제하시겠습니까?\n이미지·옵션·리뷰가 함께 삭제됩니다. (기존 주문 내역은 보존됩니다)\n되돌릴 수 없습니다.`
      )
    )
      return;
    setBusyId(p.id);
    setError(null);
    startTransition(async () => {
      const res = await deleteProduct(p.id);
      setBusyId(null);
      if (res.error) setError(res.error);
      else router.refresh();
    });
  };

  const toggleVariant = (variantId: string, next: boolean) => {
    setBusyId(variantId);
    setError(null);
    startTransition(async () => {
      const res = await setVariantActive(variantId, next);
      setBusyId(null);
      if (res.error) setError(res.error);
      else router.refresh();
    });
  };

  return (
    <div className="p-6 sm:p-8">
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-baseline gap-3">
          <h2 className="text-[14px] tracking-[0.3em]">상품 관리</h2>
          <span className="text-[13px] text-brand-gray-mid tracking-wide">총 {products.length}개</span>
        </div>
        <Link
          href="/admin/products/new"
          className="px-4 h-9 flex items-center bg-brand-black text-white text-[13px] tracking-widest hover:bg-brand-gray-mid transition-colors"
        >
          + 새 상품 등록
        </Link>
      </div>

      {error && (
        <p className="mb-4 text-[13px] text-red-500 tracking-wide border border-red-200 bg-red-50 px-3 py-2">
          {error}
        </p>
      )}

      {products.length === 0 ? (
        <div className="py-20 text-center text-brand-gray-mid text-sm tracking-wide">
          등록된 상품이 없습니다.
        </div>
      ) : (
        <ul className="space-y-3">
          {products.map((p) => (
            <li key={p.id} className="border border-brand-border p-4 sm:p-5">
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="text-sm font-medium tracking-wide">{p.name}</p>
                    {p.nameKo && (
                      <span className="text-[13px] text-brand-gray-mid">{p.nameKo}</span>
                    )}
                    <StatusBadge published={p.isPublished} />
                    {p.isComingSoon && (
                      <span className="text-[12px] px-2 py-0.5 rounded-full bg-amber-50 text-amber-600">출시예정</span>
                    )}
                    {p.stock === 0 && (
                      <span className="text-[12px] px-2 py-0.5 rounded-full bg-red-50 text-red-500">품절</span>
                    )}
                  </div>
                  <p className="text-[13px] text-brand-gray-mid mt-1">
                    {p.category ?? "-"} · ₩{p.price.toLocaleString("ko-KR")}
                    {p.salePercent != null && p.salePercent > 0 && (
                      <span className="text-red-600">
                        {" "}→ 세일 {p.salePercent}%(₩
                        {Math.round((p.price * (100 - p.salePercent)) / 100).toLocaleString("ko-KR")})
                      </span>
                    )}
                    {p.alwaysOnSale && (
                      <span className="text-[11px] text-red-600 font-medium">{" "}· 상시세일</span>
                    )}
                    {" "}· 재고 {p.stock.toLocaleString("ko-KR")} · /{p.slug}
                  </p>
                </div>

                <div className="shrink-0 flex items-center gap-2">
                  <Link
                    href={`/admin/products/${p.id}`}
                    className="px-4 h-9 flex items-center border border-brand-border text-[13px] tracking-widest text-brand-black hover:bg-brand-gray-light transition-colors"
                  >
                    수정
                  </Link>
                  <button
                    type="button"
                    onClick={() => togglePublished(p)}
                    disabled={pending && busyId === p.id}
                    className={`px-4 h-9 text-[13px] tracking-widest transition-colors disabled:opacity-50 ${
                      p.isPublished
                        ? "border border-brand-border text-brand-gray-mid hover:border-brand-black hover:text-brand-black"
                        : "bg-brand-black text-white hover:bg-brand-gray-mid"
                    }`}
                  >
                    {p.isPublished ? "게시 내리기" : "게시하기"}
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleComingSoon(p)}
                    disabled={pending && busyId === p.id}
                    title="켜면 목록엔 보이지만 상세·구매는 막힙니다"
                    className={`px-4 h-9 text-[13px] tracking-widest transition-colors disabled:opacity-50 ${
                      p.isComingSoon
                        ? "bg-amber-500 text-white hover:bg-amber-600"
                        : "border border-brand-border text-brand-gray-mid hover:border-brand-black hover:text-brand-black"
                    }`}
                  >
                    {p.isComingSoon ? "출시하기" : "출시예정"}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(p)}
                    disabled={pending && busyId === p.id}
                    className="px-4 h-9 border border-red-300 text-red-500 text-[13px] tracking-widest hover:bg-red-50 transition-colors disabled:opacity-50"
                  >
                    삭제
                  </button>
                </div>
              </div>

              {/* 재고 · 카테고리 수정 */}
              <InventoryEditor product={p} categoryOptions={categoryOptions} onDone={() => router.refresh()} />

              {/* 옵션(변형) 품절 토글 */}
              {p.variants.length > 0 && (
                <div className="mt-3 pt-3 border-t border-brand-border">
                  <p className="text-[12px] tracking-widest text-brand-gray-mid mb-2">
                    옵션 ({p.variants.length})
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {p.variants.map((v) => {
                      const label = [v.colorName, v.optionName].filter(Boolean).join(" · ") || "기본";
                      const outOfStock = v.stock != null && v.stock <= 0;
                      return (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => toggleVariant(v.id, !v.isActive)}
                          disabled={pending && busyId === v.id}
                          title={v.isActive ? "클릭 시 품절 처리" : "클릭 시 판매 재개"}
                          className={`px-3 h-8 text-[12px] tracking-wide border transition-colors disabled:opacity-50 ${
                            !v.isActive
                              ? "border-red-200 bg-red-50 text-red-500 line-through"
                              : outOfStock
                                ? "border-amber-300 bg-amber-50 text-amber-700"
                                : "border-brand-border text-brand-black hover:bg-brand-gray-light"
                          }`}
                        >
                          {label}
                          {v.stock != null && <span className="ml-1 opacity-70">· {v.stock}개</span>}
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-[12px] text-brand-gray-mid mt-2">
                    옵션을 클릭하면 판매/품절이 전환됩니다. (빨간 취소선=품절 처리, 노란색=재고 0) · 옵션별 재고·가격은
                    &lsquo;수정&rsquo;에서 입력하세요.
                  </p>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// 상품별 재고·카테고리 인라인 수정.
function InventoryEditor({
  product,
  categoryOptions,
  onDone,
}: {
  product: AdminProduct;
  categoryOptions: string[];
  onDone: () => void;
}) {
  const [stock, setStock] = useState(String(product.stock));
  const [category, setCategory] = useState(product.category ?? "");
  const [salePercentInput, setSalePercentInput] = useState(
    product.salePercent != null && product.salePercent > 0 ? String(product.salePercent) : ""
  );
  const [alwaysOnSale, setAlwaysOnSale] = useState(product.alwaysOnSale);
  const [pending, startTransition] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const stockChanged = stock.trim() !== "" && Number(stock) !== product.stock;
  const categoryChanged = category.trim() !== (product.category ?? "");
  const salePercentParsed = salePercentInput.trim() === "" ? null : Number(salePercentInput);
  const salePercentChanged = salePercentParsed !== (product.salePercent ?? null);
  const alwaysOnSaleChanged = alwaysOnSale !== product.alwaysOnSale;
  const dirty = stockChanged || categoryChanged || salePercentChanged || alwaysOnSaleChanged;

  const save = () => {
    setErr(null);
    setMsg(null);
    startTransition(async () => {
      if (stockChanged) {
        const res = await setProductStock(product.id, Number(stock));
        if (res.error) {
          setErr(res.error);
          return;
        }
      }
      if (categoryChanged) {
        const res = await setProductCategory(product.id, category);
        if (res.error) {
          setErr(res.error);
          return;
        }
      }
      if (salePercentChanged) {
        const res = await setProductSalePercent(product.id, salePercentParsed);
        if (res.error) {
          setErr(res.error);
          return;
        }
      }
      if (alwaysOnSaleChanged) {
        const res = await setProductAlwaysOnSale(product.id, alwaysOnSale);
        if (res.error) {
          setErr(res.error);
          return;
        }
      }
      setMsg("저장되었습니다.");
      onDone();
    });
  };

  return (
    <div className="mt-3 pt-3 border-t border-brand-border">
      <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
        <label className="flex flex-col gap-1">
          <span className="text-[12px] tracking-widest text-brand-gray-mid">재고</span>
          <input
            type="number"
            inputMode="numeric"
            min={0}
            value={stock}
            onChange={(e) => setStock(e.target.value.replace(/[^0-9]/g, ""))}
            className="h-9 w-24 border border-brand-border px-2 text-[13px] focus:outline-none focus:border-brand-black"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[12px] tracking-widest text-brand-gray-mid">
            세일 할인율(%)
            {salePercentParsed && salePercentParsed > 0
              ? ` → ₩${Math.round((product.price * (100 - salePercentParsed)) / 100).toLocaleString("ko-KR")}`
              : ""}
          </span>
          <input
            type="number"
            inputMode="numeric"
            min={0}
            max={100}
            value={salePercentInput}
            onChange={(e) => setSalePercentInput(e.target.value.replace(/[^0-9]/g, "").slice(0, 3))}
            placeholder="세일 제외"
            className="h-9 w-28 border border-brand-border px-2 text-[13px] focus:outline-none focus:border-brand-black"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[12px] tracking-widest text-brand-gray-mid">상시 세일</span>
          <span className="flex h-9 items-center gap-1.5">
            <input
              type="checkbox"
              checked={alwaysOnSale}
              onChange={(e) => setAlwaysOnSale(e.target.checked)}
              className="h-4 w-4 accent-brand-black"
            />
            <span className="text-[13px] text-brand-black">항상 할인 적용</span>
          </span>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[12px] tracking-widest text-brand-gray-mid">카테고리</span>
          <input
            list="admin-category-options"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            placeholder="미분류"
            className="h-9 w-44 border border-brand-border px-2 text-[13px] focus:outline-none focus:border-brand-black"
          />
        </label>
        <datalist id="admin-category-options">
          {categoryOptions.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
        <button
          type="button"
          onClick={save}
          disabled={!dirty || pending}
          className="h-9 px-4 bg-brand-black text-white text-[13px] tracking-widest hover:bg-brand-gray-mid transition-colors disabled:opacity-40"
        >
          {pending ? "저장 중..." : "저장"}
        </button>
        {msg && <span className="text-[12px] text-green-600">{msg}</span>}
        {err && <span className="text-[12px] text-red-500">{err}</span>}
      </div>
      <p className="text-[12px] text-brand-gray-mid mt-2">
        재고를 0으로 두면 상품이 &lsquo;품절&rsquo;로 표시됩니다. 세일 할인율(%)은 비우면 세일 제외,
        입력하면 각 옵션 가격에서 그 비율만큼 할인됩니다. (예: 10 → 10% 할인, 사이즈별 가격이 달라도 각각 적용)
        {" "}평소에는 세일 기간(콘텐츠 관리에서 설정)에만 적용되지만, <b>&lsquo;상시 세일&rsquo;</b>을 켜면 세일 기간과
        무관하게 이 상품만 항상 할인가로 노출됩니다. 전역 세일과 달리 <b>쿠폰도 함께 사용</b>할 수 있어 재고 소진
        세일에 적합합니다. (재고 0이 되면 자동 품절)
      </p>
    </div>
  );
}

function StatusBadge({ published }: { published: boolean }) {
  return (
    <span
      className={`text-[12px] px-2 py-0.5 rounded-full ${
        published ? "bg-green-50 text-green-600" : "bg-gray-100 text-gray-500"
      }`}
    >
      {published ? "게시 중" : "미게시"}
    </span>
  );
}
