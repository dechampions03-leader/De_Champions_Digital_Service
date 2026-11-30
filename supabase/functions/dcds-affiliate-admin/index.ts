import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const ALLOWED_ORIGIN = "https://dechampions03-leader.github.io";
const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};
const respond = (payload: unknown, status = 200) => new Response(JSON.stringify(payload), {
  status,
  headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
});
const serviceKey = () => Deno.env.get("DCDS_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const numeric = (value: unknown) => {
  const result = Number(value ?? 0);
  return Number.isFinite(result) ? result : 0;
};
const validDate = (value: unknown) => {
  if (typeof value !== "string" && !(value instanceof Date)) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};
const yearInLagos = (value: unknown) => {
  const date = validDate(value);
  if (!date) return null;
  return Number(new Intl.DateTimeFormat("en", { timeZone: "Africa/Lagos", year: "numeric" }).format(date));
};
const monthInLagos = (value: unknown) => {
  const date = validDate(value);
  if (!date) return null;
  const parts = new Intl.DateTimeFormat("en", {
    timeZone: "Africa/Lagos", year: "numeric", month: "2-digit",
  }).formatToParts(date);
  const year = parts.find(part => part.type === "year")?.value;
  const month = parts.find(part => part.type === "month")?.value;
  return year && month ? year + "-" + month : null;
};
const aliasFor = (profile: Record<string, any> | undefined) => {
  if (!profile) return "DCDS Affiliate";
  const publicName = typeof profile.public_display_name === "string" ? profile.public_display_name.trim() : "";
  return publicName || ("DCDS Affiliate " + String(profile.affiliate_code || "").slice(-4));
};
const roundMoney = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
const currencyBucket = (map: Map<string, any>, currencyValue: unknown) => {
  const currency = String(currencyValue || "NGN").toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) return null;
  if (!map.has(currency)) {
    map.set(currency, {
      currency,
      gross_sales: 0,
      affiliate_commissions: 0,
      dcds_share: 0,
      commission_count: 0,
      by_status: {} as Record<string, number>,
    });
  }
  return map.get(currency);
};
async function fetchAll(db: any, table: string, columns: string, orderColumn: string, pageSize = 1000) {
  const rows: Array<Record<string, any>> = [];
  for (let offset = 0; offset < 20000; offset += pageSize) {
    const { data, error } = await db.from(table).select(columns)
      .order(orderColumn, { ascending: true })
      .range(offset, offset + pageSize - 1);
    if (error) throw new Error("Affiliate administration could not read " + table + ".");
    const page = data || [];
    rows.push(...page);
    if (page.length < pageSize) return rows;
  }
  throw new Error("Affiliate administration reached its safe reporting row limit for " + table + ".");
}
async function isDesignatedSuperintendent(db: any, userId: string) {
  const [owner, role, membership, auth] = await Promise.all([
    db.from("dcds_verified_owner_identities").select("user_id,is_active")
      .eq("user_id", userId).eq("is_active", true).maybeSingle(),
    db.from("admin_users").select("role").eq("user_id", userId).maybeSingle(),
    db.from("dcds_admins").select("user_id").eq("user_id", userId).maybeSingle(),
    db.auth.admin.getUserById(userId),
  ]);
  if (owner.error || role.error || membership.error || auth.error) {
    throw new Error("The Superintendent Admin identity could not be verified.");
  }
  const user = auth.data?.user;
  return Boolean(
    owner.data?.is_active === true &&
    role.data?.role === "super_admin" &&
    membership.data?.user_id === userId &&
    user?.email !== null && user?.email !== undefined && Boolean(user?.email_confirmed_at)
  );
}
function emptyCurrency(currency: string) {
  return { currency, gross_sales: 0, affiliate_commissions: 0, dcds_share: 0, commission_count: 0, by_status: {} as Record<string, number> };
}
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return respond({ success: false, error: "Method not allowed." }, 405);
  try {
    const origin = req.headers.get("Origin");
    if (origin && origin !== ALLOWED_ORIGIN) return respond({ success: false, error: "Origin not allowed." }, 403);
    const url = Deno.env.get("SUPABASE_URL");
    const key = serviceKey();
    if (!url || !key) return respond({ success: false, error: "Affiliate administration is not configured." }, 503);
    const authorization = req.headers.get("Authorization");
    if (!authorization?.startsWith("Bearer ")) return respond({ success: false, error: "Please sign in to the DCDS administrator account." }, 401);

    const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: authData, error: authError } = await db.auth.getUser(authorization.slice(7));
    if (authError || !authData.user) return respond({ success: false, error: "Your DCDS session could not be verified." }, 401);
    const user = authData.user;

    const { data: adminMembership, error: adminMembershipError } = await db.from("dcds_admins")
      .select("user_id").eq("user_id", user.id).maybeSingle();
    if (adminMembershipError) throw new Error("Administrator access could not be checked.");
    if (!adminMembership?.user_id) return respond({ success: false, error: "This workspace is restricted to authorized DCDS administrators." }, 403);

    const superintendent = await isDesignatedSuperintendent(db, user.id);
    const currentTime = new Date();
    const currentYear = yearInLagos(currentTime.toISOString()) || currentTime.getUTCFullYear();

    const [
      profiles, clicks, commissions, badges, badgeCatalog, annualAwards,
      memberships, withdrawals, courses, orders, ownerIdentities, superAdmins, adminMembers,
    ] = await Promise.all([
      fetchAll(db, "dcds_affiliate_profiles", "user_id,affiliate_code,membership_status,membership_exempt,membership_started_at,membership_expires_at,created_at,commission_rate,commission_rate_unlocked_at,supreme_championship_count,public_display_name,leaderboard_visible", "user_id"),
      fetchAll(db, "dcds_affiliate_clicks", "affiliate_user_id,course_id,visitor_id,created_at,expires_at,converted_order_id", "created_at"),
      fetchAll(db, "dcds_affiliate_commissions", "id,order_id,affiliate_user_id,course_id,gross_amount,affiliate_commission,dcds_share,currency,commission_rate,dcds_rate,status,created_at,updated_at", "created_at"),
      fetchAll(db, "dcds_affiliate_badges", "user_id,season_year,badge_code,status,earned_at", "earned_at"),
      fetchAll(db, "dcds_affiliate_badge_catalog", "badge_code,badge_name,badge_symbol,description,required_verified_sales,display_order", "display_order"),
      fetchAll(db, "dcds_affiliate_annual_awards", "season_year,winner_user_id,verified_sales,total_ngn_sales,awarded_rate,finalized_at,notes", "season_year"),
      fetchAll(db, "dcds_affiliate_membership_payments", "user_id,amount,currency,status,created_at,paid_at", "created_at"),
      fetchAll(db, "dcds_affiliate_withdrawals", "user_id,amount,currency,status,requested_at,processed_at", "requested_at"),
      fetchAll(db, "courses", "id,slug,title", "title"),
      fetchAll(db, "orders", "id,user_id", "id"),
      fetchAll(db, "dcds_verified_owner_identities", "user_id,is_active", "user_id"),
      fetchAll(db, "admin_users", "user_id,role", "user_id"),
      fetchAll(db, "dcds_admins", "user_id", "user_id"),
    ]);

    const activeOwnerIds = new Set((ownerIdentities || []).filter((row: any) => row.is_active).map((row: any) => row.user_id));
    const superAdminIds = new Set((superAdmins || []).filter((row: any) => row.role === "super_admin").map((row: any) => row.user_id));
    const adminIds = new Set((adminMembers || []).map((row: any) => row.user_id));
    const possibleOwners = [...activeOwnerIds].filter(id => superAdminIds.has(id) && adminIds.has(id));
    const verifiedOwnerIds = new Set<string>();
    for (const ownerId of possibleOwners) {
      if (await isDesignatedSuperintendent(db, ownerId)) verifiedOwnerIds.add(ownerId);
    }

    const visibleProfiles = (profiles || []).filter((profile: any) => !verifiedOwnerIds.has(profile.user_id));
    const profileByUser = new Map<string, any>((profiles || []).map((profile: any) => [profile.user_id, profile]));
    const courseById = new Map<string, any>((courses || []).map((course: any) => [course.id, course]));
    const orderById = new Map<string, any>((orders || []).map((order: any) => [order.id, order]));
    const validCommissions = (commissions || []).filter((row: any) => row.status !== "reversed");
    const validOrderIds = new Set(validCommissions.map((row: any) => row.order_id).filter(Boolean));
    const validOrderIdsByAffiliate = new Map<string, Set<string>>();
    const seasonSalesByAffiliate = new Map<string, Set<string>>();
    const learnerIdsByAffiliate = new Map<string, Set<string>>();
    const financialsByAffiliate = new Map<string, Map<string, any>>();
    const currentYearGrossNgn = new Map<string, number>();
    const firstSaleByAffiliate = new Map<string, number>();
    const allVerifiedOrderIds = new Set<string>();
    const salesByCourse = new Map<string, { course_id: string; verified_sales: Set<string>; clicks: number; converted_orders: Set<string>; gross_by_currency: Map<string, number> }>();
    const monthRows = new Map<string, { month: string; clicks: number; verified_sales: Set<string>; affiliate_commission_ngn: number }>();
    const monthKeys: string[] = [];
    const localParts = new Intl.DateTimeFormat("en", { timeZone: "Africa/Lagos", year: "numeric", month: "2-digit" }).formatToParts(currentTime);
    let monthCursor = new Date(Date.UTC(
      Number(localParts.find(part => part.type === "year")?.value || currentYear),
      Number(localParts.find(part => part.type === "month")?.value || 1) - 1,
      1
    ));
    for (let index = 0; index < 12; index++) {
      const key = monthCursor.getUTCFullYear() + "-" + String(monthCursor.getUTCMonth() + 1).padStart(2, "0");
      monthKeys.push(key);
      monthRows.set(key, { month: key, clicks: 0, verified_sales: new Set<string>(), affiliate_commission_ngn: 0 });
      monthCursor = new Date(Date.UTC(monthCursor.getUTCFullYear(), monthCursor.getUTCMonth() - 1, 1));
    }
    monthKeys.reverse();

    for (const row of validCommissions as any[]) {
      const affiliateId = row.affiliate_user_id;
      if (verifiedOwnerIds.has(affiliateId)) continue;
      allVerifiedOrderIds.add(row.order_id);
      if (!validOrderIdsByAffiliate.has(affiliateId)) validOrderIdsByAffiliate.set(affiliateId, new Set());
      validOrderIdsByAffiliate.get(affiliateId)!.add(row.order_id);
      if (!learnerIdsByAffiliate.has(affiliateId)) learnerIdsByAffiliate.set(affiliateId, new Set());
      const learnerId = orderById.get(row.order_id)?.user_id;
      if (learnerId) learnerIdsByAffiliate.get(affiliateId)!.add(learnerId);
      const orderYear = yearInLagos(row.created_at);
      if (orderYear === currentYear) {
        if (!seasonSalesByAffiliate.has(affiliateId)) seasonSalesByAffiliate.set(affiliateId, new Set());
        seasonSalesByAffiliate.get(affiliateId)!.add(row.order_id);
        if (row.currency === "NGN") currentYearGrossNgn.set(affiliateId, (currentYearGrossNgn.get(affiliateId) || 0) + numeric(row.gross_amount));
        const dateMs = validDate(row.created_at)?.getTime();
        if (dateMs !== undefined && dateMs !== null) {
          const previous = firstSaleByAffiliate.get(affiliateId);
          if (previous === undefined || dateMs < previous) firstSaleByAffiliate.set(affiliateId, dateMs);
        }
      }
      if (!financialsByAffiliate.has(affiliateId)) financialsByAffiliate.set(affiliateId, new Map());
      const financeMap = financialsByAffiliate.get(affiliateId)!;
      const currency = String(row.currency || "NGN").toUpperCase();
      if (/^[A-Z]{3}$/.test(currency)) {
        if (!financeMap.has(currency)) financeMap.set(currency, emptyCurrency(currency));
        const bucket = financeMap.get(currency)!;
        bucket.gross_sales += numeric(row.gross_amount);
        bucket.affiliate_commissions += numeric(row.affiliate_commission);
        bucket.dcds_share += numeric(row.dcds_share);
        bucket.commission_count += 1;
        bucket.by_status[row.status] = (bucket.by_status[row.status] || 0) + 1;
      }
      const monthKey = monthInLagos(row.created_at);
      const month = monthKey ? monthRows.get(monthKey) : null;
      if (month) {
        month.verified_sales.add(row.order_id);
        if (currency === "NGN") month.affiliate_commission_ngn += numeric(row.affiliate_commission);
      }
      if (!salesByCourse.has(row.course_id)) salesByCourse.set(row.course_id, {
        course_id: row.course_id, verified_sales: new Set<string>(), clicks: 0, converted_orders: new Set<string>(), gross_by_currency: new Map<string, number>(),
      });
      const course = salesByCourse.get(row.course_id)!;
      course.verified_sales.add(row.order_id);
      course.gross_by_currency.set(currency, (course.gross_by_currency.get(currency) || 0) + numeric(row.gross_amount));
    }

    const clicksByAffiliate = new Map<string, any[]>();
    const clicksByCourse = new Map<string, number>();
    const visitorsByAffiliate = new Map<string, Set<string>>();
    const convertedVisitorsByAffiliate = new Map<string, Set<string>>();
    for (const click of clicks as any[]) {
      if (verifiedOwnerIds.has(click.affiliate_user_id)) continue;
      if (!clicksByAffiliate.has(click.affiliate_user_id)) clicksByAffiliate.set(click.affiliate_user_id, []);
      clicksByAffiliate.get(click.affiliate_user_id)!.push(click);
      if (!visitorsByAffiliate.has(click.affiliate_user_id)) visitorsByAffiliate.set(click.affiliate_user_id, new Set());
      visitorsByAffiliate.get(click.affiliate_user_id)!.add(click.visitor_id);
      clicksByCourse.set(click.course_id, (clicksByCourse.get(click.course_id) || 0) + 1);
      const monthKey = monthInLagos(click.created_at);
      const month = monthKey ? monthRows.get(monthKey) : null;
      if (month) month.clicks += 1;
      if (click.converted_order_id && validOrderIdsByAffiliate.get(click.affiliate_user_id)?.has(click.converted_order_id)) {
        if (!convertedVisitorsByAffiliate.has(click.affiliate_user_id)) convertedVisitorsByAffiliate.set(click.affiliate_user_id, new Set());
        convertedVisitorsByAffiliate.get(click.affiliate_user_id)!.add(click.visitor_id);
        const course = salesByCourse.get(click.course_id);
        if (course) course.converted_orders.add(click.converted_order_id);
      }
    }

    const allVisitorIds = new Set<string>();
    const convertedVisitorIds = new Set<string>();
    for (const [affiliateId, visitorSet] of visitorsByAffiliate.entries()) {
      visitorSet.forEach(id => allVisitorIds.add(id));
      (convertedVisitorsByAffiliate.get(affiliateId) || new Set<string>()).forEach(id => convertedVisitorIds.add(id));
    }

    const affiliateRows = visibleProfiles.map((profile: any) => {
      const id = profile.user_id;
      const clickRows = clicksByAffiliate.get(id) || [];
      const visitors = visitorsByAffiliate.get(id) || new Set<string>();
      const convertedVisitors = convertedVisitorsByAffiliate.get(id) || new Set<string>();
      const finance = [...(financialsByAffiliate.get(id)?.values() || [])].map((row: any) => ({
        ...row,
        gross_sales: roundMoney(row.gross_sales),
        affiliate_commissions: roundMoney(row.affiliate_commissions),
        dcds_share: roundMoney(row.dcds_share),
      }));
      const allBadges = (badges || []).filter((badge: any) => badge.user_id === id && badge.season_year === currentYear);
      const sales = validOrderIdsByAffiliate.get(id) || new Set<string>();
      const seasonSales = seasonSalesByAffiliate.get(id) || new Set<string>();
      const catalogue = [...(badgeCatalog || [])].sort((a: any, b: any) => numeric(a.display_order) - numeric(b.display_order));
      const earned = new Set(allBadges.filter((badge: any) => badge.status === "earned").map((badge: any) => badge.badge_code));
      const latestClick = clickRows.reduce((latest: number, row: any) => Math.max(latest, validDate(row.created_at)?.getTime() || 0), 0);
      const latestCommission = validCommissions.filter((row: any) => row.affiliate_user_id === id)
        .reduce((latest: number, row: any) => Math.max(latest, validDate(row.created_at)?.getTime() || 0), 0);
      const lastActivity = Math.max(latestClick, latestCommission);
      const nextBadge = catalogue.find((badge: any) => seasonSales.size < numeric(badge.required_verified_sales));
      return {
        alias: aliasFor(profile),
        affiliate_code: profile.affiliate_code,
        membership_status: profile.membership_status,
        membership_exempt: profile.membership_exempt === true,
        membership_started_at: profile.membership_started_at,
        membership_expires_at: profile.membership_expires_at,
        joined_at: profile.created_at,
        leaderboard_visible: profile.leaderboard_visible === true,
        commission_rate: numeric(profile.commission_rate),
        championships: numeric(profile.supreme_championship_count),
        total_verified_sales: sales.size,
        season_verified_sales: seasonSales.size,
        unique_learners: (learnerIdsByAffiliate.get(id) || new Set()).size,
        clicks: clickRows.length,
        unique_visitors: visitors.size,
        converted_visitors: convertedVisitors.size,
        conversion_rate: visitors.size ? roundMoney((convertedVisitors.size / visitors.size) * 100) : 0,
        last_activity_at: lastActivity ? new Date(lastActivity).toISOString() : null,
        financials: finance,
        earned_badges: [...earned],
        badge_progress: nextBadge ? {
          badge_name: nextBadge.badge_name,
          badge_symbol: nextBadge.badge_symbol,
          required_sales: numeric(nextBadge.required_verified_sales),
          current_sales: seasonSales.size,
          remaining_sales: Math.max(numeric(nextBadge.required_verified_sales) - seasonSales.size, 0),
          progress_percent: Math.min(100, Math.round(seasonSales.size / Math.max(1, numeric(nextBadge.required_verified_sales)) * 100)),
        } : null,
      };
    });

    const leaderboardEligible = visibleProfiles.filter((profile: any) => {
      const count = (seasonSalesByAffiliate.get(profile.user_id) || new Set()).size;
      return profile.leaderboard_visible === true &&
        ["active", "expired"].includes(profile.membership_status) &&
        count > 0 &&
        !verifiedOwnerIds.has(profile.user_id);
    }).sort((a: any, b: any) => {
      const salesDifference = (seasonSalesByAffiliate.get(b.user_id)?.size || 0) - (seasonSalesByAffiliate.get(a.user_id)?.size || 0);
      if (salesDifference) return salesDifference;
      const grossDifference = (currentYearGrossNgn.get(b.user_id) || 0) - (currentYearGrossNgn.get(a.user_id) || 0);
      if (grossDifference) return grossDifference;
      const firstA = firstSaleByAffiliate.get(a.user_id) ?? Number.MAX_SAFE_INTEGER;
      const firstB = firstSaleByAffiliate.get(b.user_id) ?? Number.MAX_SAFE_INTEGER;
      if (firstA !== firstB) return firstA - firstB;
      return String(a.affiliate_code).localeCompare(String(b.affiliate_code));
    });
    const leaderboard = leaderboardEligible.map((profile: any, index: number) => ({
      rank: index + 1,
      alias: aliasFor(profile),
      affiliate_code: profile.affiliate_code,
      verified_sales: (seasonSalesByAffiliate.get(profile.user_id) || new Set()).size,
      unique_learners: (learnerIdsByAffiliate.get(profile.user_id) || new Set()).size,
      ngn_sales: roundMoney(currentYearGrossNgn.get(profile.user_id) || 0),
      commission_rate: numeric(profile.commission_rate),
      season_year: currentYear,
    }));

    const financials = new Map<string, any>();
    for (const row of validCommissions as any[]) {
      if (verifiedOwnerIds.has(row.affiliate_user_id)) continue;
      const bucket = currencyBucket(financials, row.currency);
      if (!bucket) continue;
      bucket.gross_sales += numeric(row.gross_amount);
      bucket.affiliate_commissions += numeric(row.affiliate_commission);
      bucket.dcds_share += numeric(row.dcds_share);
      bucket.commission_count += 1;
      bucket.by_status[row.status] = (bucket.by_status[row.status] || 0) + 1;
    }
    const financeRows = [...financials.values()].map((row: any) => ({
      ...row,
      gross_sales: roundMoney(row.gross_sales),
      affiliate_commissions: roundMoney(row.affiliate_commissions),
      dcds_share: roundMoney(row.dcds_share),
    })).sort((a: any, b: any) => a.currency.localeCompare(b.currency));

    const paidMemberships = (memberships || []).filter((row: any) => row.status === "paid" && !verifiedOwnerIds.has(row.user_id));
    const membershipRevenue = new Map<string, { currency: string; revenue: number; paid_count: number }>();
    for (const row of paidMemberships) {
      const currency = String(row.currency || "NGN").toUpperCase();
      if (!membershipRevenue.has(currency)) membershipRevenue.set(currency, { currency, revenue: 0, paid_count: 0 });
      membershipRevenue.get(currency)!.revenue += numeric(row.amount);
      membershipRevenue.get(currency)!.paid_count += 1;
    }

    const withdrawalSummary: Record<string, any> = { requests: 0, by_status: {}, amounts_by_currency: {} };
    for (const row of withdrawals as any[]) {
      if (verifiedOwnerIds.has(row.user_id)) continue;
      withdrawalSummary.requests += 1;
      const status = String(row.status || "unknown");
      withdrawalSummary.by_status[status] = (withdrawalSummary.by_status[status] || 0) + 1;
      const currency = String(row.currency || "NGN").toUpperCase();
      if (!withdrawalSummary.amounts_by_currency[currency]) withdrawalSummary.amounts_by_currency[currency] = { requested: 0, approved: 0, manual_review: 0, paid: 0, rejected: 0 };
      const amountMap = withdrawalSummary.amounts_by_currency[currency];
      if (Object.prototype.hasOwnProperty.call(amountMap, status)) amountMap[status] += numeric(row.amount);
    }
    for (const currency of Object.keys(withdrawalSummary.amounts_by_currency)) {
      for (const status of Object.keys(withdrawalSummary.amounts_by_currency[currency])) {
        withdrawalSummary.amounts_by_currency[currency][status] = roundMoney(withdrawalSummary.amounts_by_currency[currency][status]);
      }
    }

    const courseStats = [...salesByCourse.values()].map((row: any) => {
      const course = courseById.get(row.course_id);
      const gross = [...row.gross_by_currency.entries()].map(([currency, amount]) => ({ currency, amount: roundMoney(amount) }));
      return {
        title: course?.title || "Course",
        slug: course?.slug || "",
        clicks: clicksByCourse.get(row.course_id) || 0,
        verified_sales: row.verified_sales.size,
        converted_orders: row.converted_orders.size,
        gross_by_currency: gross,
      };
    }).concat((courses || []).filter((course: any) => !salesByCourse.has(course.id)).map((course: any) => ({
      title: course.title, slug: course.slug, clicks: clicksByCourse.get(course.id) || 0, verified_sales: 0, converted_orders: 0, gross_by_currency: [],
    }))).sort((a: any, b: any) => b.verified_sales - a.verified_sales || b.clicks - a.clicks || a.title.localeCompare(b.title));

    const badgeSummary = (badgeCatalog || []).slice().sort((a: any, b: any) => numeric(a.display_order) - numeric(b.display_order)).map((badge: any) => ({
      badge_code: badge.badge_code,
      name: badge.badge_name,
      symbol: badge.badge_symbol,
      description: badge.description,
      required_sales: numeric(badge.required_verified_sales),
      earned_count: (badges || []).filter((row: any) => row.badge_code === badge.badge_code && row.season_year === currentYear && row.status === "earned" && !verifiedOwnerIds.has(row.user_id)).length,
    }));
    const annualHonours = (annualAwards || []).slice().sort((a: any, b: any) => numeric(b.season_year) - numeric(a.season_year)).map((award: any) => ({
      season_year: numeric(award.season_year),
      winner: aliasFor(profileByUser.get(award.winner_user_id)),
      has_winner: Boolean(award.winner_user_id && !verifiedOwnerIds.has(award.winner_user_id)),
      verified_sales: numeric(award.verified_sales),
      ngn_sales: roundMoney(numeric(award.total_ngn_sales)),
      awarded_rate: award.awarded_rate === null ? null : numeric(award.awarded_rate),
      finalized_at: award.finalized_at,
      notes: award.notes,
    }));

    const totalClicks = (clicks || []).filter((row: any) => !verifiedOwnerIds.has(row.affiliate_user_id)).length;
    const totalVisitors = allVisitorIds.size;
    const convertedVisitors = convertedVisitorIds.size;
    const totalVerifiedSales = allVerifiedOrderIds.size;
    const statusCounts = (status: string) => visibleProfiles.filter((profile: any) => profile.membership_status === status).length;
    const trend = monthKeys.map(key => {
      const row = monthRows.get(key)!;
      return { month: key, clicks: row.clicks, verified_sales: row.verified_sales.size, affiliate_commission_ngn: roundMoney(row.affiliate_commission_ngn) };
    });

    return respond({
      success: true,
      generated_at: currentTime.toISOString(),
      season_year: currentYear,
      is_superintendent_admin: superintendent,
      totals: {
        affiliate_accounts: visibleProfiles.length,
        active_memberships: statusCounts("active"),
        expired_memberships: statusCounts("expired"),
        pending_memberships: statusCounts("pending"),
        suspended_memberships: statusCounts("suspended"),
        fee_exempt_owner_profiles: (profiles || []).filter((profile: any) => verifiedOwnerIds.has(profile.user_id)).length,
        tracked_clicks: totalClicks,
        unique_visitors: totalVisitors,
        converted_visitors: convertedVisitors,
        conversion_rate: totalVisitors ? roundMoney((convertedVisitors / totalVisitors) * 100) : 0,
        verified_sales: totalVerifiedSales,
        reversed_commissions: (commissions || []).filter((row: any) => row.status === "reversed" && !verifiedOwnerIds.has(row.affiliate_user_id)).length,
        pending_withdrawal_requests: (withdrawals || []).filter((row: any) => !verifiedOwnerIds.has(row.user_id) && ["requested", "approved", "manual_review"].includes(row.status)).length,
      },
      financials: financeRows,
      membership_revenue: [...membershipRevenue.values()].map((row: any) => ({ ...row, revenue: roundMoney(row.revenue) })),
      withdrawals: withdrawalSummary,
      monthly_trend: trend,
      leaderboard: leaderboard.slice(0, 100),
      top_sellers: leaderboard.slice(0, 3),
      affiliates: affiliateRows.sort((a: any, b: any) => b.season_verified_sales - a.season_verified_sales || b.total_verified_sales - a.total_verified_sales || a.alias.localeCompare(b.alias)),
      top_courses: courseStats.slice(0, 10),
      badge_summary: badgeSummary,
      annual_honours: annualHonours,
    });
  } catch (error) {
    console.error("DCDS affiliate administration error:", error);
    const message = error instanceof Error ? error.message : "Affiliate administration could not be loaded.";
    return respond({ success: false, error: message }, 400);
  }
});