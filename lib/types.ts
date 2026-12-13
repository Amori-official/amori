export interface ProductColor {
  name: string;
  hex: string;
  image?: string;
}

export interface ProductSize {
  name: string;
  price: number;
}

/** DB product_variants 행 1개를 그대로 반영한 원본 variant. colors/sizes는 이 배열에서 파생된 뷰일 뿐, 실제 주문 시 variant_id 결정은 반드시 이 배열을 근거로 한다 */
export interface ProductVariant {
  id: string;
  colorName?: string;
  colorHex?: string;
  optionName?: string;
  imageUrl?: string;
  priceOverride?: number;
  isActive: boolean;
  /** 옵션별 재고. null=재고 미추적(무제한), 0=품절 */
  stock?: number | null;
}

export interface Product {
  id: string;
  slug: string;
  name: string;
  nameKo?: string;
  description: string;
  shortDescription?: string;
  /** 사이즈별 가격 차이가 없는 상품의 기본가. sizes가 있으면 sizes[].price가 실제 판매가로 우선 적용됨 */
  price: number;
  /** 상품별 세일 할인율(%). 세일 기간(site_settings)에 활성이면 각 옵션 가격에 적용. null/0이면 세일 제외 */
  salePercent?: number | null;
  /** 상시 세일. true면 전역 세일 토글과 무관하게 salePercent가 상시 적용된다(할인 뱃지+취소선). 전역 세일과 달리 쿠폰은 계속 사용 가능(067) */
  alwaysOnSale?: boolean;
  imageUrl: string | null;
  images: string[];
  colors?: ProductColor[];
  /** 사이즈별로 가격이 다른 상품에만 사용 (예: FLOWER POUCH S/L). 없으면 기존처럼 단일 가격(price)만 사용 */
  sizes?: ProductSize[];
  /** DB product_variants 원본 목록. 장바구니 담기/주문 시 실제 variant UUID를 결정하는 유일한 근거 */
  variants?: ProductVariant[];
  category: string;
  stock: number;
  isComingSoon?: boolean;
  /** 쇼핑몰 공개 여부. RLS상 미공개 상품은 관리자에게만 조회되므로, 카드에서 '비공개' 뱃지 표시용. */
  isPublished?: boolean;
  material?: string;
  sizeGuide?: string;
  careInstructions?: string;
  detailIntro?: string;
  /** 상세 본문 최상단에 노출할 리뉴얼/변경 공지 (있을 때만 표시) */
  renewalNotice?: string;
  /** 리뉴얼 공지 박스에 함께 노출할 비교 이미지 */
  renewalImages?: { src: string; alt: string }[];
  tagline?: string;
  features?: { label: string; body: string }[];
  brandStory?: string;
  /** Our Story 섹션에 브랜드 스토리와 함께 노출할 이미지 */
  storyImage?: string;
  storyImageAlt?: string;
  /** 원단/대표 확대 이미지 (전체 폭 배너) */
  materialDetailImage?: string;
  materialDetailImageAlt?: string;
  /** Details 섹션 블록 목록 (이미지 + 중간 텍스트). display_order 순. */
  /** blockType "image": layout(full/left/right/grid)로 배치. "grid"는 연속 두 장이 2단으로 묶임.
   *  blockType "text": 이미지 없이 caption을 설명 문단으로 렌더링. */
  detailImages?: {
    src: string;
    alt: string;
    width: number;
    height: number;
    layout?: "full" | "grid" | "left" | "right";
    caption?: string;
    blockType?: "image" | "text";
  }[];
  /** 컬러 소개 섹션 (예: "7 Colors") */
  colorSectionTitle?: string;
  colorDescription?: string;
  colorSectionImage?: string;
  colorSectionImageAlt?: string;
  /** 실제 KC 인증번호. 없으면 SAFETY CERTIFICATION 영역 자체를 숨김 */
  certificationNumber?: string;
  /** 인증 아코디언 본문을 기본 템플릿 대신 완전히 교체하고 싶을 때만 사용 */
  certificationText?: string;
  /** SIZE/SAFETY CERTIFICATION/CARE 외 상품별 추가 아코디언 항목 */
  accordionItems?: { title: string; content: string }[];
  /** 구성 상품 소개(세컨드 등 여러 제품을 한 상품으로 파는 경우) — 사진+이름+한줄설명(+링크) */
  lineup?: { image: string; title: string; desc: string; href?: string }[];
  /** You May Also Like에 노출할 관련 상품 slug (표시 순서 그대로) */
  relatedProductSlugs?: string[];
  /** 상단 갤러리 images[] 순서에 대응하는 alt 텍스트 */
  imageAlts?: string[];
  /** 대표 이미지 alt에 쓰이는 한국어 명사구 (예: "아기 거즈빕") */
  imageAltSubject?: string;
  /** 스냅·지퍼·끈 등 부자재 정보. 해당 사항 없는 상품(SPREAD 등)은 비워두면 UI에 노출되지 않음 — 현재 렌더링 미구현, 데이터만 보관 */
  hardwareInfo?: string;
  rating?: number;
  reviewCount?: number;
  createdAt: string;
}

export interface CartItem {
  product: Product;
  quantity: number;
  selectedColor?: string;
}

export interface OrderItem {
  productId: string;
  productName: string;
  /** 옵션명(예: 색상) — order_items.variant_label */
  variantLabel?: string | null;
  quantity: number;
  price: number;
}

export interface Order {
  id: string;
  /** 실제 주문 레코드 UUID (취소/반품 액션용). id는 표시용 주문번호. */
  orderId: string;
  userId: string;
  items: OrderItem[];
  totalAmount: number;
  // 고객에게 보여줄 주문 흐름:
  // pending(결제대기) → confirmed(주문확인중) → preparing(배송준비중)
  // → shipped(배송중) → delivered(배송완료) → completed(구매확정) / cancelled(취소)
  status:
    | "pending"
    | "confirmed"
    | "preparing"
    | "shipped"
    | "delivered"
    | "completed"
    | "cancelled";
  /** 원시 상태 (버튼 조건 판단용) */
  fulfillmentStatus: string;
  paymentStatus: string;
  returnStatus: string | null;
  /** 택배사명 (예: CJ대한통운). 송장 입력 전에는 null */
  courier?: string | null;
  /** 운송장 번호. 입력되면 마이페이지 상태가 '배송준비중'→'배송중'으로 바뀜 */
  trackingNumber?: string | null;
  shippingAddress: ShippingAddress;
  giftWrapping?: boolean;
  giftMessage?: string;
  createdAt: string;
}

export interface ShippingAddress {
  name: string;
  phone: string;
  zipCode: string;
  address: string;
  addressDetail: string;
}

export interface Review {
  id: string;
  productId: string;
  userId: string;
  userName: string;
  rating: number;
  content: string;
  /** 사진/영상 공개 URL 목록 */
  images: string[];
  createdAt: string;
}

export interface User {
  id: string;
  email: string;
  name: string | null;
  phone: string | null;
  createdAt: string;
}
