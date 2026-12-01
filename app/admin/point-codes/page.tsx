import { getAdminPointCodes } from "@/app/actions/admin";
import PointCodesAdminClient from "./point-codes-admin-client";

export const dynamic = "force-dynamic";

export default async function AdminPointCodesPage() {
  const codes = await getAdminPointCodes();
  return <PointCodesAdminClient initial={codes} />;
}
