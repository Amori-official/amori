"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  createPointCode,
  setPointCodeActive,
  getPointCodeRedemptions,
  type AdminPointCode,
  type PointCodeRedemption,
} from "@/app/actions/admin";

// 오늘 기준 +N개월의 날짜(YYYY-MM-DD, KST 벽시계).
function plusMonths(months: number): string {
  const now = new Date(Date.now() + 9 * 3600 * 1000);
  now.setUTCMonth(now.getUTCMonth() + months);
  return now.toISOString().slice(0, 10);
}

export default function PointCodesAdminClient({ initial }: { initial: AdminPointCode[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const [code, setCode] = useState("");
  const [amount, setAmount] = useState("");
  const [label, setLabel] = useState("");
  const [expiresAt, setExpiresAt] = useState(plusMonths(1));
  const [noExpiry, setNoExpiry] = useState(false);

  // 코드별 등록자 명단(펼침). key=codeId.
  const [openId, setOpenId] = useState<string | null>(null);
  const [redemptions, setRedemptions] = useState<Record<string, PointCodeRedemption[]>>({});
  const [loadingList, setLoadingList] = useState(false);

  const toggleList = (codeId: string) => {
    if (openId === codeId) {
      setOpenId(null);
      return;
    }
    setOpenId(codeId);
    if (!redemptions[codeId]) {
      setLoadingList(true);
      getPointCodeRedemptions(codeId)
        .then((rows) => setRedemptions((prev) => ({ ...prev, [codeId]: rows })))
        .finally(() => setLoadingList(false));
    }
  };

  const submit = () => {
    setMsg(null);
    const n = parseInt(amount, 10) || 0;
    if (!/^[A-Za-z0-9]{2,40}$/.test(code.trim())) {
      setMsg({ ok: false, text: "코드는 영문·숫자 2~40자여야 합니다." });
      return;
    }
    if (n <= 0) {
      setMsg({ ok: false, text: "적립 포인트를 입력해주세요." });
      return;
    }
    start(async () => {
      const res = await createPointCode({
        code: code.trim(),
        amount: n,
        label,
        isActive: true,
        expiresAt: noExpiry ? null : expiresAt || null,
      });
      if (res.error) {
        setMsg({ ok: false, text: res.error });
      } else {
        setMsg({ ok: true, text: "코드가 생성되었습니다." });
        setCode("");
        setAmount("");
        setLabel("");
        router.refresh();
      }
    });
  };

  const toggle = (c: AdminPointCode) => {
    start(async () => {
      const res = await setPointCodeActive(c.id, !c.isActive);
      if (res.error) setMsg({ ok: false, text: res.error });
      else router.refresh();
    });
  };

  return (
    <div className="p-6 sm:p-8 space-y-8">
      <div>
        <h2 className="text-[14px] tracking-[0.3em]">포인트 코드</h2>
        <p className="text-[13px] text-brand-gray-mid mt-2 leading-relaxed">
          이벤트 적립 코드를 발급합니다. 회원이 <b>마이페이지 → 적립금 → 포인트 코드 등록</b>에서 입력하면
          지정한 포인트가 자동 적립돼요. <b>코드당 1인 1회</b>만 등록됩니다.
        </p>
      </div>

      {msg && (
        <p
          className={`text-[13px] tracking-wide px-3 py-2 border ${
            msg.ok ? "text-green-600 border-green-200 bg-green-50" : "text-red-500 border-red-200 bg-red-50"
          }`}
        >
          {msg.text}
        </p>
      )}

      {/* 생성 폼 */}
      <section className="border border-brand-border p-5 space-y-3">
        <p className="text-[13px] tracking-widest font-medium">새 코드 발급</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="코드 (영문 대문자·숫자)">
            <input
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))}
              placeholder="예: REVIEW2000"
              className="w-full h-9 border border-brand-border px-2 text-[13px] focus:outline-none focus:border-brand-black"
            />
          </Field>
          <Field label="적립 포인트">
            <input
              inputMode="numeric"
              value={amount}
              onChange={(e) => setAmount(e.target.value.replace(/[^0-9]/g, ""))}
              placeholder="예: 2000"
              className="w-full h-9 border border-brand-border px-2 text-[13px] focus:outline-none focus:border-brand-black"
            />
          </Field>
          <Field label="메모 (관리자용, 선택)" full>
            <input
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="예: 블프 리뷰 이벤트"
              className="w-full h-9 border border-brand-border px-2 text-[13px] focus:outline-none focus:border-brand-black"
            />
          </Field>
          <Field label="등록 가능 기한">
            <input
              type="date"
              value={expiresAt}
              disabled={noExpiry}
              onChange={(e) => setExpiresAt(e.target.value)}
              className="w-full h-9 border border-brand-border px-2 text-[13px] focus:outline-none focus:border-brand-black disabled:bg-brand-gray-light"
            />
          </Field>
          <label className="flex items-center gap-2 self-end h-9 text-[13px] text-brand-gray-mid">
            <input
              type="checkbox"
              checked={noExpiry}
              onChange={(e) => setNoExpiry(e.target.checked)}
              className="w-4 h-4 accent-brand-black"
            />
            무기한
          </label>
        </div>
        <button
          onClick={submit}
          disabled={pending}
          className="px-6 h-10 bg-brand-black text-white text-[13px] tracking-widest hover:bg-brand-gray-mid transition-colors disabled:opacity-50"
        >
          {pending ? "처리 중..." : "코드 발급"}
        </button>
      </section>

      {/* 목록 */}
      <section className="space-y-2">
        <p className="text-[13px] tracking-widest font-medium">발급된 코드</p>
        {initial.length === 0 ? (
          <p className="text-[13px] text-brand-gray-mid">아직 발급된 코드가 없습니다.</p>
        ) : (
          <ul className="divide-y divide-brand-border border border-brand-border">
            {initial.map((c) => {
              const expired = c.expiresAt != null && new Date(c.expiresAt) < new Date();
              return (
                <li key={c.id} className="px-4 py-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[13px] tracking-widest bg-brand-gray-light px-2 py-0.5 font-medium">
                          {c.code}
                        </span>
                        <span className="text-[13px] text-brand-black">
                          {c.amount.toLocaleString("ko-KR")}P
                        </span>
                        {!c.isActive && (
                          <span className="text-[11px] px-1.5 py-0.5 rounded-full bg-gray-100 text-gray-500">
                            비활성
                          </span>
                        )}
                        {expired && (
                          <span className="text-[11px] px-1.5 py-0.5 rounded-full bg-red-50 text-red-500">
                            기한 만료
                          </span>
                        )}
                      </div>
                      <p className="text-[12px] text-brand-gray-mid mt-1 tracking-wide">
                        {c.label ? `${c.label} · ` : ""}
                        등록 {c.redeemedCount.toLocaleString("ko-KR")}건 ·{" "}
                        {c.expiresAt
                          ? `~ ${new Date(c.expiresAt).toLocaleDateString("ko-KR")} 등록마감`
                          : "등록 무기한"}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        onClick={() => toggleList(c.id)}
                        disabled={c.redeemedCount === 0}
                        className="h-8 px-3 border border-brand-border text-[12px] tracking-wide hover:border-brand-black disabled:opacity-40"
                      >
                        {openId === c.id ? "명단 닫기" : "등록자 보기"}
                      </button>
                      <button
                        onClick={() => toggle(c)}
                        disabled={pending}
                        className="h-8 px-3 border border-brand-border text-[12px] tracking-wide hover:border-brand-black disabled:opacity-50"
                      >
                        {c.isActive ? "비활성화" : "활성화"}
                      </button>
                    </div>
                  </div>

                  {openId === c.id && (
                    <div className="mt-3 border-t border-brand-border pt-3">
                      {loadingList && !redemptions[c.id] ? (
                        <p className="text-[12px] text-brand-gray-mid">불러오는 중...</p>
                      ) : (redemptions[c.id]?.length ?? 0) === 0 ? (
                        <p className="text-[12px] text-brand-gray-mid">아직 등록한 회원이 없습니다.</p>
                      ) : (
                        <ul className="space-y-1.5">
                          {redemptions[c.id].map((r) => (
                            <li
                              key={r.userId}
                              className="flex items-center justify-between gap-3 text-[12px] tracking-wide"
                            >
                              <span className="min-w-0 truncate">
                                <span className="text-brand-black">{r.name || "(이름없음)"}</span>
                                {r.email && <span className="text-brand-gray-mid"> · {r.email}</span>}
                              </span>
                              <span className="shrink-0 text-brand-gray-mid">
                                +{r.amount.toLocaleString("ko-KR")}P ·{" "}
                                {new Date(r.createdAt).toLocaleDateString("ko-KR")}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

function Field({ label, children, full }: { label: string; children: React.ReactNode; full?: boolean }) {
  return (
    <div className={`space-y-1 ${full ? "sm:col-span-2" : ""}`}>
      <label className="text-[11px] tracking-wide text-brand-gray-mid">{label}</label>
      {children}
    </div>
  );
}
