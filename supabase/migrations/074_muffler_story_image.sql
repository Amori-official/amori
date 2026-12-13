-- ============================================================
-- 074_muffler_story_image.sql — BOUCLE MUFFLER OUR STORY 이미지 지정
-- ============================================================
-- OUR STORY 섹션은 (왼쪽 이미지 + 오른쪽 글) 2단 구성인데
-- 스토리 이미지(role='story')가 없어서 라이브에 글만 노출됐다.
-- 이미 스토리지에 올라간 '뽀글이 원단 매크로' 컷을 스토리 이미지로 지정해
-- 감촉 사진 + 브랜드 스토리 글의 2단 레이아웃을 완성한다.
-- 멱등: 기존 story 행 삭제 후 1건 삽입. 'boucle-muffler' 없으면 영향 없음.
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

  -- 기존 스토리 이미지(재실행 대비) 제거
  delete from public.product_images
   where product_id = v_pid and role = 'story';

  -- 뽀글이 원단 매크로 컷을 OUR STORY 이미지로 지정 (세로 1333x2000)
  insert into public.product_images
    (product_id, role, image_url, alt_text, width, height, display_order)
  values
    (v_pid, 'story',
     base || '76688a8b-8397-4064-8b5b-b9c60b3c753c.webp',
     '아모리 뽀글이 목도리의 도톰하고 보들보들한 감촉',
     1333, 2000, 0);

  raise notice 'boucle-muffler 스토리 이미지 지정 완료';
end $$;

commit;
