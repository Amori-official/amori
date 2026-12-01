-- ============================================================
-- 070_point_code_redemptions_admin.sql — 포인트 코드 등록자 명단(관리자)
-- ============================================================
-- 목적: 관리자가 특정 포인트 코드를 '누가' 등록했는지(이름·이메일·적립P·일시) 확인.
-- 이메일은 auth.users에 있어 일반 조회가 안 되므로, 기존 admin_list_members처럼
-- SECURITY DEFINER + is_admin() 확인으로 안전하게 조인해 반환한다.
-- ============================================================

create or replace function public.admin_point_code_redemptions(p_code_id uuid)
returns table (
  user_id    uuid,
  name       text,
  email      text,
  amount     integer,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception '권한이 없습니다.';
  end if;

  return query
    select r.user_id, p.name, u.email::text, r.amount, r.created_at
    from public.point_code_redemptions r
    left join public.profiles p on p.id = r.user_id
    left join auth.users u on u.id = r.user_id
    where r.code_id = p_code_id
    order by r.created_at desc;
end $$;

revoke all on function public.admin_point_code_redemptions(uuid) from public;
grant execute on function public.admin_point_code_redemptions(uuid) to authenticated;

-- Rollback(검토용): drop function if exists public.admin_point_code_redemptions(uuid);
