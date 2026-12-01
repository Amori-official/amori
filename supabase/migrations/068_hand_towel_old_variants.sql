-- ============================================================
-- 068_hand_towel_old_variants.sql — 핸드타월 '구버전' 옵션 3색 추가 + 재고 채우기
-- ============================================================
-- 배경: 블프(blackfriday, 비공개) 상품에 있던 핸드타월(구버전) 재고를
--       정상 핸드타월(hand-towel) 상품의 '구버전' 옵션으로 이어서 판매.
--   · 사용자가 이미 추가한 '베이비핑크 (구버전)'(옵션가 5400, 재고 NULL)을 기준(템플릿)으로
--     나머지 3색(라벤더/스카이/그린애플)을 동일 설정으로 추가.
--   · 재고 = 블프 상품의 각 색 '현재 남은 재고'(2026-12-01 조회값: 핑크10/라벤16/스카9/그린11).
--   · 베이비핑크(구버전)은 재고 NULL(무제한) 상태라 10으로 채움.
-- 멱등: 같은 이름 옵션이 이미 있으면 INSERT 건너뜀. (재고 UPDATE는 1회 적용 전제)
-- 참고: blackfriday 상품은 is_published=false라 고객 노출/주문 차단됨(이중판매 위험 없음).
-- ============================================================

begin;

-- 1) 베이비핑크 (구버전) 재고 채우기: 현재 NULL(무제한) → 10
update public.product_variants pv
set stock = 10
from public.products p
where pv.product_id = p.id
  and p.slug = 'hand-towel'
  and pv.color_name ilike '%구버전%';

-- 2) 나머지 3색 구버전 옵션 추가 (베이비핑크 구버전과 동일: 옵션가 5400 · 판매중 · 재고=블프 잔여)
insert into public.product_variants
  (product_id, color_name, color_hex, option_name, sku, image_url, price_override, is_active, display_order, stock)
select p.id, v.color_name, v.color_hex, null, null, null, 5400, true, v.display_order, v.stock
from public.products p
cross join (values
  ('그린애플 (구버전)', '#B7C97A', 5, 11),
  ('라벤더 (구버전)',   '#B9A0C9', 6, 16),
  ('스카이 (구버전)',   '#AFCBE0', 7,  9)
) as v(color_name, color_hex, display_order, stock)
where p.slug = 'hand-towel'
  and not exists (
    select 1 from public.product_variants pv2
    where pv2.product_id = p.id and pv2.color_name = v.color_name
  );

-- 3) blackfriday(비공개) 상품의 핸드타월(구버전) 재고 0으로 — 실물 재고를 핸드타월로 옮겼으므로 이중계상 방지
update public.product_variants pv
set stock = 0
from public.products p
where pv.product_id = p.id
  and p.slug = 'blackfriday'
  and pv.option_name ilike '핸드타월(구버전)%';

commit;

-- 적용 후 확인용(선택):
-- select color_name, price_override, stock, is_active, display_order
-- from public.product_variants pv join public.products p on p.id = pv.product_id
-- where p.slug = 'hand-towel' order by display_order;
