-- ============================================================
-- 073_muffler_detail_layout.sql — BOUCLE MUFFLER 상세 이미지 매거진 배치
-- ============================================================
-- /shop/boucle-muffler 상세 이미지 16장이 (1) 전부 전체폭 세로 일렬이고
-- (2) width/height가 null이라 Next 이미지 최적화가 흐려진다.
-- 각 이미지에 실제 해상도 + 레이아웃(full/left/right/grid)을 지정해
-- 큰컷·좌우 오프셋·2단 그리드 리듬으로 배치하고, 사진 사이에 텍스트 블록 1개를 넣는다.
-- 멱등: image_url 기준 UPDATE + 텍스트 블록은 DELETE 후 재INSERT.
--       'boucle-muffler' 없으면 영향 없음.
-- ============================================================

begin;

do $$
declare
  v_pid uuid;
  base text := 'https://lomlavgxzgabfgrywsxu.supabase.co/storage/v1/object/public/product-images/';
begin
  select id into v_pid from public.products where slug = 'boucle-muffler';
  if v_pid is null then
    raise notice 'boucle-muffler 없음';
    return;
  end if;

  -- 기존 텍스트 블록(재실행 대비) 제거
  delete from public.product_images
   where product_id = v_pid and role = 'detail' and block_type = 'text';

  -- 1) 모델 착용 (세로) — 전체폭 오프닝
  update public.product_images set layout='full',  width=1333, height=2000, caption=null, display_order=10
   where product_id=v_pid and role='detail' and image_url = base || '70c1e62a-8ad9-4cc4-bbdc-42e557f50ccb.webp';
  -- 2) 핑크+아이보리 플랫레이 (정사각) — 좌측 오프셋
  update public.product_images set layout='left',  width=2000, height=2000, caption=null, display_order=20
   where product_id=v_pid and role='detail' and image_url = base || 'd71f1311-d2fd-43c5-8d67-cd70056cc692.webp';
  -- 3) 3색 나란히 (가로) — 전체폭 + 캡션
  update public.product_images set layout='full',  width=2000, height=1334, caption='아이보리 · 브라운 · 핑크', display_order=30
   where product_id=v_pid and role='detail' and image_url = base || '9a51d37e-51e9-40e2-bff7-27bcd79e9664.webp';
  -- 4) 탑다운 플랫레이 (세로) — 우측 오프셋
  update public.product_images set layout='right', width=1333, height=2000, caption=null, display_order=40
   where product_id=v_pid and role='detail' and image_url = base || '012256d1-461a-4782-8940-f2438b236e86.webp';
  -- 5) 핑크+아이보리 on 베이지 (가로) — 전체폭
  update public.product_images set layout='full',  width=2000, height=1333, caption=null, display_order=50
   where product_id=v_pid and role='detail' and image_url = base || 'dfc2fc20-7321-4af5-a375-89ebd8d34431.webp';
  -- 6) 핑크 단색 (가로) — 그리드
  update public.product_images set layout='grid',  width=2000, height=1333, caption='핑크', display_order=60
   where product_id=v_pid and role='detail' and image_url = base || '29192ee5-e330-4d8f-9e56-e6533090c512.webp';
  -- 7) 아이보리 단색 (가로) — 그리드 (6과 한 줄)
  update public.product_images set layout='grid',  width=2000, height=1333, caption='아이보리', display_order=70
   where product_id=v_pid and role='detail' and image_url = base || '20af9098-6fa8-459b-bf3c-0451f4aa9e89.webp';
  -- 8) 브라운 단색 (가로) — 전체폭
  update public.product_images set layout='full',  width=2000, height=1333, caption='브라운', display_order=80
   where product_id=v_pid and role='detail' and image_url = base || '385e68ab-fdef-43f2-be8e-8349e920cb3a.webp';
  -- 9) 크로스 디테일 클로즈업 (가로) — 그리드
  update public.product_images set layout='grid',  width=2000, height=1333, caption=null, display_order=90
   where product_id=v_pid and role='detail' and image_url = base || '7db45ef3-2b76-49f7-843a-e8e4b633724a.webp';
  -- 10) 라벨 디테일 (가로) — 그리드 (9와 한 줄)
  update public.product_images set layout='grid',  width=2000, height=1333, caption=null, display_order=100
   where product_id=v_pid and role='detail' and image_url = base || '28bb22be-ab30-4e8b-b4e8-14bdbe06d2da.webp';
  -- 11) 전체 플랫레이 (세로) — 전체폭
  update public.product_images set layout='full',  width=1333, height=2000, caption=null, display_order=110
   where product_id=v_pid and role='detail' and image_url = base || 'e9287a07-7591-45e5-9d5e-03fef354489b.webp';
  -- 12) 뽀글이 원단 매크로 (세로) — 우측 오프셋 + 캡션
  update public.product_images set layout='right', width=1333, height=2000, caption='도톰하고 보들보들한 뽀글이 감촉', display_order=120
   where product_id=v_pid and role='detail' and image_url = base || '76688a8b-8397-4064-8b5b-b9c60b3c753c.webp';
  -- 13) 라벨 클로즈업 (가로) — 전체폭
  update public.product_images set layout='full',  width=2000, height=1333, caption=null, display_order=130
   where product_id=v_pid and role='detail' and image_url = base || 'a1c4ab79-36ed-4e9d-8ce3-108507a1d95a.webp';

  -- [텍스트 블록] 패키징 섹션 도입
  insert into public.product_images (product_id, role, image_url, block_type, caption, display_order)
  values (v_pid, 'detail', null, 'text',
          E'포근한 목도리를 아모리 기프트 박스에 가지런히 담아 —\n포장을 여는 순간부터 설레도록, 그대로 건네기 좋은 선물로 정성껏 준비했어요.', 140);

  -- 14) 닫힌 기프트 박스 (세로) — 그리드
  update public.product_images set layout='grid',  width=1333, height=2000, caption=null, display_order=150
   where product_id=v_pid and role='detail' and image_url = base || '8726a139-d09c-4dc8-a187-d8aa5dc618bd.webp';
  -- 16) 납작한 박스 (세로) — 그리드 (14와 한 줄)
  update public.product_images set layout='grid',  width=1333, height=2000, caption=null, display_order=160
   where product_id=v_pid and role='detail' and image_url = base || 'fc12a80e-df45-4375-9964-2f89efd565f4.webp';
  -- 15) 기프트 박스 + 목도리 (가로) — 전체폭 마무리
  update public.product_images set layout='full',  width=2000, height=1333, caption=null, display_order=170
   where product_id=v_pid and role='detail' and image_url = base || '969fd953-150c-4018-ba7f-6515411539ed.webp';

  raise notice 'boucle-muffler 상세 배치 완료';
end $$;

commit;
