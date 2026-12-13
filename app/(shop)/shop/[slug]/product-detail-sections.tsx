import Image from "next/image";
import Link from "next/link";
import CompProductCard from "@/components/comp-product-card";
import { AccordionItem } from "./product-accordion";
import ProductReviews from "./product-reviews";
import type { Product, Review } from "@/lib/types";

interface Props {
  product: Product;
  reviews: Review[];
  relatedProducts: Product[];
  /** 배송 안내 문구 — 관리자 배송비 설정으로 서버에서 구성해 전달. */
  shippingText: string;
}

type DetailImage = NonNullable<Product["detailImages"]>[number];
type DetailRow = { type: "full" | "left" | "right" | "grid" | "text"; items: DetailImage[] };

const isText = (b: DetailImage) => b.blockType === "text";

// 텍스트 블록은 각자 한 행. 연속된 "grid" 이미지는 2단으로 짝지어 묶고,
// 나머지 이미지는 각자 한 행을 차지한다.
function groupDetailImages(images: DetailImage[]): DetailRow[] {
  const rows: DetailRow[] = [];
  let i = 0;
  while (i < images.length) {
    const img = images[i];
    if (isText(img)) {
      rows.push({ type: "text", items: [img] });
      i += 1;
      continue;
    }
    const layout = img.layout ?? "full";
    if (layout === "grid") {
      const next = images[i + 1];
      if (next && !isText(next) && (next.layout ?? "full") === "grid") {
        rows.push({ type: "grid", items: [img, next] });
        i += 2;
        continue;
      }
      rows.push({ type: "grid", items: [img] });
      i += 1;
      continue;
    }
    rows.push({ type: layout, items: [img] });
    i += 1;
  }
  return rows;
}

const PRE_PURCHASE_NOTES = `· 모니터·조명 환경에 따라 실제 컬러와 다소 차이가 있을 수 있습니다.\n· 사이즈는 실측 기준이며, 측정 방법에 따라 1~2cm의 오차가 있을 수 있습니다.`;

const sectionTitle = "text-base font-bold tracking-[0.25em] text-brand-black uppercase mb-8";

