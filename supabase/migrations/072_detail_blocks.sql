-- 072_detail_blocks.sql
-- 상세페이지(role='detail')를 관리자에서 자유 배치할 수 있도록 확장.
--   · caption     : 이미지 밑 캡션 / 텍스트 블록의 본문
--   · block_type  : 'image'(기본) | 'text'(이미지 없는 설명 블록)
-- 텍스트 블록은 이미지가 없으므로 image_url이 비어도 되도록 NOT NULL 해제.
-- layout(full/grid/left/right) 컬럼은 002에서 이미 존재.

-- 1) image_url NOT NULL 해제 (텍스트 블록 지원)
ALTER TABLE public.product_images
  ALTER COLUMN image_url DROP NOT NULL;

-- 2) 신규 컬럼
ALTER TABLE public.product_images
  ADD COLUMN IF NOT EXISTS caption    text,
  ADD COLUMN IF NOT EXISTS block_type text NOT NULL DEFAULT 'image';

-- 3) block_type 값 제약
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'product_images_block_type_check') THEN
    ALTER TABLE public.product_images ADD CONSTRAINT product_images_block_type_check
      CHECK (block_type IN ('image', 'text'));
  END IF;
END $$;

-- 4) 무결성: 이미지 블록은 image_url 필수, 텍스트 블록은 caption 필수
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'product_images_block_content_check') THEN
    ALTER TABLE public.product_images ADD CONSTRAINT product_images_block_content_check
      CHECK (
        (block_type = 'image' AND image_url IS NOT NULL AND length(btrim(image_url)) > 0)
        OR
        (block_type = 'text'  AND caption   IS NOT NULL AND length(btrim(caption))   > 0)
      );
  END IF;
END $$;
