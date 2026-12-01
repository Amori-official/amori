-- ============================================================
-- 069_point_codes.sql — 포인트 코드(이벤트 적립 코드)
-- ============================================================
-- 목적: 관리자가 코드를 발급하고, 회원이 마이페이지에서 코드를 입력하면
--       지정된 포인트가 자동 적립되는 기능. (리뷰 이벤트 등 비회원→가입 유도용)
-- 특징:
--   · 1인 1회만 등록 가능 — point_code_redemptions의 UNIQUE(code_id,user_id)로 DB가 강제.
--   · 입력(등록) 가능 기한(expires_at) 지정 가능. null이면 무기한.
--   · 적립 자체는 기존 _apply_points()로 처리 → 원장(point_transactions)에 type='event_reward'로 기록.
--   · 코드 테이블은 관리자만 조회(코드 추측 방지). 회원 등록은 SECURITY DEFINER RPC로만.
-- ============================================================

-- 1) 코드 테이블 ------------------------------------------------------------
create table if not exists public.point_codes (
  id          uuid primary key default extensions.uuid_generate_v4(),
  code        text not null unique,
  amount      integer not null check (amount > 0),   -- 적립 포인트
  label       text,                                   -- 관리자용 메모(예: 블프 리뷰 이벤트)
  is_active   boolean not null default true,
  expires_at  timestamptz,                            -- 등록 가능 기한. null=무기한
  created_at  timestamptz not null default now()
);

alter table public.point_codes enable row level security;
-- 관리자만 전체 접근. 일반 회원은 테이블을 직접 못 보고 RPC로만 등록한다(코드 노출 방지).
drop policy if exists "point_codes: 관리자 전체" on public.point_codes;
create policy "point_codes: 관리자 전체" on public.point_codes
  for all using (public.is_admin()) with check (public.is_admin());

-- 2) 등록 이력 테이블(1인 1회 강제) -----------------------------------------
create table if not exists public.point_code_redemptions (
  id         uuid primary key default extensions.uuid_generate_v4(),
  code_id    uuid not null references public.point_codes(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  amount     integer not null,
  created_at timestamptz not null default now(),
  unique (code_id, user_id)
);
create index if not exists point_code_redemptions_code_idx on public.point_code_redemptions(code_id);

alter table public.point_code_redemptions enable row level security;
drop policy if exists "point_code_redemptions: 본인 조회" on public.point_code_redemptions;
create policy "point_code_redemptions: 본인 조회" on public.point_code_redemptions
  for select using (auth.uid() = user_id);
drop policy if exists "point_code_redemptions: 관리자 조회" on public.point_code_redemptions;
create policy "point_code_redemptions: 관리자 조회" on public.point_code_redemptions
  for select using (public.is_admin());
-- 삽입/수정은 SECURITY DEFINER RPC로만 → 직접 쓰기 정책 없음.

-- 3) 코드 등록 RPC ----------------------------------------------------------
create or replace function public.redeem_point_code(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_code record;
  v_balance integer;
begin
  if v_uid is null then
    raise exception '로그인 후 이용해주세요.';
  end if;
  if p_code is null or length(btrim(p_code)) = 0 then
    raise exception '코드를 입력해주세요.';
  end if;

  select id, amount, label, is_active, expires_at
  into v_code
  from public.point_codes
  where upper(code) = upper(btrim(p_code));

  if not found or v_code.is_active is not true then
    raise exception '유효하지 않은 코드입니다.';
  end if;
  if v_code.expires_at is not null and v_code.expires_at < now() then
    raise exception '사용 기한이 지난 코드입니다.';
  end if;

  if exists (
    select 1 from public.point_code_redemptions
    where code_id = v_code.id and user_id = v_uid
  ) then
    raise exception '이미 등록한 코드입니다.';
  end if;

  -- 1인 1회 기록(동시 요청은 UNIQUE 제약으로 차단). 실패 시 아래 적립도 함께 롤백.
  insert into public.point_code_redemptions (code_id, user_id, amount)
  values (v_code.id, v_uid, v_code.amount);

  -- 포인트 적립 + 원장 기록.
  v_balance := public._apply_points(
    v_uid, v_code.amount, 'event_reward', coalesce(v_code.label, '이벤트 적립'), null, null
  );

  return jsonb_build_object('amount', v_code.amount, 'balance', v_balance);
exception
  when unique_violation then
    raise exception '이미 등록한 코드입니다.';
end $$;

revoke all on function public.redeem_point_code(text) from public;
grant execute on function public.redeem_point_code(text) to authenticated;

-- Rollback(검토용):
--   drop function if exists public.redeem_point_code(text);
--   drop table if exists public.point_code_redemptions;
--   drop table if exists public.point_codes;