// 상세 이미지 1장 — 크기(width/height)가 있으면 next/image로 최적화, 없으면 네이티브 img로 안전 렌더.
function DetailImg({ img, sizes }: { img: DetailImage; sizes: string }) {
  if (img.width > 0 && img.height > 0) {
    return (
      <Image src={img.src} alt={img.alt} width={img.width} height={img.height} className="w-full h-auto" sizes={sizes} />
    );
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={img.src} alt={img.alt} className="w-full h-auto" loading="lazy" />;
}

// 이미지 밑 캡션
function DetailCaption({ text }: { text?: string }) {
  if (!text) return null;
  return (
    <p className="mt-2.5 text-[12px] sm:text-[13px] tracking-wide text-brand-gray-mid whitespace-pre-line leading-relaxed">
      {text}
    </p>
  );
}

// GAUZE BIB의 상세페이지 레이아웃을 상품 데이터 기반으로 일반화한 공통 섹션 모음.
// 각 섹션은 해당 데이터가 없으면 렌더링되지 않는다 — 빈 영역이나 안내 문구를 고객 화면에 노출하지 않기 위함.
export default function ProductDetailSections({ product, reviews, relatedProducts, shippingText }: Props) {
  return (
    <div className="border-t border-brand-border bg-brand-gray-light">
      {/* 리뉴얼/변경 공지 (상세 본문 최상단) */}
      {product.renewalNotice && (
        <RenewalNotice text={product.renewalNotice} images={product.renewalImages} />
      )}

      {/* 구성 상품 소개 (세컨드 등 여러 제품 묶음) — 정상 제품 사진 + 한 줄 설명 */}
      {product.lineup && product.lineup.length > 0 && (
        <section className="px-4 sm:px-8 lg:px-16 pt-16 lg:pt-20 pb-4">
          <p className={sectionTitle}>구성 상품</p>
          <p className="text-sm text-brand-gray-mid tracking-wide leading-7 mb-8 max-w-3xl">
            아모리의 제품들을 소개합니다. 정상 제품도 블랙프라이데이 기간 할인 중이니, 궁금하시다면 아래에서 각
            제품의 상세페이지를 확인해보세요.
          </p>
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
            {product.lineup.map((item) => {
              const inner = (
                <>
                  <div className="relative w-full aspect-[4/5] bg-brand-gray-light overflow-hidden">
                    <Image
                      src={item.image}
                      alt={item.title}
                      fill
                      className="object-cover transition-transform duration-500 group-hover:scale-105"
                      sizes="(min-width: 1024px) 30vw, 50vw"
                    />
                  </div>
                  <p className="mt-2.5 text-[14px] tracking-wide text-brand-black group-hover:underline underline-offset-2">
                    {item.title}
                  </p>
                  {item.desc && (
                    <p className="mt-0.5 text-[12px] sm:text-[13px] text-brand-gray-mid leading-5">{item.desc}</p>
                  )}
                </>
              );
              return item.href ? (
                <Link key={item.image} href={item.href} className="group flex flex-col">
                  {inner}
                </Link>
              ) : (
                <div key={item.image} className="group flex flex-col">
                  {inner}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* More Information 도입부 */}
      {product.detailIntro && (
        <section className="px-4 sm:px-8 lg:px-16 pt-16 lg:pt-20 pb-12">
          <p className={sectionTitle}>More Information</p>
          <p className="text-sm text-brand-gray-mid tracking-wide leading-9 max-w-3xl whitespace-pre-line">
            {product.detailIntro}
          </p>
        </section>
      )}

      {/* Our Story */}
      {product.brandStory && (
        <section className="px-4 sm:px-8 lg:px-16 pb-16 grid grid-cols-1 lg:grid-cols-2 gap-8 items-center">
          {product.storyImage && (
            <div className="relative aspect-[4/5] bg-brand-gray-light">
              <Image
                src={product.storyImage}
                alt={product.storyImageAlt ?? product.name}
                fill
                className="object-cover"
              />
            </div>
          )}
          <div className="flex flex-col gap-4">
            <p className={sectionTitle + " mb-0"}>Our Story</p>
            <p className="text-sm text-brand-gray-mid tracking-wide leading-9 max-w-2xl">
              {product.brandStory}
            </p>
          </div>
        </section>
      )}

      {/* Features */}
      {product.features && product.features.length > 0 && (
        <section className="px-4 sm:px-8 lg:px-16 pb-16">
          <p className={sectionTitle}>Features</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-8 gap-y-10">
            {product.features.map((f, i) => (
              <div key={f.label} className="flex flex-col gap-2.5">
                <p className="text-[13px] tracking-widest text-brand-gray-mid">
                  {String(i + 1).padStart(2, "0")}
                </p>
                <p className="text-[14px] tracking-widest text-brand-black">{f.label}</p>
                <p className="text-xs text-brand-gray-mid tracking-wide leading-7">
                  {product.certificationNumber && f.body.includes(product.certificationNumber) ? (
                    <>
                      {f.body.split(`(인증번호: ${product.certificationNumber})`)[0]}
                      <span className="font-bold text-brand-black">
                        (인증번호: {product.certificationNumber})
                      </span>
                    </>
                  ) : (
                    f.body
                  )}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 원단/대표 확대 이미지 (전체 폭) */}
      {product.materialDetailImage && (
        <section className="pb-16">
          <div className="relative w-full aspect-[16/9] lg:aspect-[21/9] bg-brand-gray-light">
            <Image
              src={product.materialDetailImage}
              alt={product.materialDetailImageAlt ?? `${product.name} 원단 확대`}
              fill
              className="object-cover"
            />
          </div>
        </section>
      )}

      {/* Details — 이미지별 layout(full/grid/left/right)에 따라 리듬감 있게 배치 */}
      {product.detailImages && product.detailImages.length > 0 && (
        <section className="px-4 sm:px-8 lg:px-16 pb-16">
          <p className={sectionTitle}>Details</p>
          <div className="flex flex-col gap-6 lg:gap-10">
            {groupDetailImages(product.detailImages).map((row, i) => {
              if (row.type === "text") {
                return (
                  <p
                    key={i}
                    className="max-w-2xl mx-auto text-center text-[14px] sm:text-[15px] tracking-wide leading-loose text-brand-black whitespace-pre-line py-6 sm:py-10"
                  >
                    {row.items[0].caption}
                  </p>
                );
              }

              if (row.type === "grid") {
                return (
                  <div key={i} className="grid grid-cols-2 gap-4 sm:gap-6">
                    {row.items.map((img) => (
                      <div key={img.src}>
                        <div className="relative w-full bg-brand-gray-light">
                          <DetailImg img={img} sizes="(min-width: 1024px) 40vw, 50vw" />
                        </div>
                        <DetailCaption text={img.caption} />
                      </div>
                    ))}
                  </div>
                );
              }

              const img = row.items[0];

              if (row.type === "left" || row.type === "right") {
                return (
                  <div key={i} className={`flex flex-col ${row.type === "right" ? "items-end" : "items-start"}`}>
                    <div className="w-full sm:w-[68%] lg:w-[60%]">
                      <div className="relative w-full bg-brand-gray-light">
                        <DetailImg img={img} sizes="(min-width: 1024px) 60vw, 68vw" />
                      </div>
                      <DetailCaption text={img.caption} />
                    </div>
                  </div>
                );
              }

              return (
                <div key={i}>
                  <div className="relative w-full bg-brand-gray-light">
                    <DetailImg img={img} sizes="100vw" />
                  </div>
                  <DetailCaption text={img.caption} />
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 컬러 소개 + 색상별 단독 컷 (한 줄 3장, 마지막 1장은 우측 정렬) */}
      {product.colors && product.colors.length > 0 && (
        <section className="px-4 sm:px-8 lg:px-16 pb-16">
          <p className={sectionTitle}>{product.colorSectionTitle ?? "Colors"}</p>
          {product.colorDescription && (
            <p className="text-sm text-brand-gray-mid tracking-wide leading-8 max-w-3xl mb-6">
              {product.colorDescription}
            </p>
          )}
          <div className="flex flex-wrap gap-2 mb-8">
            {product.colors.map((c) => (
              <span
                key={c.name}
                className="flex items-center gap-1.5 text-[13px] tracking-wide text-brand-gray-mid border border-brand-border px-2.5 py-1"
              >
                <span
                  className="w-3 h-3 rounded-full border border-brand-border"
                  style={{ backgroundColor: c.hex }}
                />
                {c.name}
              </span>
            ))}
          </div>
          {(() => {
            const withImg = product.colors.filter((c) => c.image);
            if (withImg.length === 0) return null;
            const lastAlone = withImg.length % 3 === 1;
            return (
              <div className="grid grid-cols-3 gap-2 sm:gap-4">
                {withImg.map((c, i) => (
                  <figure
                    key={c.name}
                    className={lastAlone && i === withImg.length - 1 ? "col-start-3" : ""}
                  >
                    <div className="relative aspect-[4/3] bg-brand-gray-light overflow-hidden">
                      <Image
                        src={c.image as string}
                        alt={`${product.name} ${c.name}`}
                        fill
                        className="object-cover"
                        sizes="(min-width: 1024px) 30vw, 33vw"
                      />
                    </div>
                    <figcaption className="mt-1.5 text-[11px] sm:text-[12px] tracking-wide text-brand-gray-mid text-center">
                      {c.name}
                    </figcaption>
                  </figure>
                ))}
              </div>
            );
          })()}
        </section>
      )}

      {/* 모바일 전용 아코디언: 제품 정보 / 배송 및 교환 / 구매 전 확인사항
          (사이즈·세탁 및 관리는 히어로 영역의 SIZE/CARE 아코디언과 중복되어 제외) */}
      <section className="lg:hidden px-4 sm:px-8 py-6 bg-white">
        {product.material && <AccordionItem title="제품 정보">{product.material}</AccordionItem>}
        {/* TODO: 교환 가능 기간·배송비 부담 기준 등 세부 정책 미확정 — 확정 후 보강, 우선 배송·반품 안내 페이지로 연결 */}
        <AccordionItem title="배송 및 교환">
          {shippingText}
          {"\n\n"}
          자세한 배송·반품 정책은 배송·반품 안내 페이지를 확인해 주세요.
        </AccordionItem>
        <AccordionItem title="구매 전 확인사항">{PRE_PURCHASE_NOTES}</AccordionItem>
      </section>

      {/* You May Also Like */}
      {relatedProducts.length > 0 && (
        <section className="px-4 sm:px-8 lg:px-16 pb-16">
          <p className={sectionTitle}>You May Also Like</p>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-10">
            {relatedProducts.map((p) => (
              <CompProductCard key={p.id} product={p} />
            ))}
          </div>
        </section>
      )}

      {/* Reviews */}
      <section id="product-reviews" className="scroll-mt-20 border-t border-brand-border px-4 sm:px-8 lg:px-16 py-16">
        <ProductReviews reviews={reviews} productId={product.id} />
      </section>
    </div>
  );
}

// 강조 마크업: *...* → 짙은 빨강. 리뉴얼 등 강조 부분에 사용.
function renderEmphasis(text: string) {
  return text.split(/(\*[^*]+\*)/g).map((part, i) =>
    part.startsWith("*") && part.endsWith("*") && part.length > 2 ? (
      <span key={i} className="text-red-800 font-semibold">
        {part.slice(1, -1)}
      </span>
    ) : (
      <span key={i}>{part}</span>
    )
  );
}

// 상세 본문 최상단 리뉴얼/변경 공지 — 세련된 가운데 정렬 박스(반투명 배경) + 비교 이미지.
function RenewalNotice({
  text,
  images,
}: {
  text: string;
  images?: { src: string; alt: string }[];
}) {
  const nl = text.indexOf("\n");
  const heading = (nl === -1 ? text : text.slice(0, nl)).trim();
  const body = (nl === -1 ? "" : text.slice(nl + 1)).trim();

  return (
    <section className="px-4 sm:px-8 lg:px-16 pt-16 lg:pt-20 pb-4">
      <div className="max-w-2xl mx-auto bg-white/45 border border-white/60 shadow-sm px-6 sm:px-12 py-10 text-center backdrop-blur-[2px]">
        <p className="text-[11px] tracking-[0.4em] text-brand-gray-mid uppercase mb-5">
          Renewal Notice
        </p>
        {heading && (
          <h3 className="text-lg sm:text-xl tracking-wide text-brand-black mb-5">
            {renderEmphasis(heading)}
          </h3>
        )}
        <div className="w-10 h-px bg-brand-border mx-auto mb-6" />
        {body && (
          <p className="text-sm text-brand-gray-mid tracking-wide leading-8 whitespace-pre-line">
            {renderEmphasis(body)}
          </p>
        )}
        {images && images.length > 0 &&
          (images.length > 2 ? (
            // 3장 이상: 2단 그리드로 한눈에(설명이 이미지에 포함된 경우를 위해 캡션 없음, 모바일도 2열)
            <div className="mt-8 grid grid-cols-2 gap-3 sm:gap-4">
              {images.map((img) => (
                <div key={img.src} className="relative w-full bg-brand-gray-light">
                  <Image
                    src={img.src}
                    alt={img.alt}
                    width={1000}
                    height={1000}
                    className="w-full h-auto"
                    sizes="(min-width: 768px) 320px, 50vw"
                  />
                </div>
              ))}
            </div>
          ) : (
            <div className="mt-8 flex flex-col gap-6">
              {images.map((img) => (
                <figure key={img.src}>
                  <div className="relative w-full bg-brand-gray-light">
                    <Image
                      src={img.src}
                      alt={img.alt}
                      width={1500}
                      height={1000}
                      className="w-full h-auto"
                      sizes="(min-width: 768px) 640px, 100vw"
                    />
                  </div>
                  {img.alt && (
                    <figcaption className="mt-2.5 text-[12px] sm:text-[13px] text-brand-gray-mid tracking-wide">
                      {img.alt}
                    </figcaption>
                  )}
                </figure>
              ))}
            </div>
          ))}
      </div>
    </section>
  );
}
