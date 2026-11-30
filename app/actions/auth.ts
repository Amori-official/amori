"use server";

import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { isSupabaseConfigured, logSupabaseError } from "@/lib/supabase-config";

const NOT_CONFIGURED_ERROR = "현재 로그인을 사용할 수 없습니다. 잠시 후 다시 시도해주세요.";
const GENERIC_AUTH_ERROR = "요청을 처리하지 못했습니다. 잠시 후 다시 시도해주세요.";

function createActionClient() {
  const cookieStore = cookies();
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            );
          } catch {}
        },
      },
    }
  );
}

// ── 에러 메시지 한국어 변환 ───────────────────────────────────
// 매핑되지 않은 원문(Supabase 내부 오류 등)은 절대 그대로 노출하지 않고
// 안전한 일반 메시지로 대체한다. 원문은 서버 로그로만 남긴다.
function toKoreanError(msg: string): string {
  if (msg.includes("User already registered") || msg.includes("already been registered"))
    return "이미 가입된 이메일 주소입니다.";
  if (msg.includes("Invalid login credentials"))
    return "이메일 또는 비밀번호가 올바르지 않습니다.";
  if (msg.includes("Email not confirmed"))
    return "이메일 인증이 필요합니다. 받은편지함을 확인해주세요.";
  if (msg.includes("Password should be at least"))
    return "비밀번호는 6자 이상이어야 합니다.";
  if (msg.includes("rate limit"))
    return "잠시 후 다시 시도해주세요.";
  logSupabaseError("auth (미매핑 오류)", msg);
  return GENERIC_AUTH_ERROR;
}

// ── 회원가입 ─────────────────────────────────────────────────
export async function signUp(data: {
  name: string;
  email: string;
  password: string;
  phone: string;
  birthday?: string;
  addressZip?: string;
  addressLine1?: string;
  addressLine2?: string;
  marketingAgreed: boolean;
}): Promise<{ error?: string; success?: boolean; needsConfirmation?: boolean }> {
  if (!isSupabaseConfigured()) return { error: NOT_CONFIGURED_ERROR };

  try {
    const supabase = createActionClient();

    const { data: signUpData, error } = await supabase.auth.signUp({
      email: data.email,
      password: data.password,
      options: {
        data: {
          name: data.name,
          phone: data.phone,
          birthday: data.birthday || null,
          marketing_agreed: data.marketingAgreed,
          address_zip: data.addressZip || null,
          address_line1: data.addressLine1 || null,
          address_line2: data.addressLine2 || null,
        },
      },
    });

    if (error) return { error: toKoreanError(error.message) };

    // 운영진 카카오워크 알림 — 신규 가입
    try {
      const { notifyKakaoWork } = await import("@/lib/notify");
      await notifyKakaoWork(
        `👋 신규 가입\n이름: ${data.name}\n이메일: ${data.email}\n연락처: ${data.phone}${
          data.marketingAgreed ? "\n(마케팅 수신 동의)" : ""
        }`
      );
    } catch {}

    revalidatePath("/", "layout");
    // 이메일 확인이 꺼져 있으면 가입 즉시 세션이 생성된다(바로 로그인됨).
    // 켜져 있으면 세션이 없고 메일 인증이 필요하다.
    return { success: true, needsConfirmation: !signUpData.session };
  } catch (error) {
    logSupabaseError("signUp", error);
    return { error: GENERIC_AUTH_ERROR };
  }
}

// ── 로그인 ───────────────────────────────────────────────────
export async function signIn(data: {
  email: string;
  password: string;
}): Promise<{ error?: string; success?: boolean }> {
  if (!isSupabaseConfigured()) return { error: NOT_CONFIGURED_ERROR };

  try {
    const supabase = createActionClient();

    const { data: signInData, error } = await supabase.auth.signInWithPassword({
      email: data.email,
      password: data.password,
    });

    if (error) return { error: toKoreanError(error.message) };

    // 탈퇴(비활성) 계정은 로그인 즉시 차단(자동 로그아웃)
    const uid = signInData.user?.id;
    if (uid) {
      const { data: profile } = await supabase
        .from("profiles")
        .select("deactivated_at")
        .eq("id", uid)
        .maybeSingle();
      if (profile?.deactivated_at) {
        await supabase.auth.signOut();
        return { error: "탈퇴 처리된 계정입니다. 같은 메일주소로 재가입은 불가합니다. 동일한 메일주소로 가입을 원한다면 카카오톡 채널로 문의주세요." };
      }
    }

    revalidatePath("/", "layout");
    return { success: true };
  } catch (error) {
    logSupabaseError("signIn", error);
    return { error: GENERIC_AUTH_ERROR };
  }
}

// ── 로그아웃 ─────────────────────────────────────────────────
export async function signOut(): Promise<void> {
  if (!isSupabaseConfigured()) return;

  try {
    const supabase = createActionClient();
    await supabase.auth.signOut();
    revalidatePath("/", "layout");
  } catch (error) {
    logSupabaseError("signOut", error);
  }
}

// ── 이메일(아이디) 찾기 — 이름 + 연락처로 마스킹된 이메일 반환 ─────────
export async function findMyEmail(
  name: string,
  phone: string
): Promise<{ email?: string | null; error?: string }> {
  if (!isSupabaseConfigured()) return { error: NOT_CONFIGURED_ERROR };
  try {
    const supabase = createActionClient();
    const { data, error } = await supabase.rpc("find_member_email", {
      p_name: name.trim(),
      p_phone: phone.trim(),
    });
    if (error) {
      logSupabaseError("findMyEmail", error);
      return { error: GENERIC_AUTH_ERROR };
    }
    return { email: (data as string | null) ?? null };
  } catch (error) {
    logSupabaseError("findMyEmail", error);
    return { error: GENERIC_AUTH_ERROR };
  }
}

// ── 카카오 OAuth — URL 반환 (클라이언트에서 redirect) ─────────
export async function getKakaoOAuthUrl(): Promise<{
  url?: string;
  error?: string;
}> {
  if (!isSupabaseConfigured()) return { error: NOT_CONFIGURED_ERROR };

  try {
    const supabase = createActionClient();

    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: "kakao",
      options: {
        redirectTo: `${process.env.NEXT_PUBLIC_SITE_URL}/auth/callback`,
        skipBrowserRedirect: true,
        // 카카오 이메일(account_email)은 비즈앱 전환 전까지 사용할 수 없어, 요청에 포함되면
        // KOE205("설정하지 않은 동의 항목: account_email")가 발생한다. 닉네임만 요청한다.
        scopes: "profile_nickname",
      },
    });

    if (error) return { error: toKoreanError(error.message) };
    return { url: data.url };
  } catch (error) {
    logSupabaseError("getKakaoOAuthUrl", error);
    return { error: GENERIC_AUTH_ERROR };
  }
}

// ── 구글 OAuth — URL 반환 (클라이언트에서 redirect) ───────────
// 구글은 기본으로 이메일·프로필을 제공하므로 별도 스코프/검수가 필요 없다.
export async function getGoogleOAuthUrl(): Promise<{
  url?: string;
  error?: string;
}> {
  if (!isSupabaseConfigured()) return { error: NOT_CONFIGURED_ERROR };

  try {
    const supabase = createActionClient();

    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: `${process.env.NEXT_PUBLIC_SITE_URL}/auth/callback`,
        skipBrowserRedirect: true,
      },
    });

    if (error) return { error: toKoreanError(error.message) };
    return { url: data.url };
  } catch (error) {
    logSupabaseError("getGoogleOAuthUrl", error);
    return { error: GENERIC_AUTH_ERROR };
  }
}
