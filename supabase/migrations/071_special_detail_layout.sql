-- ============================================================
-- 071_special_detail_layout.sql — SPECIAL 상세 이미지 레이아웃/크기 지정
-- ============================================================
-- /shop/special 상세 이미지가 (1) layout 미지정이라 세로 일렬이고
-- (2) width/height가 null이라 Next 이미지 최적화가 깨져 흐릿하게 나온다.
-- 각 이미지에 실제 해상도 + 다양한 레이아웃(full/left/right/grid)을 지정해
-- 지그재그 + 2단 그리드 리듬으로 보이게 하고 화질을 복구한다.
-- 멱등: image_url 기준 UPDATE. 'special' 없으면 영향 없음.
-- ============================================================

begin;

do $$
declare
  v_pid uuid;
  base text := 'https://lomlavgxzgabfgrywsxu.supabase.co/storage/v1/object/public/product-images/';
begin
  select id into v_pid from public.products where slug = 'special';
  if v_pid is null then
    raise notice 'special 없음';
    return;
  end if;

  -- ord0: 와이드 오프닝(풀)
  update public.product_images
     set layout = 'full', width = 2000, height = 1333
   where product_id = v_pid and role = 'detail' and image_url = '/products/second-view-1.webp';

  -- ord1: 좌측 정렬(가로)
  update public.product_images
     set layout = 'left', width = 2000, height = 1333
   where product_id = v_pid and role = 'detail' and image_url = base || '27a71ec7-1168-4953-ac8d-8e9626fba3a8.png';

  -- ord2: 우측 정렬(가로)
  update public.product_images
     set layout = 'right', width = 1592, height = 1062
   where product_id = v_pid and role = 'detail' and image_url = base || '865c1d11-7d50-45fd-adad-d7ece5688410.png';

  -- ord3: 풀(정사각 센터피스)
  update public.product_images
     set layout = 'full', width = 1000, height = 1000
   where product_id = v_pid and role = 'detail' and image_url = base || 'f32a2b8a-4ec8-4f3c-a778-b7c7ee883fbe.png';

  -- ord4,5: 2단 그리드(정사각 2장)
  update public.product_images
     set layout = 'grid', width = 1000, height = 1000
   where product_id = v_pid and role = 'detail' and image_url = base || '96612f05-f2ba-409e-bdb0-493cfaaa8a0b.png';

  update public.product_images
     set layout = 'grid', width = 1000, height = 1000
   where product_id = v_pid and role = 'detail' and image_url = base || '9911ff66-46c5-45db-a173-45a7c0076203.png';
end $$;

commit;
