(() => {
  if (window.__dcdsAffiliateAdminInstalled) return;
  window.__dcdsAffiliateAdminInstalled = true;
  const state = { data: null, loading: false, loaded: false, filtered: [], payoutReviewLoading: false };
  const $ = id => document.getElementById(id);
  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  };
  const number = value => new Intl.NumberFormat("en-NG", { maximumFractionDigits: 0 }).format(Number(value || 0));
  const money = (value, currency) => {
    try {
      return new Intl.NumberFormat("en-NG", { style: "currency", currency: currency || "NGN", maximumFractionDigits: 2 }).format(Number(value || 0));
    } catch {
      return number(value) + " " + String(currency || "");
    }
  };
  const date = value => {
    if (!value) return "No activity yet";
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? "Date unavailable" : parsed.toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" });
  };
  const monthLabel = value => {
    const parsed = new Date(String(value || "") + "-01T12:00:00Z");
    return Number.isNaN(parsed.getTime()) ? String(value || "") : parsed.toLocaleDateString("en-NG", { month: "short" });
  };
  const setStatus = (message, isError = false) => {
    const node = $("affiliateAdminStatus");
    if (!node) return;
    node.textContent = message || "";
    node.classList.toggle("error", Boolean(isError));
  };
  const appendCell = (row, value, className = "") => {
    const cell = el("td", className, value);
    row.appendChild(cell);
    return cell;
  };
  const renderKpis = data => {
    const t = data.totals || {};
    const items = [
      ["Affiliate accounts", t.affiliate_accounts, "Registered affiliate profiles, excluding the fee-exempt owner profile"],
      ["Active memberships", t.active_memberships, number(t.pending_memberships) + " pending · " + number(t.expired_memberships) + " expired"],
      ["Tracked course clicks", t.tracked_clicks, "Course-specific affiliate link visits"],
      ["Unique visitors", t.unique_visitors, "Distinct tracked visitor IDs"],
      ["Verified sales", t.verified_sales, "Distinct non-reversed paid commission orders"],
      ["Converted visitors", t.converted_visitors, number(t.conversion_rate) + "% visitor conversion rate"],
      ["Reversed commissions", t.reversed_commissions, "Failed, refunded or reversed commission rows"],
      ["Withdrawal requests", t.pending_withdrawal_requests, "Requested, approved or manual-review requests"],
    ];
    const root = $("affiliateAdminKpis");
    root.replaceChildren();
    items.forEach(([label, value, detail]) => {
      const card = el("article", "aa-kpi");
      card.append(el("span", "", label), el("strong", "", number(value)), el("small", "", detail));
      root.appendChild(card);
    });
    const note = $("affiliateAdminOwnerNote");
    if (note) {
      note.textContent = Number(t.fee_exempt_owner_profiles || 0) > 0
        ? "The designated Superintendent Admin's fee-exempt profile is excluded from affiliate seller totals and public rankings."
        : "Fee-exempt owner profiles are excluded from seller totals and public rankings.";
    }
  };
  const renderFunnel = data => {
    const root = $("affiliateAdminFunnel");
    root.replaceChildren();
    const t = data.totals || {};
    [["Clicks", t.tracked_clicks], ["Unique visitors", t.unique_visitors], ["Converted visitors", t.converted_visitors]].forEach(([label, value]) => {
      const card = el("div", "aa-funnel-item");
      card.append(el("strong", "", number(value)), el("span", "", label));
      root.appendChild(card);
    });
    const caption = $("affiliateAdminConversionCaption");
    if (caption) caption.textContent = number(t.conversion_rate) + "% unique-visitor conversion rate. A conversion is counted only when a tracked click resolves to a non-reversed commission order.";
  };
  const renderPodium = data => {
    const root = $("affiliateAdminPodium");
    root.replaceChildren();
    const sellers = data.top_sellers || [];
    if (!sellers.length) {
      root.appendChild(el("div", "aa-empty", "No verified affiliate sales have been recorded in the " + String(data.season_year || "") + " season yet. The podium will populate automatically after qualifying paid orders."));
      return;
    }
    sellers.slice(0, 3).forEach((seller, index) => {
      const card = el("article", "aa-podium-card");
      card.append(
        el("div", "aa-podium-rank", "#" + String(index + 1)),
        el("strong", "", seller.alias),
        el("small", "", number(seller.verified_sales) + " verified sales"),
        el("small", "", number(seller.unique_learners) + " unique learners"),
        el("small", "", money(seller.ngn_sales, "NGN") + " NGN gross sales"),
        el("span", "aa-tag", number(seller.commission_rate) + "% future tier")
      );
      root.appendChild(card);
    });
  };
  const renderLeaderboard = data => {
    const root = $("affiliateAdminLeaderboard");
    root.replaceChildren();
    const rows = data.leaderboard || [];
    if (!rows.length) {
      root.appendChild(el("div", "aa-empty", "The Stars League has no eligible seller for this season yet. Sellers appear after verified sales, with their public visibility setting enabled."));
      return;
    }
    const wrap = el("div", "aa-table-wrap");
    const table = el("table", "aa-table");
    const head = document.createElement("thead");
    const headRow = document.createElement("tr");
    ["Rank", "Public affiliate", "Verified sales", "Unique learners", "NGN gross sales", "Future commission tier"].forEach(label => headRow.appendChild(el("th", "", label)));
    head.appendChild(headRow);
    const body = document.createElement("tbody");
    rows.forEach(row => {
      const tr = document.createElement("tr");
      appendCell(tr, "#" + row.rank);
      const name = appendCell(tr, row.alias);
      name.appendChild(el("div", "aa-subtle", row.affiliate_code));
      appendCell(tr, number(row.verified_sales));
      appendCell(tr, number(row.unique_learners));
      appendCell(tr, money(row.ngn_sales, "NGN"));
      appendCell(tr, number(row.commission_rate) + "%");
      body.appendChild(tr);
    });
    table.append(head, body);
    wrap.appendChild(table);
    root.appendChild(wrap);
  };
  const renderFinancials = data => {
    const root = $("affiliateAdminFinancials");
    root.replaceChildren();
    const rows = data.financials || [];
    if (!rows.length) {
      root.appendChild(el("div", "aa-empty", "No affiliate commission records exist yet. Currency totals will appear after verified affiliate purchases."));
      return;
    }
    rows.forEach(row => {
      const line = el("div", "aa-currency-row");
      line.append(
        el("span", "aa-currency-code", row.currency),
        el("div", "", ""),
        el("div", "", ""),
        el("div", "", "")
      );
      const parts = [...line.children];
      parts[1].append(el("strong", "", money(row.gross_sales, row.currency)), el("small", "", "Gross sales"));
      parts[2].append(el("strong", "", money(row.affiliate_commissions, row.currency)), el("small", "", "Affiliate share"));
      parts[3].append(el("strong", "", money(row.dcds_share, row.currency)), el("small", "", "DCDS share"));
      root.appendChild(line);
    });
    root.appendChild(el("p", "aa-note", "Currencies are kept separate. No NGN, USD, GBP or EUR amounts are added together."));
  };
  const renderTrend = data => {
    const root = $("affiliateAdminTrend");
    root.replaceChildren();
    const rows = data.monthly_trend || [];
    if (!rows.length) {
      root.appendChild(el("div", "aa-empty", "Monthly activity will appear here once affiliate clicks and sales are recorded."));
      return;
    }
    const maxClicks = Math.max(1, ...rows.map(row => Number(row.clicks || 0)));
    const maxSales = Math.max(1, ...rows.map(row => Number(row.verified_sales || 0)));
    rows.forEach(row => {
      const line = el("div", "aa-trend-row");
      line.appendChild(el("span", "aa-trend-month", monthLabel(row.month)));
      const bars = el("div", "aa-trend-bars");
      const clicks = el("div", "aa-trend-bar");
      clicks.style.width = Math.max(row.clicks ? 2 : 0, Number(row.clicks || 0) / maxClicks * 100) + "%";
      clicks.title = number(row.clicks) + " clicks";
      const sales = el("div", "aa-trend-bar sales");
      sales.style.width = Math.max(row.verified_sales ? 2 : 0, Number(row.verified_sales || 0) / maxSales * 100) + "%";
      sales.title = number(row.verified_sales) + " sales";
      bars.append(clicks, sales);
      line.append(bars, el("span", "aa-trend-value", number(row.clicks) + " / " + number(row.verified_sales)));
      root.appendChild(line);
    });
  };
  const formatEarnings = rows => {
    if (!rows || !rows.length) return "—";
    return rows.map(row => row.currency + " " + money(row.affiliate_commissions, row.currency)).join(" · ");
  };
  let visibleDirectory = [];
  const renderDirectory = data => {
    const search = ($("affiliateAdminSearch")?.value || "").trim().toLowerCase();
    const status = $("affiliateAdminStatusFilter")?.value || "all";
    const rows = (data.affiliates || []).filter(row => {
      const matchesSearch = !search || [row.alias, row.affiliate_code].some(value => String(value || "").toLowerCase().includes(search));
      const matchesStatus = status === "all" || row.membership_status === status;
      return matchesSearch && matchesStatus;
    });
    visibleDirectory = rows;
    const root = $("affiliateAdminDirectory");
    root.replaceChildren();
    if (!rows.length) {
      root.appendChild(el("div", "aa-empty", (data.affiliates || []).length ? "No affiliate accounts match this search/filter." : "No non-owner affiliate profiles are registered yet. New affiliate accounts will appear here after membership activation or profile creation."));
      return;
    }
    const wrap = el("div", "aa-table-wrap");
    const table = el("table", "aa-table");
    const head = document.createElement("thead");
    const hr = document.createElement("tr");
    ["Affiliate", "Membership", "All-time sales", "Season sales", "Clicks", "Unique visitors", "Conversion", "Commission tier", "Earnings by currency", "Last activity"].forEach(label => hr.appendChild(el("th", "", label)));
    head.appendChild(hr);
    const body = document.createElement("tbody");
    rows.forEach(row => {
      const tr = document.createElement("tr");
      const name = appendCell(tr, row.alias);
      name.appendChild(el("div", "aa-subtle", row.affiliate_code));
      const statusCell = appendCell(tr, "");
      statusCell.appendChild(el("span", "aa-status-pill " + String(row.membership_status || ""), row.membership_status || "unknown"));
      appendCell(tr, number(row.total_verified_sales));
      appendCell(tr, number(row.season_verified_sales));
      appendCell(tr, number(row.clicks));
      appendCell(tr, number(row.unique_visitors));
      appendCell(tr, number(row.conversion_rate) + "%");
      appendCell(tr, number(row.commission_rate) + "%");
      appendCell(tr, formatEarnings(row.financials));
      appendCell(tr, date(row.last_activity_at));
      body.appendChild(tr);
    });
    table.append(head, body);
    wrap.appendChild(table);
    root.appendChild(wrap);
  };
  const renderCourses = data => {
    const root = $("affiliateAdminCourses");
    root.replaceChildren();
    const courses = (data.top_courses || []).slice(0, 8);
    if (!courses.length) {
      root.appendChild(el("div", "aa-empty", "No course catalogue entries are available."));
      return;
    }
    courses.forEach(course => {
      const line = el("div", "aa-course-row");
      const left = el("div", "");
      left.append(el("strong", "", course.title), el("small", "", number(course.clicks) + " tracked clicks · " + number(course.verified_sales) + " verified sales"));
      const gross = (course.gross_by_currency || []).map(row => money(row.amount, row.currency)).join(" · ") || "No sales";
      line.append(left, el("div", "aa-course-metrics", gross));
      root.appendChild(line);
    });
  };
  const renderBadges = data => {
    const root = $("affiliateAdminBadges");
    root.replaceChildren();
    const badges = data.badge_summary || [];
    if (!badges.length) {
      root.appendChild(el("div", "aa-empty", "The Stars League badge catalogue is not available."));
      return;
    }
    badges.forEach(badge => {
      const card = el("article", "aa-badge");
      card.append(
        el("div", "aa-badge-symbol", badge.symbol),
        el("strong", "", badge.name),
        el("small", "", number(badge.required_sales) + " verified sales"),
        el("small", "", number(badge.earned_count) + " earned this season")
      );
      root.appendChild(card);
    });
  };
  const renderHonours = data => {
    const root = $("affiliateAdminHonours");
    root.replaceChildren();
    const honours = data.annual_honours || [];
    if (!honours.length) {
      root.appendChild(el("div", "aa-empty", "No annual season has been finalized yet. The platform's annual reconciliation and award rules determine when a champion is confirmed."));
      return;
    }
    honours.forEach(award => {
      const card = el("div", "aa-honour");
      const left = el("div", "");
      const title = award.has_winner ? award.winner : "No eligible champion";
      left.append(el("strong", "", String(award.season_year) + " · " + title), el("small", "", number(award.verified_sales) + " verified sales · finalized " + date(award.finalized_at)));
      card.append(left, el("span", "aa-tag", award.awarded_rate === null ? "No award" : number(award.awarded_rate) + "% tier"));
      root.appendChild(card);
    });
  };
  const renderOperations = data => {
    const membershipRoot = $("affiliateAdminMemberships");
    membershipRoot.replaceChildren();
    const revenue = data.membership_revenue || [];
    if (!revenue.length) membershipRoot.appendChild(el("div", "aa-empty", "No paid affiliate membership invoices have been recorded yet."));
    else revenue.forEach(row => {
      const line = el("div", "aa-course-row");
      line.append(el("strong", "", row.currency + " · " + money(row.revenue, row.currency)), el("span", "aa-course-metrics", number(row.paid_count) + " paid"));
      membershipRoot.appendChild(line);
    });
    const withdrawalRoot = $("affiliateAdminWithdrawals");
    withdrawalRoot.replaceChildren();
    const withdrawals = data.withdrawals || {};
    const statuses = Object.entries(withdrawals.by_status || {});
    if (!statuses.length) withdrawalRoot.appendChild(el("div", "aa-empty", "No affiliate withdrawal requests have been recorded."));
    else statuses.forEach(([status, count]) => {
      const line = el("div", "aa-course-row");
      line.append(el("strong", "", status.replaceAll("_", " ").toUpperCase()), el("span", "aa-course-metrics", number(count) + " request(s)"));
      withdrawalRoot.appendChild(line);
    });
    const isSuperintendent = data.is_superintendent_admin === true;
    const link = $("affiliateAdminPayoutReviewLink");
    const reviewPanel = $("affiliateAdminPayoutReview");
    if (link) link.hidden = !isSuperintendent;
    if (reviewPanel) reviewPanel.hidden = !isSuperintendent;
    if (isSuperintendent) loadAdminAffiliatePayouts();
  };
  const setPayoutStatus = (message, isError = false) => {
    const node = $("affiliateAdminPayoutStatus");
    if (!node) return;
    node.textContent = message || "";
    node.classList.toggle("error", Boolean(isError));
  };
  const createPayoutInput = (placeholder, maxLength = 500) => {
    const input = el("input", "aa-payout-input");
    input.type = "text";
    input.placeholder = placeholder;
    input.maxLength = maxLength;
    input.autocomplete = "off";
    input.setAttribute("aria-label", placeholder);
    return input;
  };
  async function submitAffiliatePayoutAction(request, nextStatus, note, reference) {
    if (!request?.id) throw new Error("Select a valid affiliate withdrawal request.");
    if (nextStatus === "rejected" && String(note || "").trim().length < 8) {
      throw new Error("Enter a clear rejection reason of at least 8 characters.");
    }
    if (nextStatus === "paid" && !String(reference || "").trim()) {
      throw new Error("Enter the confirmed bank transfer reference after sending the money.");
    }
    const prompts = {
      approved: "Approve this affiliate withdrawal for manual payment? This does not transfer money.",
      rejected: "Reject this affiliate withdrawal? Its reserved commission balance will be released.",
      paid: "Confirm the bank transfer has already succeeded and record its reference? Do not mark it paid before the money is sent."
    };
    if (!window.confirm(prompts[nextStatus] || "Confirm this payout review action?")) return false;
    const { data, error } = await db.functions.invoke("dcds-affiliate-payouts", {
      body: {
        action: "admin_action",
        withdrawal_id: request.id,
        next_status: nextStatus,
        admin_note: String(note || "").trim() || undefined,
        transfer_reference: String(reference || "").trim() || undefined
      }
    });
    if (error || !data?.success) {
      throw new Error(data?.error || error?.message || "The affiliate payout review could not be saved.");
    }
    setPayoutStatus(
      "Request updated: " + nextStatus.replaceAll("_", " ") + ". Refreshing the affiliate reporting and review queue…"
    );
    await load(true);
    return true;
  }
  const renderAffiliatePayoutQueue = rows => {
    const root = $("affiliateAdminPayoutQueue");
    if (!root) return;
    root.replaceChildren();
    const meta = $("affiliateAdminPayoutMeta");
    if (meta) meta.textContent = number(rows.length) + " open request(s) · requested, approved or manual review";
    if (!rows.length) {
      root.appendChild(el("div", "aa-empty", "There are currently no affiliate payout requests awaiting review. New submissions will appear here automatically when the dashboard is refreshed or reopened."));
      return;
    }
    rows.forEach(request => {
      const card = el("article", "aa-payout-card");
      const top = el("div", "aa-payout-card-top");
      const identity = el("div", "");
      identity.append(
        el("strong", "", (request.affiliate_code || "DCDS Affiliate") + " · " + money(request.amount, request.currency || "NGN")),
        el("small", "", "Submitted " + date(request.requested_at) + " · Request " + String(request.id || "").slice(0, 8))
      );
      const status = el("span", "aa-status-pill " + String(request.status || ""), String(request.status || "unknown").replaceAll("_", " "));
      top.append(identity, status);
      const account = request.account || {};
      const bank = el("div", "aa-payout-beneficiary");
      bank.append(
        el("strong", "", account.bank_name || "Bank details unavailable"),
        el("span", "", "Account holder: " + (account.account_name || "Not available")),
        el("span", "", "Account number: " + (account.account_number || ("•••• " + (account.account_number_last4 || "----")))),
        el("span", "", "Affiliate code: " + (request.affiliate_code || "Not available"))
      );
      if (!account.account_number) {
        bank.appendChild(el("small", "aa-payout-warning", "The complete encrypted account number could not be retrieved. Do not approve until the beneficiary is independently verified."));
      }
      const note = createPayoutInput("Administrator note (required for rejection)", 500);
      const reference = createPayoutInput("Confirmed bank transfer reference (required after payment)", 120);
      const actions = el("div", "aa-payout-actions");
      const button = (label, variant, action) => {
        const control = el("button", "aa-payout-action " + variant, label);
        control.type = "button";
        control.addEventListener("click", async () => {
          control.disabled = true;
          try {
            const changed = await action();
            if (!changed) control.disabled = false;
          } catch (error) {
            setPayoutStatus(error?.message || "The payout action failed.", true);
            control.disabled = false;
          }
        });
        return control;
      };
      if (request.status === "requested" || request.status === "manual_review") {
        actions.appendChild(button("Approve for payment", "approve", () =>
          submitAffiliatePayoutAction(request, "approved", note.value, "")
        ));
      }
      if (request.status === "approved") {
        actions.appendChild(button("Mark as paid", "paid", () =>
          submitAffiliatePayoutAction(request, "paid", note.value, reference.value)
        ));
      }
      if (["requested", "approved", "manual_review"].includes(request.status)) {
        actions.appendChild(button("Reject request", "reject", () =>
          submitAffiliatePayoutAction(request, "rejected", note.value, "")
        ));
      }
      card.append(top, bank, note, reference, actions);
      root.appendChild(card);
    });
  };
  async function loadAdminAffiliatePayouts() {
    if (state.payoutReviewLoading || !state.data?.is_superintendent_admin) return;
    state.payoutReviewLoading = true;
    const refresh = $("refreshAffiliateAdminPayouts");
    if (refresh) { refresh.disabled = true; refresh.textContent = "Refreshing…"; }
    setPayoutStatus("Loading private beneficiary information and submitted payout requests…");
    try {
      const { data, error } = await db.functions.invoke("dcds-affiliate-payouts", {
        body: { action: "dashboard" }
      });
      if (error || !data?.success) {
        throw new Error(data?.error || error?.message || "Affiliate payout requests could not be loaded.");
      }
      if (data.is_superintendent_admin !== true) {
        const panel = $("affiliateAdminPayoutReview");
        if (panel) panel.hidden = true;
        throw new Error("Only the verified designated Superintendent Admin can access payout beneficiary details.");
      }
      const rows = Array.isArray(data.admin_withdrawals) ? data.admin_withdrawals : [];
      renderAffiliatePayoutQueue(rows);
      setPayoutStatus("Secure payout review is available. Each request must be checked individually; approvals do not initiate bank transfers.");
    } catch (error) {
      console.error("DCDS affiliate payout review failed:", error);
      setPayoutStatus(error?.message || "Affiliate payout requests could not be loaded.", true);
    } finally {
      state.payoutReviewLoading = false;
      if (refresh) { refresh.disabled = false; refresh.textContent = "↻ Refresh requests"; }
    }
  }
  const render = data => {
    renderKpis(data);
    renderFunnel(data);
    renderPodium(data);
    renderLeaderboard(data);
    renderFinancials(data);
    renderTrend(data);
    renderDirectory(data);
    renderCourses(data);
    renderBadges(data);
    renderHonours(data);
    renderOperations(data);
    const meta = $("affiliateAdminUpdated");
    if (meta) meta.textContent = "Updated " + date(data.generated_at) + " · " + String(data.season_year || "") + " Stars League season";
  };
  async function load(force = false) {
    if (state.loading) return;
    if (state.loaded && !force) return;
    state.loading = true;
    const refresh = $("refreshAffiliateAdmin");
    if (refresh) { refresh.disabled = true; refresh.textContent = "Refreshing…"; }
    setStatus("Loading verified affiliate tracking, earnings, membership and ranking records…");
    try {
      const { data, error } = await db.functions.invoke("dcds-affiliate-admin", { body: { action: "dashboard" } });
      if (error || !data?.success) throw new Error(data?.error || error?.message || "Affiliate administration could not be loaded.");
      state.data = data;
      state.loaded = true;
      render(data);
      setStatus(data.totals?.affiliate_accounts
        ? "Verified affiliate reporting is ready. Figures are sourced from the production affiliate ledger."
        : "Reporting is ready. No non-owner affiliate sales or tracking records are currently recorded.");
    } catch (error) {
      console.error("DCDS Affiliate Administration load failed:", error);
      setStatus(error?.message || "Affiliate administration could not be loaded.", true);
    } finally {
      state.loading = false;
      if (refresh) { refresh.disabled = false; refresh.textContent = "↻ Refresh data"; }
    }
  }
  function exportCsv() {
    const rows = visibleDirectory || [];
    if (!rows.length) { setStatus("There are no affiliate rows to export."); return; }
    const columns = ["alias","affiliate_code","membership_status","total_verified_sales","season_verified_sales","clicks","unique_visitors","converted_visitors","conversion_rate","commission_rate","last_activity_at"];
    const quote = value => '"' + String(value ?? "").replaceAll('"', '""') + '"';
    const output = [columns.join(",")].concat(rows.map(row => columns.map(column => quote(row[column])).join(","))).join("\r\n");
    const blob = new Blob(["\uFEFF" + output], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "DCDS-Affiliate-Performance-" + String(state.data?.season_year || "season") + ".csv";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 30000);
    setStatus("Filtered affiliate directory exported as CSV.");
  }
  document.addEventListener("click", event => {
    const viewButton = event.target.closest('[data-admin-view="affiliates"]');
    if (viewButton) window.setTimeout(() => load(false), 0);
    if (event.target.closest("#refreshAffiliateAdmin")) load(true);
    if (event.target.closest("#refreshAffiliateAdminPayouts")) loadAdminAffiliatePayouts();
    if (event.target.closest("#exportAffiliateAdminCsv")) exportCsv();
  });
  document.addEventListener("input", event => {
    if (event.target.id === "affiliateAdminSearch" && state.data) renderDirectory(state.data);
  });
  document.addEventListener("change", event => {
    if (event.target.id === "affiliateAdminStatusFilter" && state.data) renderDirectory(state.data);
  });
  window.DCDSAffiliateAdmin = { refresh: () => load(true) };
})();