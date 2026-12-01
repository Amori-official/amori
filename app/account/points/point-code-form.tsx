"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { redeemPointCode } from "@/app/actions/account";

export default function PointCodeForm() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [pending, startTransition] = useTransition();
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim()) return;
    setMsg(null);
    startTransition(async () => {
      const res = await redeemPointCode(code.trim());
      if (res.error) {
        setMsg({ type: "err", text: res.error });
      } else {
        setMsg({
          type: "ok",
          text: `${(res.amount ?? 0).toLocaleString("ko-KR")}P가 적립되었어요.`,
        });
        setCode("");
        router.refresh();
      }
    });
  };

  return (
    <form onSubmit={submit} className="border border-brand-border p-6 mb-6">
      <label className="text-[13px] tracking-wide text-brand-gray-mid block mb-1.5">
        포인트 코드 등록
      </label>
      <div className="flex gap-2 max-w-sm">
        <input
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="이벤트 코드 입력"
          className="flex-1 h-11 border border-brand-border px-3 text-sm focus:outline-none focus:border-brand-black"
        />
        <button
          type="submit"
          disabled={pending}
          className="px-5 h-11 bg-brand-black text-white text-[13px] tracking-widest hover:bg-brand-gray-mid transition-colors disabled:opacity-50 whitespace-nowrap"
        >
          {pending ? "등록 중..." : "등록"}
        </button>
      </div>
      {msg && (
        <p className={`mt-2 text-[13px] tracking-wide ${msg.type === "ok" ? "text-green-600" : "text-red-500"}`}>
          {msg.text}
        </p>
      )}
      <p className="mt-2 text-[12px] text-brand-gray-mid tracking-wide">
        이벤트로 받은 코드를 입력하면 적립금이 바로 지급됩니다. (코드당 1회)
      </p>
    </form>
  );
}
